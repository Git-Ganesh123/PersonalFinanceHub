//! The one file this app writes: your portfolio, encrypted.
//!
//! The file is sealed with XChaCha20-Poly1305. Its key is random, is made on
//! the first save, and lives in the operating system's keychain, never on disk
//! beside the data.

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::{
    aead::{rand_core::RngCore, Aead, AeadCore, KeyInit, OsRng, Payload},
    XChaCha20Poly1305, XNonce,
};
use std::{
    fs,
    io::Write,
    path::Path,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

const FILE: &str = "portfolio.bin";
const MAGIC: &[u8] = b"PFH1";
const NONCE_LEN: usize = 24;

/// What this computer calls the place the key is kept.
const KEEPER: &str = if cfg!(windows) { "Windows Credential Manager" } else { "the keychain" };

pub trait KeyStore {
    fn get(&self) -> Result<Option<Vec<u8>>, String>;
    fn set(&self, key: &[u8]) -> Result<(), String>;
}

pub struct SystemKeychain;

/// The key while the app is open. macOS can ask for a password each time the
/// keychain is read, so it's read once instead of on every save.
static KEY: Mutex<Option<Vec<u8>>> = Mutex::new(None);

/// What was remembered, or else what `ask` finds. An error or a missing key isn't remembered.
fn remembered(
    memory: &Mutex<Option<Vec<u8>>>,
    ask: impl FnOnce() -> Result<Option<Vec<u8>>, String>,
) -> Result<Option<Vec<u8>>, String> {
    let mut key = memory.lock().map_err(|e| e.to_string())?;
    if key.is_none() {
        *key = ask()?;
    }
    Ok(key.clone())
}

/// One named place in the system's keychain.
struct Entry(&'static str);

impl KeyStore for Entry {
    fn get(&self) -> Result<Option<Vec<u8>>, String> {
        match keyring::Entry::new("Finance Hub", self.0).and_then(|entry| entry.get_secret()) {
            Ok(key) => Ok(Some(key)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("The key didn't come out of {KEEPER}: {e}")),
        }
    }

    fn set(&self, key: &[u8]) -> Result<(), String> {
        keyring::Entry::new("Finance Hub", self.0)
            .and_then(|entry| entry.set_secret(key))
            .map_err(|e| format!("The key didn't go into {KEEPER}: {e}"))
    }
}

/// macOS lets an app read what it saved itself without asking, and knows the
/// app by its signature. Keys from before the app was signed belong to an app
/// macOS no longer recognises, so it asks for a password on every opening. A
/// copy saved by the signed app ends that. The old one stays, in case an older
/// version is opened again.
#[cfg(target_os = "macos")]
const ENTRY: Entry = Entry("portfolio-key-signed");
#[cfg(target_os = "macos")]
const BEFORE: Option<Entry> = Some(Entry("portfolio-key"));
#[cfg(not(target_os = "macos"))]
const ENTRY: Entry = Entry("portfolio-key");
#[cfg(not(target_os = "macos"))]
const BEFORE: Option<Entry> = None;

/// The key from its own place, or else from where it was before, copied over for next time.
fn moved(entry: &dyn KeyStore, before: Option<&dyn KeyStore>) -> Result<Option<Vec<u8>>, String> {
    if let Some(key) = entry.get()? {
        return Ok(Some(key));
    }
    let Some(key) = before.map_or(Ok(None), |old| old.get())? else { return Ok(None) };
    let _ = entry.set(&key); // if this fails the key still works, and it's tried again next time
    Ok(Some(key))
}

impl KeyStore for SystemKeychain {
    fn get(&self) -> Result<Option<Vec<u8>>, String> {
        remembered(&KEY, || moved(&ENTRY, BEFORE.as_ref().map(|old| old as &dyn KeyStore)))
    }

    fn set(&self, key: &[u8]) -> Result<(), String> {
        ENTRY.set(key)
    }
}

pub fn load(dir: &Path, keys: &dyn KeyStore) -> Result<Option<String>, String> {
    let sealed = match fs::read(dir.join(FILE)) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let key = keys.get()?.ok_or_else(|| format!("The key is missing from {KEEPER}."))?;
    open(&key, &sealed).map(Some)
}

pub fn save(dir: &Path, keys: &dyn KeyStore, data: &str) -> Result<(), String> {
    let path = dir.join(FILE);
    let key = match keys.get()? {
        Some(key) => key,
        // Never replace a file we can't read with one under a new key.
        None if path.exists() => return Err(format!("The key is missing from {KEEPER}.")),
        None => {
            let key = XChaCha20Poly1305::generate_key(&mut OsRng).to_vec();
            keys.set(&key)?;
            key
        }
    };
    let sealed = seal(&key, data)?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    write_private(&path, &sealed).map_err(|e| e.to_string())
}

/// Moves a file that can't be opened out of the way, so a backup can take its place. It's kept.
pub fn set_aside(dir: &Path) -> Result<(), String> {
    let path = dir.join(FILE);
    let time = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    match fs::rename(&path, dir.join(format!("portfolio-unopened-{time}.bin"))) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/* Backups: the same encryption, with a key made from a password instead. */

const BACKUP: &[u8] = b"PFHBACKUP1";
const SALT_LEN: usize = 16;

/// Argon2id with 64 MB and 3 passes, which makes guessing passwords slow. A change here needs a new BACKUP name.
fn stretch(password: &str, salt: &[u8]) -> Result<[u8; 32], String> {
    let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|e| e.to_string())?;
    let mut key = [0; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| e.to_string())?;
    Ok(key)
}

pub fn seal_backup(password: &str, data: &str) -> Result<Vec<u8>, String> {
    let nonce = XChaCha20Poly1305::generate_nonce(&mut OsRng);
    let mut salt = [0; SALT_LEN];
    OsRng.fill_bytes(&mut salt);
    let body = cipher(&stretch(password, &salt)?)?
        .encrypt(&nonce, Payload { msg: data.as_bytes(), aad: BACKUP })
        .map_err(|_| "Encryption failed.")?;
    Ok([BACKUP, &salt, nonce.as_slice(), &body].concat())
}

pub fn open_backup(password: &str, sealed: &[u8]) -> Result<String, String> {
    let rest = sealed.strip_prefix(BACKUP).filter(|rest| rest.len() > SALT_LEN + NONCE_LEN).ok_or("That isn’t a Finance Hub backup.")?;
    let (salt, rest) = rest.split_at(SALT_LEN);
    let (nonce, body) = rest.split_at(NONCE_LEN);
    let plain = cipher(&stretch(password, salt)?)?
        .decrypt(XNonce::from_slice(nonce), Payload { msg: body, aad: BACKUP })
        .map_err(|_| "That password doesn’t open this backup, or the file is damaged.")?;
    String::from_utf8(plain).map_err(|e| e.to_string())
}

fn cipher(key: &[u8]) -> Result<XChaCha20Poly1305, String> {
    XChaCha20Poly1305::new_from_slice(key).map_err(|_| "The keychain key is damaged.".into())
}

fn seal(key: &[u8], data: &str) -> Result<Vec<u8>, String> {
    let nonce = XChaCha20Poly1305::generate_nonce(&mut OsRng);
    let payload = Payload { msg: data.as_bytes(), aad: MAGIC };
    let body = cipher(key)?
        .encrypt(&nonce, payload)
        .map_err(|_| "Encryption failed.")?;
    Ok([MAGIC, nonce.as_slice(), &body].concat())
}

fn open(key: &[u8], sealed: &[u8]) -> Result<String, String> {
    const DAMAGED: &str = "The portfolio file is damaged or was made with another key.";
    let rest = sealed.strip_prefix(MAGIC).ok_or(DAMAGED)?;
    if rest.len() < NONCE_LEN {
        return Err(DAMAGED.into());
    }
    let (nonce, body) = rest.split_at(NONCE_LEN);
    let payload = Payload { msg: body, aad: MAGIC };
    let plain = cipher(key)?
        .decrypt(XNonce::from_slice(nonce), payload)
        .map_err(|_| DAMAGED)?;
    String::from_utf8(plain).map_err(|_| DAMAGED.into())
}

/// Writes to a temporary file, then swaps it in, so a crash can't leave a half-written portfolio.
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&tmp)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[derive(Default)]
    struct FakeKeychain(RefCell<Option<Vec<u8>>>);
    impl KeyStore for FakeKeychain {
        fn get(&self) -> Result<Option<Vec<u8>>, String> {
            Ok(self.0.borrow().clone())
        }
        fn set(&self, key: &[u8]) -> Result<(), String> {
            *self.0.borrow_mut() = Some(key.to_vec());
            Ok(())
        }
    }

    fn temp(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("pfh-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn round_trips_and_hides_the_contents() {
        let (dir, keys) = (temp("round"), FakeKeychain::default());
        assert_eq!(load(&dir, &keys), Ok(None));
        save(&dir, &keys, "Example Bank 5000").unwrap();
        save(&dir, &keys, "Example Bank 6000").unwrap();
        assert_eq!(load(&dir, &keys).unwrap().unwrap(), "Example Bank 6000");
        let raw = fs::read(dir.join(FILE)).unwrap();
        assert!(!raw.windows(7).any(|w| w == b"Example"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(dir.join(FILE)).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }

    #[test]
    fn asks_the_keychain_once() {
        let memory = Mutex::new(None);
        assert!(remembered(&memory, || Err("refused".into())).is_err());
        assert_eq!(remembered(&memory, || Ok(None)), Ok(None));
        assert_eq!(remembered(&memory, || Ok(Some(vec![7]))), Ok(Some(vec![7])));
        assert_eq!(remembered(&memory, || panic!("asked again")), Ok(Some(vec![7])));
    }

    #[test]
    fn a_missing_key_never_overwrites_the_file() {
        let (dir, keys) = (temp("missing"), FakeKeychain::default());
        save(&dir, &keys, "keep me").unwrap();
        let before = fs::read(dir.join(FILE)).unwrap();
        let empty = FakeKeychain::default();
        assert!(load(&dir, &empty).is_err());
        assert!(save(&dir, &empty, "{}").is_err());
        assert_eq!(fs::read(dir.join(FILE)).unwrap(), before);
    }

    #[test]
    fn an_older_key_is_copied_once_and_kept() {
        let (new, old) = (FakeKeychain::default(), FakeKeychain::default());
        assert_eq!(moved(&new, Some(&old)).unwrap(), None);
        old.set(b"old").unwrap();
        assert_eq!(moved(&new, Some(&old)).unwrap().unwrap(), b"old");
        assert_eq!(new.get().unwrap().unwrap(), b"old");
        assert_eq!(old.get().unwrap().unwrap(), b"old");
        new.set(b"new").unwrap();
        assert_eq!(moved(&new, Some(&old)).unwrap().unwrap(), b"new");
    }

    #[test]
    fn a_backup_opens_only_with_its_password() {
        let mut sealed = seal_backup("correct horse", "Example Bank 5000").unwrap();
        assert_eq!(open_backup("correct horse", &sealed).unwrap(), "Example Bank 5000");
        assert!(!sealed.windows(7).any(|w| w == b"Example"));
        assert_ne!(sealed, seal_backup("correct horse", "Example Bank 5000").unwrap());
        assert!(open_backup("wrong horse", &sealed).is_err());
        assert!(open_backup("correct horse", b"PFHBACKUP1short").is_err());
        assert!(open_backup("correct horse", b"a photo").is_err());
        *sealed.last_mut().unwrap() ^= 1;
        assert!(open_backup("correct horse", &sealed).is_err());
    }

    #[test]
    fn a_file_set_aside_is_kept_and_makes_room() {
        let (dir, keys) = (temp("aside"), FakeKeychain::default());
        save(&dir, &keys, "old").unwrap();
        let (old, empty) = (fs::read(dir.join(FILE)).unwrap(), FakeKeychain::default());
        set_aside(&dir).unwrap();
        save(&dir, &empty, "from a backup").unwrap();
        assert_eq!(load(&dir, &empty).unwrap().unwrap(), "from a backup");
        assert!(fs::read_dir(&dir).unwrap().any(|f| fs::read(f.unwrap().path()).unwrap() == old));
        assert!(set_aside(&temp("nothing")).is_ok());
    }

    #[test]
    fn tampering_and_wrong_keys_are_rejected() {
        let (dir, keys) = (temp("tamper"), FakeKeychain::default());
        save(&dir, &keys, "numbers").unwrap();
        let mut raw = fs::read(dir.join(FILE)).unwrap();
        let other = XChaCha20Poly1305::generate_key(&mut OsRng);
        assert!(open(&other, &raw).is_err());
        *raw.last_mut().unwrap() ^= 1;
        fs::write(dir.join(FILE), raw).unwrap();
        assert!(load(&dir, &keys).is_err());
        assert!(open(&other, b"PFH1short").is_err());
    }
}

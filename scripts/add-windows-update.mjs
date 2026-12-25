// Adds the Windows installer to latest.json, which installed copies read to find
// updates. The Mac entries stay exactly as they were published.
import { readFileSync, writeFileSync } from "node:fs";

const [file, signature, url, version] = process.argv.slice(2);
const latest = JSON.parse(readFileSync(file, "utf8"));
if (latest.version !== version) throw new Error(`latest.json is for ${latest.version}, not ${version}`);
if (!latest.platforms["darwin-aarch64"] || !latest.platforms["darwin-x86_64"]) throw new Error("The Mac entries are missing");
latest.platforms["windows-x86_64"] = { signature: readFileSync(signature, "utf8").trim(), url };
writeFileSync(file, JSON.stringify(latest, null, 2) + "\n");

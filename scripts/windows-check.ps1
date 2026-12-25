# Installs Finance Hub the way a person would, uses it with made-up numbers,
# and removes it. For the Windows workflow: it replaces whatever is saved, so
# don't run it on a computer you use Finance Hub on.
param([Parameter(Mandatory)][string]$Setup)
$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'This replaces your saved numbers, so it runs only on a build machine.' }

$pictures = New-Item -ItemType Directory -Force check
$classKey = 'HKCU:\Software\Classes\CLSID\{6F0D6C5E-3B0A-4B57-9D0E-5A1C7F24B8D3}'
# Lets the check look inside the page. A build machine runs everything as administrator,
# where WebView2 ignores its environment variable and listens only to this.
$policy = 'HKLM:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
New-Item $policy -Force | Out-Null
Set-ItemProperty $policy 'personal-finance-hub.exe' '--remote-debugging-port=9222'

# What Windows itself does when a button on a notification is pressed.
Add-Type @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("53E31837-6600-4A81-9395-75CFFE746F94"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAnswer {
    void Activate([MarshalAs(UnmanagedType.LPWStr)] string app, [MarshalAs(UnmanagedType.LPWStr)] string chosen, IntPtr data, uint count);
}
public static class Press {
    [DllImport("ole32.dll")] static extern int CoCreateInstance(ref Guid cls, IntPtr outer, uint context, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object made);
    public static void Button(string chosen) {
        Guid cls = new Guid("6F0D6C5E-3B0A-4B57-9D0E-5A1C7F24B8D3"), iid = typeof(IAnswer).GUID;
        object made;
        Marshal.ThrowExceptionForHR(CoCreateInstance(ref cls, IntPtr.Zero, 4, ref iid, out made));
        ((IAnswer)made).Activate("", chosen, IntPtr.Zero, 0);
    }
}
public static class Desktop {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    public static bool Shows(string title) { return IsWindowVisible(FindWindow(null, title)); }
}
'@

function Step($name, [scriptblock]$do) {
    Write-Host "== $name"
    & $do
    if ($LASTEXITCODE) { throw "Failed: $name" }
}
function Page($part) { node scripts/windows-check.mjs $part; if ($LASTEXITCODE) { throw "Failed: $part" } }
function Picture($name) {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $size = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $image = New-Object System.Drawing.Bitmap $size.Width, $size.Height
    [System.Drawing.Graphics]::FromImage($image).CopyFromScreen(0, 0, 0, 0, $image.Size)
    $image.Save("$pictures\$name.png")
}
function Running { @(Get-Process personal-finance-hub -ErrorAction SilentlyContinue) }
function Quit { Running | Stop-Process -Force; Start-Sleep 2 }

Write-Host ([System.Environment]::OSVersion.VersionString)
Step 'Install' { Start-Process $Setup '/S' -Wait }
$folder = Get-ItemPropertyValue 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Finance Hub' InstallLocation
$app = Join-Path $folder.Trim('"') 'personal-finance-hub.exe'

try {
    Step 'Open' { Start-Process $app; Page 'first' }
    Start-Sleep 3; Picture 'open'

    Step 'Ask Windows which notifications it has' {
        # Only the older PowerShell can ask.
        $counts = powershell -NoProfile -Command {
            $app = 'io.github.git-ganesh123.personalfinancehub.reminders'
            $manager = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
            @($manager::CreateToastNotifier($app).GetScheduledToastNotifications()).Count
            @($manager::History.GetHistory($app)).Count
        }
        Write-Host "Waiting for their day: $($counts[0]). Shown: $($counts[1])."
        if ([int]$counts[0] -lt 10 -or [int]$counts[1] -ne 1) { throw 'Some are missing' }
    }

    Step 'Press Yes while it is open' { [Press]::Button("yes|topup:s1:$((Get-Date).ToString('yyyy-MM-dd'))"); Page 'answered' }

    Step 'Open it twice' { Start-Process $app; Start-Sleep 5; if ((Running).Count -ne 1) { throw "$((Running).Count) copies are running" } }

    Step 'Close the window, and bring it back' {
        (Running)[0].CloseMainWindow() | Out-Null; Start-Sleep 3
        if ((Running).Count -ne 1) { throw 'Closing the window quit the app' }
        if ([Desktop]::Shows('Finance Hub')) { throw 'The window is still there' }
        Start-Process $app; Start-Sleep 5
        if (-not [Desktop]::Shows('Finance Hub')) { throw 'The window did not come back' }
    }

    Quit
    Step 'Press Yes while it is closed' { [Press]::Button("yes|topup:s2:$((Get-Date).ToString('yyyy-MM-dd'))"); Page 'reopened' }
    Picture 'started-by-an-answer'
    Step 'Bring it forward' { [Press]::Button('open|deposit:d1:2030-01-02'); Start-Sleep 3 }
    Picture 'deposit'
}
catch {
    Picture 'failed'
    # What was going on, for the log.
    Get-Process personal-finance-hub, msedgewebview2 -ErrorAction SilentlyContinue | Format-Table Id, ProcessName, Responding, MainWindowTitle | Out-Host
    try { Invoke-RestMethod http://127.0.0.1:9222/json | Out-Host } catch { Write-Host "No page answered: $_" }
    Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 1, 2; StartTime = (Get-Date).AddMinutes(-5) } -ErrorAction SilentlyContinue | Format-List TimeCreated, Message | Out-Host
    throw
}

Quit
Step 'Remove' { Start-Process (Join-Path (Split-Path $app) 'uninstall.exe') '/S' -Wait; Start-Sleep 8 }
if (Test-Path $app) { throw 'The app is still there' }
if (Test-Path $classKey) { throw 'The registry entries are still there' }
Write-Host 'All good.'

"""Exercise the actual Windows installer against a local fixture, with no service or network."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
HUB = ROOT.parent / "theo-hub"
if not (HUB / "bundle-updater.js").is_file():
    HUB = Path.home() / "bhfirms" / "theo-hub"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    source = (ROOT / "install.ps1").read_text(encoding="utf-8-sig")
    assert "Stop-Process" not in source and ".vscode" not in source
    assert source.count("__THEO_HUB_SHA256__") == 1
    files = {
        "package.json": b'{"version":"0.1.0"}',
        "extension.js": b'',
        "remote.js": b'',
        "store.js": b'module.exports.AntigravityDataStore = class { async fetchCloudRelaySnapshotDirect() {} };',
        "bundle-updater.js": (HUB / "bundle-updater.js").read_bytes(),
        "device-identity.js": (HUB / "device-identity.js").read_bytes(),
        "scripts/relay_keepalive.cjs": b'throw Error("Service must never run");',
        "scripts/relay_keepalive_start.ps1": (
            b"# THEO_STANDALONE_HUB_V1\n"
            b"if ($HOME -ne $env:TEST_HUB_HOME -or $args.Count) { exit 1 }\n"
            b"Set-Content -LiteralPath (Join-Path $HOME started.txt) -Value $PSScriptRoot\n"
        ),
    }
    with tempfile.TemporaryDirectory(prefix="theo hub bootstrap ") as tmp:
        root = Path(tmp)
        archive = root / "fixture.zip"
        manifest = {"formatVersion": 1, "version": "0.1.0", "builtAt": 1797296144565,
                    "files": {k: sha(v) for k, v in files.items()}}
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as out:
            for name, content in files.items():
                out.writestr(name, content)
            out.writestr(".theo-bundle-manifest.json", json.dumps(manifest))
        home = root / "user"
        home.mkdir()
        env = {k: v for k, v in os.environ.items() if not k.startswith("THEO_")}
        env.update(HOME=str(home), USERPROFILE=str(home), TEST_HUB_HOME=str(home),
                   APPDATA=str(home / "AppData/Roaming"), LOCALAPPDATA=str(home / "AppData/Local"),
                   THEO_CRED_PATH=str(home / ".theo/credentials.json"),
                   THEO_DEVICE_PATH=str(home / ".claude/theo-device.json"))
        wrapper = root / "wrapper.ps1"
        wrapper.write_text(r"""
$ErrorActionPreference = 'Stop'
if ($HOME -ne $env:TEST_HUB_HOME) { throw 'Wrong test profile' }
function Get-CimInstance {
    if ($env:TEST_ACTIVE) { [pscustomobject]@{CommandLine='node relay_keepalive.cjs'} }
}
function Invoke-WebRequest {
    param([string]$Uri,[string]$OutFile)
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'fixture.zip') -Destination $OutFile
}
function Invoke-RestMethod {
    if (-not $env:TEST_REGISTERED) { throw 'No live pairing allowed' }
    if ($env:TEST_RACE) { [IO.File]::WriteAllText($env:TEST_DEST, 'keep me') }
    return @{ok=$true;bundle=('ab' * 32)}
}
if ($env:TEST_REGISTERED) { & "$PSScriptRoot\install.ps1" -Headless -PairExisting; exit $LASTEXITCODE }
if ($env:TEST_CHECK) { & "$PSScriptRoot\install.ps1" -Check; exit $LASTEXITCODE }
& "$PSScriptRoot\install.ps1" -Headless
""", encoding="utf-8-sig")
        digest = sha(archive.read_bytes())

        # Drive the real WinForms click handler and hidden PowerShell child.
        # Replace only bootstrap work, with no network, service or visible window.
        gui = source.replace("    [void]$form.ShowDialog()", r"""
    $form.Opacity = 0
    $form.Add_Shown({ [Console]::WriteLine('Shown') })
    $form.ShowInTaskbar = $false
    $form.Add_Shown({ $btnInstall.PerformClick() })
    $probe = New-Object System.Windows.Forms.Timer
    $probe.Interval = 100
    $probe.Add_Tick({
        if ($btnInstall.Enabled -and $btnInstall.Text -eq 'Retry') {
            [Console]::WriteLine("Retry: " + $lblStatus.Text)
            if ($txtPair.Text -or $env:PROBE_RETRIED) { $probe.Stop(); $form.Close(); return }
            $env:PROBE_RETRIED = '1'
            $txtPair.Text = '555555'
            $btnInstall.PerformClick()
        } elseif ($btnClose.Text -eq 'Done') {
            [Console]::WriteLine("Done: " + $lblStatus.Text)
            $probe.Stop()
            $form.Close()
        }
    })
    $probe.Start()
    [void]$form.ShowDialog()""")
        real_gui = gui
        start = gui.index("function Invoke-StandaloneTheoBootstrap {")
        end = gui.index("if ($Check) {", start)
        gui = gui[:start] + r"""
function Invoke-RestMethod {
    $ex = New-Object System.Exception('sensitive test detail')
    $ex | Add-Member -Name Response -MemberType NoteProperty -Value ([pscustomobject]@{StatusCode=401})
    throw $ex
}
function Invoke-StandaloneTheoBootstrap {
    Write-Host 'Starting mock installation'
    if ($env:THEO_PAIR_CODE -eq '555555') { return }
    Claim-StandaloneTheoPairCode -RawCode $env:THEO_PAIR_CODE
}
""" + gui[end:]
        (root / "gui.ps1").write_text(gui, encoding="utf-8-sig")
        result = subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                                 "-STA", "-File", str(root / "gui.ps1"), "-Gui"],
                                env=dict(env, THEO_PAIR_CODE="444444"), cwd=root,
                                capture_output=True, text=True, timeout=20)
        assert "Retry: Pairing code expired or invalid" in result.stdout, result.stdout + result.stderr
        assert "Done: Setup complete" in result.stdout, result.stdout + result.stderr
        assert "444444" not in result.stdout and "sensitive test detail" not in result.stdout

        def run(code, pin=digest, **kwargs):
            (root / "install.ps1").write_text(source.replace("__THEO_HUB_SHA256__", pin), encoding="utf-8-sig")
            result = subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                                     "-File", str(wrapper)], capture_output=True, text=True,
                                    cwd=root, env=dict(env, **kwargs), timeout=40)
            output = result.stdout + result.stderr
            assert result.returncode == code, output
            return output

        assert "[PENDING] theo-hub" in run(2, TEST_CHECK="1")
        assert not (home / ".theo").exists()
        legacy = home / "bhfirms/memory/Admin"
        legacy.mkdir(parents=True)
        (legacy / "Setup-THEO-PC.ps1").write_text("throw 'Unsafe delegation'")
        (legacy / "theo-pc-setup.py").write_text("# Legacy")
        assert "already running" in run(1, TEST_ACTIVE="1")
        assert "SHA-256 mismatch" in run(1, pin="0" * 64)
        assert not (home / ".theo/hub").exists()
        assert "could not be decoded" in run(1, THEO_PAIR_TOKEN="invalid")
        assert not (home / "started.txt").exists()
        run(0, THEO_PAIR_TOKEN="ab" * 32)
        credentials = json.loads((home / ".theo/credentials.json").read_text())
        assert credentials["edgeAccessKey"] == "ab" * 32
        target = home / ".theo/hub"
        assert (target / ".active").read_text().strip() == digest
        assert Path((home / "started.txt").read_text().strip()) == target / "scripts"
        assert "[OK] theo-hub" in run(0, TEST_CHECK="1")
        run(0, THEO_PAIR_TOKEN="cd" * 32)
        assert json.loads((home / ".theo/credentials.json").read_text()) == credentials
        assert not (home / ".vscode").exists()
        assert not (home / "bhfirms/theo-hub").exists()
        assert not list((home / ".theo").glob("hub-install-*"))
        (target / "remote.js").write_text("modified")
        assert "Modified Hub file" in run(1)
        (home / ".claude/theo-relay-keepalive.vbs").write_text("legacy launcher")
        assert "already registered" in run(1)
        # A startup registration blocks a new install, but a user can pair
        # separately. No existing Hub or startup file may change.
        cred = home / ".theo/credentials.json"
        existing = dict(TEST_REGISTERED="1", THEO_PAIR_CODE="555555", TEST_DEST=str(cred))
        assert "without saved credentials" in run(1, **existing)
        assert json.loads(cred.read_text()) == credentials
        cred.unlink()
        assert "SHA-256 mismatch" in run(1, pin="0" * 64, **existing)
        assert not cred.exists()
        run(1, TEST_RACE="1", **existing)
        assert cred.read_text() == "keep me"
        cred.unlink()
        (home / "started.txt").unlink()
        # Run the actual Pair this PC button and child with local transport fixtures.
        hooks = wrapper.read_text(encoding="utf-8-sig").split("if ($env:TEST_REGISTERED)")[0]
        hooks = hooks[hooks.index("function Get-CimInstance"):]
        real_gui = real_gui.replace("if ($Check) {", hooks + "\nif ($Check) {")
        real_gui = real_gui.replace("[Console]::WriteLine('Shown')", """
        [Console]::WriteLine($btnInstall.Text)
        [Console]::WriteLine('fits=' + ($txtPair.Visible -and $txtPair.UseSystemPasswordChar -and
            $txtPair.Right -le $pairPanel.ClientSize.Width -and $lblPair.Right -lt $txtPair.Left -and
            $lblStatus.Bottom -le $statusPanel.ClientSize.Height))""")
        (root / "gui.ps1").write_text(real_gui.replace("__THEO_HUB_SHA256__", digest), encoding="utf-8-sig")
        result = subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                                 "-STA", "-File", str(root / "gui.ps1"), "-Gui"],
                                env=dict(env, **existing), cwd=root, capture_output=True, text=True, timeout=40)
        assert "Pair this PC" in result.stdout and "fits=True" in result.stdout, result.stdout + result.stderr
        assert "Done: Pairing saved" in result.stdout, result.stdout + result.stderr
        assert json.loads(cred.read_text())["edgeAccessKey"] == credentials["edgeAccessKey"]
        assert not (home / "started.txt").exists()
        assert (home / ".claude/theo-relay-keepalive.vbs").read_text() == "legacy launcher"
        assert (target / "remote.js").read_text() == "modified"
        assert not list((home / ".theo").glob("hub-install-*"))
        print("PASS existing Hub pairing, GUI, no overwrite on race, no startup changes")
        print("PASS standalone installation, pinned ZIP, interrupted pairing, existing service and tamper checks")


if __name__ == "__main__":
    main()

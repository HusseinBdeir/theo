param(
    [switch]$Gui,
    [switch]$Check,
    [switch]$Headless,
    [switch]$SetupChild,
    [switch]$PairExisting,
    [string]$Only = "",
    [string]$PairCode = "",
    [string]$PairToken = "",
    [switch]$SelftestGui
)
$ErrorActionPreference = 'Stop'

if ($PairCode) { $env:THEO_PAIR_CODE = $PairCode }
if ($PairToken) { $env:THEO_PAIR_TOKEN = $PairToken }
$wantGui = ($Gui -or ($env:THEO_SETUP_GUI -eq '1') -or $SelftestGui) -and (-not $Headless) -and (-not $Check)

# Keep first-run Hub setup independent of the memory vault. In particular,
# an older Setup-THEO-PC.ps1 could redirect a user back into an editor install.
# Existing machines use their service updater instead of this bootstrap.

function Test-StandaloneHasLocalPairing {
    $credPath = if ($env:THEO_CRED_PATH) { $env:THEO_CRED_PATH } else { Join-Path $HOME '.theo\credentials.json' }
    if (-not (Test-Path -LiteralPath $credPath)) { return $false }
    try {
        $obj = Get-Content -LiteralPath $credPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $ek = [string]$obj.edgeAccessKey
        $ck = if ($obj.cloudKey) { [string]$obj.cloudKey } else { [string]$obj.k }
        return (-not [string]::IsNullOrWhiteSpace($ek)) -or (-not [string]::IsNullOrWhiteSpace($ck))
    } catch {
        return $false
    }
}

function Get-StandaloneNode {
    $candidates = @(
        (Join-Path $HOME '.local\node\node.exe'),
        (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue).Source,
        'C:\Program Files\nodejs\node.exe',
        "$env:LOCALAPPDATA\Programs\nodejs\node.exe"
    )
    foreach ($path in $candidates) {
        if ($path -and (Test-Path -LiteralPath $path -PathType Leaf) -and
            (Get-Item -LiteralPath $path).VersionInfo.FileMajorPart -ge 22) { return $path }
    }
}

function Invoke-StandaloneTheoCheck {
    $hubEntry = Join-Path $HOME '.theo\hub\scripts\relay_keepalive.cjs'
    $claudePtr = Join-Path $HOME '.claude\CLAUDE.md'
    $geminiPtr = Join-Path $HOME '.gemini\config\AGENTS.md'
    $hasNode = Get-StandaloneNode
    $checks = @(
        @{ id = 'theo-hub'; ok = (Test-Path -LiteralPath $hubEntry) },
        @{ id = 'node-runtime'; ok = [bool]$hasNode },
        @{ id = 'claude-pointer'; ok = (Test-Path -LiteralPath $claudePtr) },
        @{ id = 'antigravity-pointer'; ok = (Test-Path -LiteralPath $geminiPtr) }
    )
    $allOk = $true
    foreach ($c in $checks) {
        $tag = if ($c.ok) { '[OK]' } else { $allOk = $false; '[PENDING]' }
        Write-Host "  $tag $($c.id)"
    }
    if ($allOk) { exit 0 } else { exit 2 }
}

# Only the hidden child uses these exit codes. Keep native errors, credentials
# and remote response bodies out of the GUI. Headless callers retain exceptions.
$script:setupFailure = 10
$setupMessages = @{
    10 = 'Could not prepare this Windows profile. Check access to your home folder and close other setup windows.'
    11 = 'THEO startup is already registered. Open THEO from the Start menu to check the existing installation.'
    12 = 'THEO Hub is already running. Open THEO on this PC to check the connection.'
    13 = 'Could not install Node.js 22. Check the connection to nodejs.org and available disk space, then retry.'
    14 = 'Hub download failed. Check your connection to THEO and retry.'
    15 = 'The Hub download does not match this installer. Close setup and download PC Setup again.'
    16 = 'Could not unpack the Hub. Check available disk space and access to your home folder.'
    17 = 'Hub verification or staging failed. An existing installation may need inspection.'
    18 = 'Could not reach the pairing service. Check the connection and retry with a fresh code.'
    19 = 'Pairing code expired or invalid. Enter a fresh 6-digit code from THEO and click Retry.'
    20 = 'Too many pairing attempts. Wait before generating a new code and retrying.'
    21 = 'Could not save or protect pairing credentials. Check permissions on your .theo folder.'
    22 = 'Could not initialize THEO memory. Check the local Hub installation.'
    24 = 'Pairing stopped. This PC already has local settings or its startup registration changed. No settings were replaced.'
    25 = 'Enter a fresh six-digit code from Fleet and pairing, then click Retry.'
    23 = 'Could not start THEO Hub. Check Windows startup permissions and the Node.js installation.'
}

function Claim-StandaloneTheoPairCode {
    param([string]$RawCode)
    $digits = ($RawCode -replace '\D+', '')
    if ($digits.Length -ne 6) {
        throw "6-digit pairing code required."
    }
    $edgeBase = if ($env:THEO_EDGE_HTTP_URL) { $env:THEO_EDGE_HTTP_URL.TrimEnd('/') } else { 'https://theo-edge-relay.husseinbdeir.workers.dev' }
    if ($edgeBase -notmatch '^https://' -and $edgeBase -notmatch '^http://(127\.0\.0\.1|localhost)(:\d+)?$') {
        throw "Refusing non-HTTPS Edge Relay URL for pair claim: $edgeBase"
    }
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
    $claimBody = @{ code = $digits } | ConvertTo-Json -Compress
    $script:setupFailure = 18
    try {
        $resp = Invoke-RestMethod -Method Post -Uri "$edgeBase/pair/claim" -ContentType 'application/json' -Body $claimBody -TimeoutSec 15
    } catch {
        switch ([int]$_.Exception.Response.StatusCode) {
            401 { $script:setupFailure = 19 }
            429 { $script:setupFailure = 20 }
        }
        throw
    }
    if (-not $resp -or -not $resp.ok -or [string]::IsNullOrWhiteSpace([string]$resp.bundle)) {
        $errMsg = if ($resp -and $resp.error) { [string]$resp.error } else { 'Invalid or expired 6-digit pairing code.' }
        throw $errMsg
    }
    $env:THEO_PAIR_TOKEN = [string]$resp.bundle
    Remove-Item Env:\THEO_PAIR_CODE -ErrorAction SilentlyContinue
}

function Show-StandaloneBootstrapGui {
    param([switch]$SelftestOnly)

    if (-not $SelftestOnly -and [System.Threading.Thread]::CurrentThread.ApartmentState -ne 'STA') {
        if ($PSCommandPath -and (Test-Path -LiteralPath $PSCommandPath)) {
            & powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File $PSCommandPath -Gui
            return
        }
    }

    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    try {
        Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();' -Name 'Win32Dpi' -Namespace 'TheoBootstrap' -ErrorAction SilentlyContinue | Out-Null
        [TheoBootstrap.Win32Dpi]::SetProcessDPIAware() | Out-Null
    } catch {}
    [System.Windows.Forms.Application]::EnableVisualStyles()

    $bgMain  = [System.Drawing.Color]::FromArgb(17, 17, 20)
    $bgCard  = [System.Drawing.Color]::FromArgb(24, 24, 29)
    $bgRow   = [System.Drawing.Color]::FromArgb(29, 29, 35)
    $fgMain  = [System.Drawing.Color]::FromArgb(242, 241, 237)
    $fgMuted = [System.Drawing.Color]::FromArgb(156, 156, 166)
    $brass   = [System.Drawing.Color]::FromArgb(204, 168, 114)
    $brassFg = [System.Drawing.Color]::FromArgb(18, 18, 20)
    $okGreen = [System.Drawing.Color]::FromArgb(62, 180, 137)
    $errRed  = [System.Drawing.Color]::FromArgb(224, 98, 98)

    $form = New-Object System.Windows.Forms.Form
    $form.SuspendLayout()
    $form.AutoScaleDimensions = New-Object System.Drawing.SizeF(96, 96)
    $form.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::Dpi
    $form.Text = "THEO PC Setup"
    $form.ClientSize = New-Object System.Drawing.Size(540, 296)
    $form.FormBorderStyle = 'FixedDialog'
    $form.MaximizeBox = $false
    $form.StartPosition = 'CenterScreen'
    $form.BackColor = $bgMain
    $form.ForeColor = $fgMain

    $lblTitle = New-Object System.Windows.Forms.Label
    $lblTitle.Text = "THEO  ·  PC Setup"
    $lblTitle.Font = New-Object System.Drawing.Font('Segoe UI Semibold', 13.0)
    $lblTitle.ForeColor = $fgMain
    $lblTitle.Location = New-Object System.Drawing.Point(20, 18)
    $lblTitle.AutoSize = $true
    $form.Controls.Add($lblTitle)

    $lblSub = New-Object System.Windows.Forms.Label
    $lblSub.Text = "Installs THEO Hub, pairs this PC to your fleet, and starts the background agent."
    $lblSub.Font = New-Object System.Drawing.Font('Segoe UI', 9.0)
    $lblSub.ForeColor = $fgMuted
    $lblSub.Location = New-Object System.Drawing.Point(22, 46)
    $lblSub.AutoSize = $true
    $form.Controls.Add($lblSub)

    $pairPanel = New-Object System.Windows.Forms.Panel
    $pairPanel.Location = New-Object System.Drawing.Point(20, 82)
    $pairPanel.Size = New-Object System.Drawing.Size(500, 48)
    $pairPanel.BackColor = $bgCard
    $form.Controls.Add($pairPanel)

    $lblPair = New-Object System.Windows.Forms.Label
    $lblPair.Text = "6-digit fleet code (optional)"
    $lblPair.Font = New-Object System.Drawing.Font('Segoe UI', 8.8)
    $lblPair.ForeColor = $fgMuted
    $lblPair.Location = New-Object System.Drawing.Point(14, 15)
    $lblPair.AutoSize = $true
    $pairPanel.Controls.Add($lblPair)

    $txtPair = New-Object System.Windows.Forms.TextBox
    $txtPair.Font = New-Object System.Drawing.Font('Consolas', 10.0)
    $txtPair.BackColor = $bgRow
    $txtPair.ForeColor = $fgMain
    $txtPair.BorderStyle = 'FixedSingle'
    $txtPair.MaxLength = 12
    $txtPair.Location = New-Object System.Drawing.Point(356, 12)
    $txtPair.Size = New-Object System.Drawing.Size(128, 24)
    $txtPair.UseSystemPasswordChar = $true
    $alreadyPaired = Test-StandaloneHasLocalPairing
    $pairOnly = (-not $alreadyPaired) -and (Test-HubRegistration)
    if ((-not $alreadyPaired) -and $env:THEO_PAIR_CODE) { $txtPair.Text = $env:THEO_PAIR_CODE }
    $pairPanel.Visible = (-not $alreadyPaired)
    $pairPanel.Controls.Add($txtPair)

    $statusPanel = New-Object System.Windows.Forms.Panel
    $statusPanel.Location = New-Object System.Drawing.Point(20, 142)
    $statusPanel.Size = New-Object System.Drawing.Size(500, 78)
    $statusPanel.BackColor = $bgCard
    $form.Controls.Add($statusPanel)

    $lblStatus = New-Object System.Windows.Forms.Label
    $lblStatus.Text = "Ready to install. THEO memory syncs directly from Cloudflare into ~/bhfirms/memory."
    $lblStatus.Font = New-Object System.Drawing.Font('Segoe UI', 9.0)
    $lblStatus.ForeColor = $fgMuted
    $lblStatus.Location = New-Object System.Drawing.Point(14, 14)
    $lblStatus.MaximumSize = New-Object System.Drawing.Size(472, 54)
    $lblStatus.AutoSize = $true
    $statusPanel.Controls.Add($lblStatus)

    $btnClose = New-Object System.Windows.Forms.Button
    $btnClose.Text = "Close"
    $btnClose.Font = New-Object System.Drawing.Font('Segoe UI', 9.0)
    $btnClose.FlatStyle = 'Flat'
    $btnClose.BackColor = $bgCard
    $btnClose.ForeColor = $fgMain
    $btnClose.Location = New-Object System.Drawing.Point(312, 238)
    $btnClose.Size = New-Object System.Drawing.Size(96, 36)
    $btnClose.Add_Click({ $form.Close() })
    $form.Controls.Add($btnClose)

    $btnInstall = New-Object System.Windows.Forms.Button
    $btnInstall.Text = "Install THEO"
    $btnInstall.Font = New-Object System.Drawing.Font('Segoe UI Semibold', 9.5)
    $btnInstall.FlatStyle = 'Flat'
    $btnInstall.BackColor = $brass
    $btnInstall.ForeColor = $brassFg
    $btnInstall.Location = New-Object System.Drawing.Point(416, 238)
    $btnInstall.Size = New-Object System.Drawing.Size(104, 36)
    $form.Controls.Add($btnInstall)

    $successText = "Setup complete. Open THEO in your browser to check this PC."
    if ($pairOnly) {
        $lblSub.Text = 'Pair the existing Hub. Startup files stay unchanged.'
        $lblPair.Text = '6-digit fleet code'
        $lblStatus.Text = 'Check the code field. If blank, get a 6-Digit Pair Code from Fleet and pairing on your paired PC.'
        $btnInstall.Text = 'Pair this PC'
        $successText = 'Pairing saved. Save your work, then sign out of Windows and back in to start THEO with this pairing.'
    }
    $form.ResumeLayout($true)

    if ($SelftestOnly) {
        $out = @{
            guiReady   = $true
            standalone = $true
            pc         = [string]$env:COMPUTERNAME
            pairPrefill = [string]$txtPair.Text
        } | ConvertTo-Json -Compress
        Write-Output $out
        $form.Dispose()
        return
    }

    $script:runProc = $null
    $pollTimer = New-Object System.Windows.Forms.Timer
    $pollTimer.Interval = 220
    $pollTimer.Add_Tick({
        if ($script:runProc -and $script:runProc.HasExited) {
            $pollTimer.Stop()
            $exitCode = $script:runProc.ExitCode
            $script:runProc.Dispose()
            $script:runProc = $null
            if (Test-StandaloneHasLocalPairing) {
                $txtPair.Text = ''
                $pairPanel.Visible = $false
            } else {
                $txtPair.Enabled = $true
            }
            if ($exitCode -eq 0) {
                $txtPair.Text = ''
                $lblStatus.ForeColor = $okGreen
                $lblStatus.Text = $successText
                $btnInstall.Text = "Done"
                $btnInstall.Enabled = $false
                $btnClose.Text = "Done"
            } else {
                $lblStatus.ForeColor = $errRed
                $lblStatus.Text = if ($setupMessages.ContainsKey($exitCode)) {
                    $setupMessages[$exitCode]
                } else {
                    "Windows setup stopped unexpectedly (code $exitCode). Close setup and download PC Setup again."
                }
                if ($exitCode -in 19,20) { $txtPair.Clear() }
                $btnInstall.Text = "Retry"
                $btnInstall.Enabled = $true
            }
        }
    })

    $btnInstall.Add_Click({
        if ($script:runProc -and (-not $script:runProc.HasExited)) { return }
        $isPairedNow = Test-StandaloneHasLocalPairing
        $enteredCode = ($txtPair.Text -replace '\s+', '').Trim()
        $cleanDigits = ""
        if ((-not $isPairedNow) -and $enteredCode) {
            $cleanDigits = ($enteredCode -replace '\D+', '')
            if ($cleanDigits.Length -ne 6) {
                $lblStatus.ForeColor = $errRed
                $lblStatus.Text = "Pairing code must be 6 digits (for example 482-917)."
                return
            }
        }
        if ($pairOnly -and -not $cleanDigits) {
            $lblStatus.ForeColor = $errRed
            $lblStatus.Text = $setupMessages[25]
            return
        }
        $btnInstall.Enabled = $false
        $txtPair.Enabled = $false
        $lblStatus.ForeColor = $fgMain
        $lblStatus.Text = if ($pairOnly) { 'Pairing this PC...' } else { 'Installing THEO Hub...' }
        if ($PSCommandPath -and (Test-Path -LiteralPath $PSCommandPath)) {
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = 'powershell.exe'
            $psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Headless -SetupChild"
            if ($pairOnly) { $psi.Arguments += ' -PairExisting' }
            $psi.UseShellExecute = $false
            $psi.CreateNoWindow = $true
            # PowerShell callbacks cannot run on Process reader threads. The
            # child reports a safe stage code without any redirected pipes.
            $psi.EnvironmentVariables['THEO_SETUP_GUI'] = '0'
            if ($cleanDigits) {
                $psi.EnvironmentVariables['THEO_PAIR_CODE'] = $cleanDigits
            } else {
                $null = $psi.EnvironmentVariables.Remove('THEO_PAIR_CODE')
            }
            $p = New-Object System.Diagnostics.Process
            $p.StartInfo = $psi
            try {
                [void]$p.Start()
            } catch {
                $p.Dispose()
                $lblStatus.ForeColor = $errRed
                $lblStatus.Text = 'Could not launch Windows PowerShell. Check local application restrictions.'
                $txtPair.Enabled = $true
                $btnInstall.Enabled = $true
                return
            }
            $script:runProc = $p
            $pollTimer.Start()
        } else {
            $form.Update()
            try {
                if ($cleanDigits) { $env:THEO_PAIR_CODE = $cleanDigits } else { Remove-Item Env:\THEO_PAIR_CODE -ErrorAction SilentlyContinue }
                Invoke-StandaloneTheoBootstrap -Existing:$pairOnly
                $txtPair.Text = ''
                $pairPanel.Visible = $false
                $lblStatus.ForeColor = $okGreen
                $lblStatus.Text = $successText
                $btnInstall.Text = "Done"
                $btnClose.Text = "Done"
            } catch {
                if (Test-StandaloneHasLocalPairing) {
                    $txtPair.Text = ''
                    $pairPanel.Visible = $false
                } else {
                    $txtPair.Enabled = $true
                }
                $lblStatus.ForeColor = $errRed
                $lblStatus.Text = $_.Exception.Message
                $btnInstall.Text = "Retry"
                $btnInstall.Enabled = $true
            }
        }
    })

    $form.Add_FormClosing({
        param($sender, $e)
        if ($script:runProc -and (-not $script:runProc.HasExited)) {
            $ans = [System.Windows.Forms.MessageBox]::Show(
                "THEO PC Setup is currently installing. Cancel the running install and close?",
                "THEO PC Setup",
                [System.Windows.Forms.MessageBoxButtons]::YesNo,
                [System.Windows.Forms.MessageBoxIcon]::Warning
            )
            if ($ans -ne [System.Windows.Forms.DialogResult]::Yes) {
                $e.Cancel = $true
                return
            }
            try { $script:runProc.Kill() } catch {}
            try { $script:runProc.Dispose() } catch {}
            $script:runProc = $null
        }
        $pollTimer.Stop()
        $pollTimer.Dispose()
    })

    [void]$form.ShowDialog()
    $form.Dispose()
}

# Leave running and previously registered services to controlled migration.
function Test-HubRegistration {
    foreach ($file in @(
        (Join-Path $HOME '.claude\.theo-hub-bundle-stamp.json'),
        (Join-Path $HOME '.claude\theo-relay-keepalive.vbs'),
        (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\THEO-Relay-Keepalive.vbs')
    )) {
        if (Test-Path -LiteralPath $file) { return $true }
    }
    return $false
}

function Assert-FreshHubInstall {
    if (Test-HubRegistration) { $script:setupFailure = 11; throw 'THEO startup is already registered. Use the existing Hub update or migration.' }
    $active = Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='Code.exe'" -ErrorAction Stop |
        Where-Object { $_.CommandLine -match 'relay_keepalive\.cjs' }
    if ($active) { $script:setupFailure = 12; throw 'THEO Hub is already running. Use the existing Hub update or migration.' }
}

function Install-FreshHubFiles {
    param([string]$Stage, [string]$Node, [switch]$ParserOnly)
    $script:setupFailure = 14
    $zip = Join-Path $Stage 'theo-hub-bundle.zip'
    $payload = Join-Path $Stage 'payload'
    $expected = '__THEO_HUB_SHA256__'
    if ($expected -notmatch '^[0-9a-f]{64}$') {
        # Accept a local ZIP only if it matches this checkout's committed blob.
        if (-not $PSScriptRoot -or -not (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.git'))) {
            throw 'Use the published THEO installer or a trusted checkout.'
        }
        $blob = & git.exe -C $PSScriptRoot rev-parse 'HEAD:theo-hub-bundle.zip'
        if ($LASTEXITCODE -ne 0 -or -not $blob) { throw 'Missing committed THEO bundle.' }
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'theo-hub-bundle.zip') -Destination $zip
        $localHash = & git.exe -C $PSScriptRoot hash-object --no-filters -- $zip
        if ($LASTEXITCODE -ne 0 -or $localHash -ne $blob) { throw 'Local THEO bundle differs from the committed ZIP.' }
        $expected = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    } else {
        $bundleUrl = 'https://theo.husseinbdeir.workers.dev/theo-hub-bundle.zip'
        foreach ($delay in @(0, 2, 5)) {
            if ($delay) { Start-Sleep -Seconds $delay }
            try {
                Invoke-WebRequest -Uri $bundleUrl -OutFile $zip -UseBasicParsing -TimeoutSec 180 -MaximumRedirection 0
                break
            } catch {
                if ($delay -eq 5) { throw }
            }
        }
    }
    $script:setupFailure = 15
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $expected) {
        throw 'THEO bundle SHA-256 mismatch. Refresh the installer before retrying.'
    }
    $script:setupFailure = 16
    Expand-Archive -LiteralPath $zip -DestinationPath $payload
    $starter = Join-Path $payload 'scripts\relay_keepalive_start.ps1'
    if (-not (Select-String -LiteralPath $starter -SimpleMatch 'THEO_STANDALONE_HUB_V1' -Quiet)) {
        throw 'This release predates the standalone Hub. Refresh the installer once the new Hub is available.'
    }
    # Existing installations need only the parser from the pinned archive.
    # Do not execute the old installation or stage a new service over it.
    if ($ParserOnly) { return }
    Assert-FreshHubInstall
    # Before pairing, the digest is anchored to the HTTPS installer. Use an
    # ephemeral release descriptor, leaving the signed updater's stamp alone.
    $verify = @'
const fs = require('node:fs');
const path = require('node:path');
const [folder, zip, sha256, homeDir] = process.argv.slice(2);
const updater = require(path.join(folder, 'bundle-updater.js'));
const archive = fs.readFileSync(zip);
const { manifest, files } = updater.extractAndVerifyBundleZip(archive);
const { version, builtAt } = manifest;
const stampPath = path.join(folder, 'bootstrap-release.json');
fs.writeFileSync(stampPath, JSON.stringify({ version, builtAt, sha256 }));
const target = updater.stageStandaloneHub(archive, { homeDir, stampPath });
// A retry after a failed pair claim may reuse a previously staged installation.
for (const [name, bytes] of files) {
  if (!fs.readFileSync(path.join(target, name)).equals(bytes)) throw new Error('Modified Hub file ' + name);
}
'@
    $script:setupFailure = 17
    $verify | & $Node - $payload $zip $expected $HOME
    if ($LASTEXITCODE -ne 0) { throw 'Standalone THEO Hub verification or staging failed.' }
}

function Assert-ExistingPairTarget {
    $script:setupFailure = 24
    $dest = if ($env:THEO_CRED_PATH) { $env:THEO_CRED_PATH } else { Join-Path $HOME '.theo\credentials.json' }
    if (-not (Test-HubRegistration) -or (Test-Path -LiteralPath $dest) -or $env:THEO_EDGE_KEY -or $env:THEO_CLOUD_KEY) {
        throw 'Pairing requires a registered PC without saved credentials.'
    }
    if ($env:THEO_PAIR_TOKEN -or $env:THEO_PAIR_CODE -notmatch '^[0-9]{6}$') {
        $script:setupFailure = 25
        throw 'Use a fresh six-digit code.'
    }
}

function Invoke-StandaloneTheoBootstrap {
    param([switch]$Existing)
    if ($Existing) { Assert-ExistingPairTarget } else { Assert-FreshHubInstall }
    $root = Join-Path $HOME '.theo'
    $targetDir = Join-Path $root 'hub'
    [IO.Directory]::CreateDirectory($root) | Out-Null
    $lock = [IO.File]::Open((Join-Path $root 'hub-install.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    $stage = Join-Path $root ('hub-install-' + [guid]::NewGuid().ToString('N'))
    try {
        [IO.Directory]::CreateDirectory($stage) | Out-Null
        $priorCredPath = $env:THEO_CRED_PATH
        try {
            Invoke-StandaloneTheoInstall -Stage $stage -TargetDir $targetDir -Existing:$Existing
        } finally {
            if ($Existing) { $env:THEO_CRED_PATH = $priorCredPath }
        }
    } finally {
        $lock.Dispose()
        if ((Split-Path -Parent $stage) -eq $root -and (Split-Path -Leaf $stage) -match '^hub-install-[a-f0-9]{32}$') {
            Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

function Invoke-StandaloneTheoInstall {
    param([string]$Stage, [string]$TargetDir, [switch]$Existing)
    $script:setupFailure = 13
    $nodeExe = Get-StandaloneNode
    $portableNodeDir = Join-Path $HOME ".local\node"
    $portableNode = Join-Path $portableNodeDir "node.exe"

if (-not $nodeExe) {
    try {
        $archSlug = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'win-arm64' } else { 'win-x64' }
        $expectedSha = if ($archSlug -eq 'win-arm64') {
            '737cd7046d96575c2d6cd36e0355afba54b79296b0f403ef4b3b1b5852b10ab6'
        } else {
            '06067d4f0d463f90ed803d5eca5b039a05dec5d70fc7b7cc254803a59bd0e27c'
        }
        $nodeFolder = "node-v22.15.0-$archSlug"
        Write-Host "Bootstrapping portable Node.js v22.15.0 ($archSlug) into $portableNodeDir ..." -ForegroundColor Yellow
        $nZip = Join-Path $Stage "$nodeFolder.zip"
        $nExtract = Join-Path $Stage "runtime"
        New-Item -ItemType Directory -Force -Path $nExtract | Out-Null
        & curl.exe -L -s "https://nodejs.org/dist/v22.15.0/$nodeFolder.zip" -o $nZip
        if (Test-Path $nZip) {
            $gotSha = (Get-FileHash -LiteralPath $nZip -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($gotSha -eq $expectedSha) {
                if (Test-Path -LiteralPath $portableNodeDir) { throw 'An existing portable Node directory must be upgraded in place.' }
                [IO.Directory]::CreateDirectory((Split-Path -Parent $portableNodeDir)) | Out-Null
                Expand-Archive -Path $nZip -DestinationPath $nExtract -Force
                [IO.Directory]::Move((Join-Path $nExtract $nodeFolder), $portableNodeDir)
                if (Test-Path $portableNode) {
                    $nodeExe = $portableNode
                    Write-Host "[OK] Installed portable Node.js v22.15.0 at $portableNode" -ForegroundColor Green
                }
            } else {
                Write-Host "[WARN] Node.js archive SHA-256 mismatch ($gotSha); skipped portable extract." -ForegroundColor Yellow
            }
            Remove-Item $nZip -Force -ErrorAction SilentlyContinue
        }
    } catch { throw "Node.js bootstrap failed. $($_.Exception.Message)" }
}

if ($nodeExe -eq $portableNode) {
    $env:PATH = "$portableNodeDir;$env:PATH"
}

if (-not $nodeExe) {
    throw "Could not locate or install standalone Node.js 22 or later."
}

Install-FreshHubFiles -Stage $Stage -Node $nodeExe -ParserOnly:$Existing
if ($Existing) {
    Assert-ExistingPairTarget
    $targetDir = Join-Path $Stage 'payload'
    $destination = if ($env:THEO_CRED_PATH) { $env:THEO_CRED_PATH } else { Join-Path $HOME '.theo\credentials.json' }
    # Save privately, then publish with a no-overwrite rename, even on a concurrent pairing.
    $env:THEO_CRED_PATH = Join-Path $Stage 'pair.json'
}

# Optional 1-line pairing token / 6-digit code provisioning -> ~/.theo/credentials.json (mode 0600 / user ACL, #16).
# Claimed ONLY after bundle + Node are ready, and skipped when local pairing credentials already exist.
$onlyAllowsHub = [string]::IsNullOrWhiteSpace($Only) -or ((($Only -split ',') | ForEach-Object { $_.Trim().ToLowerInvariant() }) -contains 'theo-hub')
if ($Existing) {
    Claim-StandaloneTheoPairCode -RawCode $env:THEO_PAIR_CODE
} elseif ((Test-StandaloneHasLocalPairing) -or (-not $onlyAllowsHub)) {
    Remove-Item Env:\THEO_PAIR_CODE,Env:\THEO_PAIR_TOKEN -ErrorAction SilentlyContinue
} elseif ((-not $env:THEO_PAIR_TOKEN) -and $env:THEO_PAIR_CODE) {
    Write-Host "Claiming 6-digit THEO fleet pairing code ..." -ForegroundColor Yellow
    Claim-StandaloneTheoPairCode -RawCode $env:THEO_PAIR_CODE
    Write-Host "[OK] Claimed single-use pairing code" -ForegroundColor Green
}

if ($env:THEO_PAIR_TOKEN) {
    $script:setupFailure = 21
    $pairScript = @'
const path = require('path');
const { parsePairTokenBase64Url, saveTheoCredentials, loadTheoCredentials } = require(path.join(process.argv[2], 'device-identity.js'));
const parsed = parsePairTokenBase64Url(process.env.THEO_PAIR_TOKEN || '');
if (!parsed) {
  console.error('[ERROR] THEO_PAIR_TOKEN could not be decoded.');
  process.exit(2);
}
const existing = loadTheoCredentials();
const saved = saveTheoCredentials({
  ...existing,
  cloudUrl: parsed.cloudKey && parsed.cloudUrl ? parsed.cloudUrl : existing.cloudUrl,
  cloudKey: parsed.cloudKey || existing.cloudKey,
  edgeAccessKey: parsed.edgeAccessKey ? parsed.edgeAccessKey : (parsed.cloudKey ? '' : existing.edgeAccessKey),
  edgeRelayUrl: (parsed.edgeAccessKey || parsed.cloudKey) && parsed.edgeRelayUrl ? parsed.edgeRelayUrl : existing.edgeRelayUrl,
  port: parsed.port || existing.port || 4318
});
if (!saved.effectiveEdgeSecret || saved.effectiveEdgeSecret !== (parsed.edgeAccessKey || parsed.cloudKey)) process.exit(3);
console.log('[OK] Provisioned ~/.theo/credentials.json from THEO_PAIR_TOKEN');
process.exit(0);
'@
    $pairScript | & $nodeExe - $targetDir
    $pairExit = $LASTEXITCODE
    Remove-Item Env:\THEO_PAIR_TOKEN -ErrorAction SilentlyContinue
    if ($pairExit -ne 0) {
        throw "THEO_PAIR_TOKEN could not be decoded or saved to ~/.theo/credentials.json."
    }
    $credFile = if ($env:THEO_CRED_PATH) { $env:THEO_CRED_PATH } else { Join-Path $HOME ".theo\credentials.json" }
    if (Test-Path $credFile) {
        $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        & icacls.exe $credFile /inheritance:r /grant:r "*$($sid):(F)" | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Could not protect the local pairing credentials.' }
    }
}

if ($Existing) {
    $script:setupFailure = 24
    if (-not (Test-HubRegistration)) { throw 'Startup registration changed.' }
    [IO.File]::Move($credFile, $destination)
    return
}

# Restore the snapshot and bootstrap memory from the installed Hub.
$script:setupFailure = 22
$jsScript = @'
const fs = require('fs');
const path = require('path');

(async () => {
  try {
    const os = require('os');
    const { AntigravityDataStore } = require(path.join(process.argv[2], 'store.js'));
    const st = new AntigravityDataStore();
    const fresh = await st.fetchCloudRelaySnapshotDirect();
    if (fresh && fresh.snapshot && Array.isArray(fresh.snapshot.rows) && fresh.snapshot.rows.length > 0) {
      const claudeDir = path.join(os.homedir(), '.claude');
      fs.mkdirSync(claudeDir, { recursive: true });
      const cachePath = path.join(claudeDir, '.theo-cloud-sessions-cache.json');
      fs.writeFileSync(cachePath, JSON.stringify({
        savedAt: Date.now(),
        snapshot: fresh.snapshot,
        threads: fresh.threads || {}
      }), 'utf8');
      console.log('[OK] Synced ' + fresh.snapshot.rows.length + ' sessions & groups from THEO Cloud Relay');
    }
  } catch (e) {}
  try {
    const os = require('os');
    const memRoot = path.join(os.homedir(), 'bhfirms', 'memory');
    const syncScript = path.join(process.argv[2], 'scripts', 'memory_cloud_sync.cjs');
    if (!fs.existsSync(path.join(memRoot, 'THEO.md')) && fs.existsSync(syncScript)) {
      const { runCloudSync } = require(syncScript);
      const mRes = await runCloudSync({ mode: 'bootstrap', memoryRoot: memRoot });
      if (mRes && mRes.ok) {
        console.log('[OK] Bootstrapped ' + mRes.pulledCount + ' files into ' + memRoot + ' from Cloudflare memory vault');
      }
    }
  } catch (e) {}
})().finally(() => {
  process.exit(0);
});
'@

$jsScript | & $nodeExe - $targetDir
if ($LASTEXITCODE -ne 0) { throw 'Failed to bootstrap THEO memory.' }

# The starter registers both Windows launchers and the desktop shortcut.
Assert-FreshHubInstall
$script:setupFailure = 23
$agentStarter = Join-Path $targetDir "scripts\relay_keepalive_start.ps1"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $agentStarter
if ($LASTEXITCODE -ne 0) { throw "Could not start standalone THEO Hub." }

    # Pre-seed ~/.claude/CLAUDE.md pointer and ~/.gemini/config (AGENTS.md + THEO project) so that
    # the first Claude Code or Antigravity session opened anywhere on this PC knows ~/bhfirms/memory/THEO.md
    # and the visual PC setup app without any OneDrive dependency.
    try {
        $theoRootGuess = if ($env:THEO_MEMORY_ROOT) { $env:THEO_MEMORY_ROOT } else { Join-Path $HOME "bhfirms\memory" }
        $theoIndexPath = Join-Path $theoRootGuess "THEO.md"
        $setupAppGuess = Join-Path $theoRootGuess "Set Up This PC.cmd"
        $ptrText = @"
# THEO

You are THEO, Hussein Bdeir's assistant. The project memory index lives outside this folder. Unless its text (the title ends "BHFIRMS & ISABI Systems Project Memory (Index)") is already in this conversation, read it before any BHFIRMS, ISABI or THEO work:

``$theoIndexPath``

It routes to the topic files and holds the hard rules (if PC setup updates are pending, tell the user to open ``$setupAppGuess`` — never ask them to run a terminal command). Skip it only for questions unrelated to those projects.
"@
        $claudePointer = Join-Path $HOME ".claude\CLAUDE.md"
        if (-not (Test-Path -LiteralPath $claudePointer)) {
            New-Item -ItemType Directory -Force -Path (Split-Path -Parent $claudePointer) | Out-Null
            [System.IO.File]::WriteAllText($claudePointer, ($ptrText -replace "`r`n", "`n"))
        }
        $gemConfigDir = Join-Path $HOME ".gemini\config"
        $gemAgentsPath = Join-Path $gemConfigDir "AGENTS.md"
        if (-not (Test-Path -LiteralPath $gemAgentsPath)) {
            New-Item -ItemType Directory -Force -Path $gemConfigDir | Out-Null
            [System.IO.File]::WriteAllText($gemAgentsPath, ($ptrText -replace "`r`n", "`n"))
            [System.IO.File]::SetLastWriteTimeUtc($gemAgentsPath, [datetime]::new(2000, 1, 1, 0, 0, 0, [System.DateTimeKind]::Utc))
        }
        $gemProjDir = Join-Path $gemConfigDir "projects"
        New-Item -ItemType Directory -Force -Path $gemProjDir | Out-Null
        $theoFolderPosix = $theoRootGuess.Replace('\', '/')
        $driveLower = $theoFolderPosix.Substring(0, 1).ToLowerInvariant()
        $escapedRest = [System.Uri]::EscapeDataString($theoFolderPosix.Substring(2)).Replace('%2F', '/')
        $projPayload = @"
{
  "id": "c509f84b-f012-4596-9da5-8fec208449e8",
  "name": "THEO",
  "projectResources": {
    "resources": [
      {
        "folderUri": "file:///${driveLower}%3A${escapedRest}"
      }
    ]
  }
}
"@
        [System.IO.File]::WriteAllText((Join-Path $gemProjDir "c509f84b-f012-4596-9da5-8fec208449e8.json"), $projPayload)
    } catch {}

    Write-Host ""
    Write-Host "=== Standalone THEO Hub installed! ===" -ForegroundColor Green
    Write-Host "Open THEO in your browser to verify this PC in your fleet." -ForegroundColor Cyan
    Write-Host "Use 'Set Up This PC.cmd' in ~/bhfirms/memory to complete PC setup." -ForegroundColor Yellow
}

if ($Check) {
    Invoke-StandaloneTheoCheck
    return
}

if ($wantGui) {
    Show-StandaloneBootstrapGui -SelftestOnly:$SelftestGui
} else {
    try {
        Invoke-StandaloneTheoBootstrap -Existing:$PairExisting
    } catch {
        if ($SetupChild) { exit $script:setupFailure }
        throw
    }
}

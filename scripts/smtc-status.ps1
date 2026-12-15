# Windows PowerShell 5.1; one-shot JSON snapshot for the connection check panel.
# Reads installed/running official music apps and the SMTC sessions Windows exposes.
# ASCII-only: PowerShell 5.1 reads this file without a UTF-8 BOM as ANSI.
param([switch]$AppsOnly)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

function Await-WinRT($operation, $resultType) {
    $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    $task = $method.MakeGenericMethod($resultType).Invoke($null, @($operation))
    if (-not $task.Wait(5000)) { throw 'Windows media API timeout' }
    return $task.Result
}

$sessions = @()
$errorText = ''
if (-not $AppsOnly) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    try {
        $managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
        $propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
        $manager = Await-WinRT ($managerType::RequestAsync()) $managerType
        foreach ($session in $manager.GetSessions()) {
            $info = $session.GetPlaybackInfo()
            $playback = $info.PlaybackStatus.ToString()
            if ($playback -eq 'Closed') { continue }
            $type = ''
            try { $type = [string]$info.PlaybackType } catch {}
            $title = ''
            $artist = ''
            try {
                $props = Await-WinRT ($session.TryGetMediaPropertiesAsync()) $propsType
                $title = $props.Title
                $artist = $props.Artist
            } catch {}
            $sessions += @{ app = $session.SourceAppUserModelId; status = $playback; type = $type; title = $title; artist = $artist }
        }
    } catch {
        $errorText = $_.Exception.Message
    }
}

$apps = @(
    @{ id = 'netease'; name = 'NetEase Cloud Music'; installed = $false; running = $false; version = ''; path = '' },
    @{ id = 'qq'; name = 'QQ Music'; installed = $false; running = $false; version = ''; path = '' },
    @{ id = 'kugou'; name = 'Kugou Music'; installed = $false; running = $false; version = ''; path = '' },
    @{ id = 'kuwo'; name = 'Kuwo Music'; installed = $false; running = $false; version = ''; path = '' },
    @{ id = 'qishui'; name = 'Qishui Music'; installed = $false; running = $false; version = ''; path = '' },
    @{ id = 'spotify'; name = 'Spotify'; installed = $false; running = $false; version = ''; path = '' },
    @{ id = 'apple'; name = 'Apple Music'; installed = $false; running = $false; version = ''; path = '' },
    @{ id = 'youtube'; name = 'YouTube Music'; installed = $false; running = $false; version = ''; path = '' }
)

# DisplayName regexes use .NET \u escapes so this file stays ASCII.
$displayNames = @(
    @{ index = 0; regex = '\u7f51\u6613\u4e91\u97f3\u4e50' },
    @{ index = 1; regex = 'QQ\u97f3\u4e50' },
    @{ index = 2; regex = '\u9177\u72d7\u97f3\u4e50' },
    @{ index = 3; regex = '\u9177\u6211\u97f3\u4e50' },
    @{ index = 4; regex = '\u6c7d\u6c34\u97f3\u4e50|SodaMusic' },
    @{ index = 5; regex = '^Spotify' },
    @{ index = 6; regex = '^Apple Music' },
    @{ index = 7; regex = '^YouTube Music' }
)
$uninstallRoots = @(
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
foreach ($root in $uninstallRoots) {
    foreach ($item in (Get-ItemProperty $root -ErrorAction SilentlyContinue)) {
        foreach ($name in $displayNames) {
            if ($item.DisplayName -match $name.regex) {
                $app = $apps[$name.index]
                $app.installed = $true
                $app.version = [string]$item.DisplayVersion
                if ($item.InstallLocation) { $app.path = [string]$item.InstallLocation } else { $app.path = [string]$item.DisplayIcon }
            }
        }
    }
}

$processNames = @(Get-Process -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ProcessName)
$processPatterns = @(
    @{ index = 0; regex = 'cloudmusic' },
    @{ index = 1; regex = 'QQMusic' },
    @{ index = 2; regex = 'KuGou' },
    @{ index = 3; regex = 'kwmusic|Kuwo' },
    @{ index = 4; regex = 'SodaMusic|Qishui' },
    @{ index = 5; regex = '^Spotify' },
    @{ index = 6; regex = 'AppleMusic' },
    @{ index = 7; regex = 'YouTube Music|youtube-music-desktop' }
)
foreach ($pattern in $processPatterns) {
    if (@($processNames | Where-Object { $_ -match $pattern.regex }).Count -gt 0) { $apps[$pattern.index].running = $true }
}

$installPaths = @(
    @{ index = 0; paths = @("$env:LOCALAPPDATA\Netease\CloudMusic") },
    @{ index = 1; paths = @("$env:LOCALAPPDATA\Tencent\QQMusic") },
    @{ index = 2; paths = @("$env:ProgramFiles\KuGou", "${env:ProgramFiles(x86)}\KuGou") },
    @{ index = 3; paths = @("$env:ProgramFiles\Kuwo", "${env:ProgramFiles(x86)}\Kuwo") },
    @{ index = 4; paths = @("$env:LOCALAPPDATA\Programs\SodaMusic", "$env:LOCALAPPDATA\SodaMusic", "$env:ProgramFiles\SodaMusic", "${env:ProgramFiles(x86)}\SodaMusic") },
    @{ index = 5; paths = @("$env:APPDATA\Spotify\Spotify.exe", "$env:LOCALAPPDATA\Microsoft\WindowsApps\Spotify.exe") },
    @{ index = 6; paths = @("$env:LOCALAPPDATA\Microsoft\WindowsApps\AppleMusic.exe") },
    @{ index = 7; paths = @("$env:LOCALAPPDATA\Programs\YouTube Music", "$env:LOCALAPPDATA\Programs\youtube-music-desktop-app", "$env:LOCALAPPDATA\youtube-music-desktop-app", "$env:ProgramFiles\YouTube Music", "${env:ProgramFiles(x86)}\YouTube Music") }
)
foreach ($check in $installPaths) {
    if ($apps[$check.index].installed) { continue }
    foreach ($path in $check.paths) {
        if ($path -and (Test-Path $path)) { $apps[$check.index].installed = $true; break }
    }
}

# Qishui Music may ship as a Store/MSIX package under SodaMusic or Qishui.
if (-not $apps[4].installed) {
    try {
        if (@(Get-AppxPackage -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'SodaMusic|Qishui' }).Count -gt 0) {
            $apps[4].installed = $true
        }
    } catch {}
}

# Apple Music ships as an MSIX package and may not appear in the uninstall registry.
if (-not $apps[6].installed) {
    try {
        if (@(Get-AppxPackage -Name 'AppleInc.AppleMusicWin*' -ErrorAction SilentlyContinue).Count -gt 0) {
            $apps[6].installed = $true
        }
    } catch {}
}

@{ sessions = $sessions; apps = $apps; error = $errorText } | ConvertTo-Json -Compress -Depth 6

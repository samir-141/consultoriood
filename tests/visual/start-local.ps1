# Run from the worktree root. Keep this shell alive during the two audit phases.
$ErrorActionPreference = 'Stop'
$workspace = (Get-Location).Path
if ((Get-ChildItem -Force -File '.env*' | Where-Object Name -ne '.env.example') -or
    (Get-NetTCPConnection -LocalPort 3324 -State Listen -ErrorAction SilentlyContinue)) {
  throw 'The audit needs a clean worktree environment and its own free port 3324.'
}
$privateDir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("dental-a04-" + [guid]::NewGuid()))
$cache = (Resolve-Path '../pleco/.next/static').Path
$styles = (Get-ChildItem "$cache/chunks/*.css" | Get-Content -Raw) -join ''
$fonts = @{}
foreach ($family in 'Montserrat','Merriweather') {
  $face = [regex]::Matches($styles, "@font-face\{font-family:${family};[^}]+\}") |
    Where-Object Value -Match 'unicode-range:U\+\?\?' | Select-Object -First 1
  if (!$face) { throw "Compiled Latin font missing for $family" }
  $filename = [regex]::Match($face.Value, 'media/([^)]*)').Groups[1].Value
  $asset = (Resolve-Path "$cache/media/$filename").Path.Replace('\','/').Substring(2)
  $weights = if ($family -eq 'Montserrat') { '400;500;600;700;800' } else { '700;900' }
  $fonts["https://fonts.googleapis.com/css2?family=${family}:wght@$weights&display=swap"] =
    "/* latin */`n@font-face {`nfont-family: '$family';`nfont-style: normal;`nfont-weight: 100 900;`nsrc: url($asset) format('woff2');`n}"
}
$mock = Join-Path $privateDir 'fonts.json'
[IO.File]::WriteAllText($mock, ($fonts | ConvertTo-Json))
$keep = 'PATH','PATHEXT','SystemRoot','SYSTEMDRIVE','COMSPEC','TEMP','TMP','LOCALAPPDATA','APPDATA','USERPROFILE','WINDIR','ProgramFiles','ProgramFiles(x86)','ProgramData','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE'
@(Get-ChildItem Env:) | Where-Object Name -NotIn $keep | ForEach-Object {
  [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process')
}
$env:DENTAL_DATA_DIR = Join-Path $privateDir 'postgres'
$env:DENTAL_DEMO_MODE = 'true'
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:NEXT_FONT_GOOGLE_MOCKED_RESPONSES = $mock
$env:NODE_OPTIONS = '--require="' + $workspace.Replace('\','/') + '/tests/visual/localhost-only.cjs"'
$env:UV_THREADPOOL_SIZE = '2'
# Next dev logs may contain a management path. Keep the console and evidence free of them.
$ErrorActionPreference = 'Continue'
npm.cmd run dev -- --webpack -p 3324 2>&1 | ForEach-Object {
  $line = "$_"
  if ($line -match 'Ready in|Local:|Failed to compile|Missing mocked response|Cannot find module|Module not found') {
    Write-Output $line
  }
}

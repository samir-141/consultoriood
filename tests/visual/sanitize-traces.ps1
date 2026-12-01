# Sanitize the public-only Playwright traces produced by audit-runner.mjs.
# Run from the worktree root after each audit phase. Never publish the raw zips.
param(
  [Parameter(Mandatory = $true)][ValidateSet('before', 'after')][string]$Phase
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = (Get-Location).Path
$traceDir = Join-Path $root 'project-management/evidence/traces'
$logDir = Join-Path $root 'project-management/evidence/logs'
$source = Join-Path $traceDir "public-$Phase.zip"
if (!(Test-Path $source)) { throw "Missing trace: $source" }

$work = Join-Path $env:TEMP ("a04-trace-" + $Phase + "-" + [guid]::NewGuid().ToString('N'))
$dest = Join-Path $work 'extracted'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
[System.IO.Compression.ZipFile]::ExtractToDirectory($source, $dest)

# Screencast frames can render fixture names/tokens; drop them instead of trying to edit JPEGs.
$screencasts = Join-Path $dest 'screencast'
$droppedFrames = 0
if (Test-Path $screencasts) {
  $droppedFrames = @(Get-ChildItem -File -Recurse $screencasts).Count
  Remove-Item -Recurse -Force $screencasts
}

$traceFile = Join-Path $dest 'trace.trace'
if (!(Test-Path $traceFile)) { throw 'Sanitized trace is missing trace.trace' }
$traceText = Get-Content -Raw $traceFile
$tokens = @([regex]::Matches($traceText, '[a-f0-9]{64}') | ForEach-Object { $_.Value } | Sort-Object -Unique)

$replacements = [ordered]@{
  'Paciente Auditoria Visual' = '[FIXTURE_NAME]'
  'LUCIA FERNANDA PAREDES QUISPE' = '[FIXTURE_NAME]'
  'LUCIA FERNANDA' = '[FIXTURE_NAME]'
  'PAREDES' = '[FIXTURE_SURNAME]'
  'QUISPE' = '[FIXTURE_SURNAME]'
  'visual.test@example.test' = '[FIXTURE_EMAIL]'
  'bad@demo.test' = '[FIXTURE_INVALID_EMAIL]'
  'WrongPass123' = '[FIXTURE_INVALID_PASSWORD]'
  'admin@clinicagd.pe' = '[FIXTURE_ROLE_EMAIL]'
  'recepcion@clinicagd.pe' = '[FIXTURE_ROLE_EMAIL]'
  'odontologia@clinicagd.pe' = '[FIXTURE_ROLE_EMAIL]'
  'DemoDental!101' = '[FIXTURE_ROLE_PASSWORD]'
  'YAPE-DEMO-3324' = '[FIXTURE_OPERATION]'
  '966111222' = '[FIXTURE_PHONE]'
  '71234567' = '[FIXTURE_DNI]'
  'mi-cita/token-invalido-000' = '/mi-cita/[REDACTED_TOKEN]'
}
foreach ($token in $tokens) { $replacements[$token] = '[REDACTED_TOKEN]' }

$textExtensions = @('.trace', '.stacks', '.json', '.jsonl', '.html', '.css', '.js', '.txt', '.xml', '.svg')
$filesEdited = 0
foreach ($file in Get-ChildItem -File -Recurse $dest) {
  if ($textExtensions -notcontains $file.Extension.ToLowerInvariant()) { continue }
  $text = Get-Content -Raw -LiteralPath $file.FullName
  foreach ($entry in $replacements.GetEnumerator()) {
    $text = $text.Replace($entry.Key, $entry.Value)
  }
  # Catch token fragments embedded in encoded URLs after the literal pass.
  $text = [regex]::Replace($text, 'mi-cita/[A-Za-z0-9_-]{16,}', '/mi-cita/[REDACTED_TOKEN]')
  [IO.File]::WriteAllText($file.FullName, $text, (New-Object Text.UTF8Encoding($false)))
  $filesEdited++
}

$stagedZip = Join-Path $work "public-$Phase-sanitized.zip"
$items = @(Get-ChildItem -Force -Path $dest | ForEach-Object { $_.FullName })
Compress-Archive -LiteralPath $items -DestinationPath $stagedZip -CompressionLevel Optimal
Move-Item -Force $stagedZip $source

# Verify the staged artifact from disk; do not trust the in-memory edits.
$hits = @{}
$archive = [System.IO.Compression.ZipFile]::OpenRead($source)
try {
  foreach ($entry in $archive.Entries) {
    if ($textExtensions -notcontains [IO.Path]::GetExtension($entry.FullName).ToLowerInvariant()) { continue }
    $reader = New-Object IO.StreamReader($entry.Open())
    try { $content = $reader.ReadToEnd() } finally { $reader.Dispose() }
    foreach ($pattern in @('[a-f0-9]{64}', 'mi-cita/[A-Za-z0-9_-]{16,}', '71234567', '966111222', 'visual\.test@example\.test', 'bad@demo\.test', 'WrongPass123', 'admin@clinicagd\.pe', 'recepcion@clinicagd\.pe', 'odontologia@clinicagd\.pe', 'DemoDental!101', 'Paciente Auditoria', 'LUCIA FERNANDA', 'YAPE-DEMO-3324', 'set-cookie', 'authorization')) {
      $count = @([regex]::Matches($content, $pattern, 'IgnoreCase')).Count
      if ($count -gt 0) { $hits[$pattern] = [int]$hits[$pattern] + $count }
    }
  }
} finally { $archive.Dispose() }
Remove-Item -Recurse -Force $work

$report = [ordered]@{
  phase = $Phase
  timestamp = (Get-Date).ToUniversalTime().ToString('o')
  source = "project-management/evidence/traces/public-$Phase.zip"
  tokensRedacted = $tokens.Count
  textFilesEdited = $filesEdited
  screencastFramesDropped = $droppedFrames
  verification = $hits
  result = if ($hits.Count -eq 0) { 'clean' } else { 'needs-review' }
}
$reportPath = Join-Path $logDir "trace-sanitization-$Phase.json"
[IO.File]::WriteAllText($reportPath, ($report | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding($false)))
Write-Output ($report | ConvertTo-Json -Depth 5)
if ($hits.Count -gt 0) { throw "Sanitized trace still contains sensitive patterns; see $reportPath" }

# Scans a file with Microsoft Defender, first proving the scanner really works
# by giving it EICAR, the harmless industry-standard test file.
# Defender uses exit code 2 both for "found a threat" and "could not run", so
# the result is read from its words instead.
param([string]$File)
$PSNativeCommandUseErrorActionPreference = $false
$mp = "$env:ProgramFiles\Windows Defender\MpCmdRun.exe"
$path = (Resolve-Path $File).Path
$sample = Join-Path $env:TEMP 'scanner-check.txt'

function Scan($target) {
  $text = (& $mp -Scan -ScanType 3 -File $target -DisableRemediation | Out-String)
  Write-Host $text
  if ($text -match 'found no threats') { return 'clean' }
  if ($text -match 'found \d+ threats|Threat information') { return 'threat' }
  return 'error'
}

& $mp -SignatureUpdate
$working = $false
foreach ($try in 1..6) {
  Get-Service WinDefend | Format-List Status, StartType | Out-String | Write-Host
  Start-Service WinDefend -ErrorAction Continue
  [IO.File]::WriteAllText($sample, 'X5O!P%@AP[4\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')
  if ((Scan $sample) -eq 'threat') { $working = $true; break }
  Start-Sleep 8
}
Remove-Item $sample -ErrorAction SilentlyContinue
if (-not $working) {
  Write-Host '::warning::SKIPPED: Microsoft Defender does not work on this machine. The app was NOT scanned by it.'
  exit 0
}
$result = Scan $path
if ($result -ne 'clean') { throw "Defender result for the app: $result" }
Write-Host "PASS  Microsoft Defender caught the test file and found no threats in $path"
exit 0

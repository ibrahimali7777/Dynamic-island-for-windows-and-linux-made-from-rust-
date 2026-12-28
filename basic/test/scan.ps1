# Scans a file with Microsoft Defender, first proving the scanner really works
# by giving it EICAR, the harmless industry-standard test file.
param([string]$File)
$PSNativeCommandUseErrorActionPreference = $false
$mp = (Get-ChildItem "$env:ProgramData\Microsoft\Windows Defender\Platform\*\MpCmdRun.exe" -ErrorAction SilentlyContinue | Select-Object -Last 1).FullName
if (-not $mp) { $mp = "$env:ProgramFiles\Windows Defender\MpCmdRun.exe" }
& $mp -SignatureUpdate
$sample = Join-Path $env:TEMP 'scanner-check.txt'
[IO.File]::WriteAllText($sample, 'X5O!P%@AP[4\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')
& $mp -Scan -ScanType 3 -File $sample -DisableRemediation
$control = $LASTEXITCODE
Remove-Item $sample -ErrorAction SilentlyContinue
if ($control -ne 2) { throw "The scanner missed the test file (exit $control), so its result would mean nothing." }
$path = (Resolve-Path $File).Path
& $mp -Scan -ScanType 3 -File $path -DisableRemediation
if ($LASTEXITCODE -ne 0) { throw "Defender reported a problem (exit $LASTEXITCODE)." }
Write-Host "PASS  Microsoft Defender found no threats in $path"
exit 0

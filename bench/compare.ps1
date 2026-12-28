# Installs both versions on the same Windows machine and measures them the same way,
# by watching the actual screen. Expects the installers in ./got.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class S {
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("gdi32.dll")] static extern uint GetPixel(IntPtr dc, int x, int y);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SystemParametersInfoW")] public static extern bool SetWallpaper(uint a, uint b, string f, uint c);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  static IntPtr dc = GetDC(IntPtr.Zero);
  public static bool Dark(int x, int y) { uint c = GetPixel(dc, x, y); return (c & 255) < 130 && (c >> 8 & 255) < 130 && (c >> 16 & 255) < 130; }
}
'@
$apps = @(
  @{ Name = 'Basic'; Setup = 'got/windows-basic/Dynamic-Island-Windows-Basic-Setup.exe'; Folder = "$env:LOCALAPPDATA\Programs\dynamic-island-basic"; Exe = 'Dynamic Island.exe' },
  @{ Name = 'Rust'; Setup = 'got/windows-rust/Dynamic-Island-Windows-Rust-Setup.exe'; Folder = "$env:LOCALAPPDATA\Dynamic Island Rust"; Exe = 'dynamic-island-rust.exe' }
)
$mid = [int]([Windows.Forms.Screen]::PrimaryScreen.Bounds.Width / 2)
[S]::SetCursorPos(5, 700) | Out-Null
(New-Object -ComObject Shell.Application).MinimizeAll()
# A light wallpaper, so the island is easy to see on it.
$wall = Join-Path $env:TEMP 'wall.bmp'
$i = New-Object Drawing.Bitmap 1920, 1080
[Drawing.Graphics]::FromImage($i).Clear([Drawing.Color]::FromArgb(225, 225, 225))
$i.Save($wall, [Drawing.Imaging.ImageFormat]::Bmp)
[S]::SetWallpaper(20, 0, $wall, 3) | Out-Null
Start-Sleep 2

function Median($v) { $s = @($v | Sort-Object); $s[[int][math]::Floor($s.Count / 2)] }
function WaitFor([scriptblock]$ready, $seconds, $what) {
  $t = [Diagnostics.Stopwatch]::StartNew()
  while (-not (& $ready)) { if ($t.Elapsed.TotalSeconds -gt $seconds) { throw "Timed out: $what" } }
}
# The notch, or the panel if that was faster.
function Shown { [S]::Dark($mid + 20, 4) -or [S]::Dark($mid - 50, 20) }
function Open($app) {
  [S]::SetCursorPos($mid, 4) | Out-Null
  if (Shown) { throw 'The screen is already dark where the island goes' }
  $t = [Diagnostics.Stopwatch]::StartNew()
  $app.Process = Start-Process (Join-Path $app.Folder $app.Exe) -PassThru
  WaitFor { Shown } 40 "$($app.Name) to appear"
  $shown = $t.Elapsed.TotalMilliseconds
  # The mouse is already waiting there, so the panel opens as soon as the app can react.
  WaitFor { [S]::Dark($mid, 218) } 40 "$($app.Name) to react"
  $ready = $t.Elapsed.TotalMilliseconds
  [S]::SetCursorPos(5, 700) | Out-Null
  WaitFor { -not [S]::Dark($mid, 218) } 10 'the panel to close'
  $shown, $ready
}
function Close-App($app) {
  Start-Process (Join-Path $app.Folder $app.Exe) -ArgumentList '--quit' -Wait
  if (-not $app.Process.WaitForExit(10000)) { throw "$($app.Name) did not quit" }
  WaitFor { -not (Shown) } 10 'the island to disappear'
  Start-Sleep 2
}
function Family($id) {
  $all = Get-CimInstance Win32_Process
  $ids = @($id)
  do {
    $n = $ids.Count
    $ids += @($all | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | ForEach-Object ProcessId)
  } while ($ids.Count -gt $n)
  $ids
}

foreach ($a in $apps) {
  Start-Process (Resolve-Path $a.Setup) -ArgumentList '/S' -Wait
  $a.Open = @(); $a.Ready = @(); $a.Copy = @(); $a.Memory = @(); $a.Cpu = @(); $a.Failed = 0
  $a.SetupMB = (Get-Item $a.Setup).Length / 1MB
  $a.InstalledMB = (Get-ChildItem $a.Folder -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
}
$alone = 0
foreach ($i in 1..16) { try { [Windows.Forms.Clipboard]::SetText("alone $i") } catch { $alone++ }; Start-Sleep -Milliseconds 200 }
# Take turns, so a slow moment on the machine does not hurt only one of them.
foreach ($round in 0..8) {
  foreach ($a in $apps) {
    $shown, $ready = Open $a
    if ($round -eq 0) { $a.First = $shown; $a.FirstReady = $ready } else { $a.Open += $shown; $a.Ready += $ready }
    Start-Sleep 1
    Close-App $a
  }
}
foreach ($round in 1..2) {
  foreach ($a in $apps) {
    Open $a | Out-Null
    Start-Sleep 10
    $ids = Family $a.Process.Id
    $cpu = { (Get-Process -Id $ids -ErrorAction SilentlyContinue | ForEach-Object { $_.TotalProcessorTime.TotalMilliseconds } | Measure-Object -Sum).Sum }
    $before = & $cpu
    Start-Sleep 15
    $a.Cpu += ((& $cpu) - $before) / 15000 * 100
    $parts = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object IDProcess -in $ids
    $a.Memory += ($parts | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB
    Write-Host "$($a.Name), high-end: $(($parts | ForEach-Object { '{0} {1:n1}' -f $_.Name, ($_.WorkingSetPrivate / 1MB) }) -join ', ')"
    # This spot is dark only while the island is stretched for "Copied"; its text ends before it.
    foreach ($i in 1..8) {
      Start-Sleep -Milliseconds (2300 + (Get-Random -Maximum 400))
      $t = [Diagnostics.Stopwatch]::StartNew()
      try { [Windows.Forms.Clipboard]::SetText("copy $round $i $($a.Name)") } catch { $a.Failed++; continue }
      WaitFor { [S]::Dark($mid + 78, 20) } 5 "Copied to show in $($a.Name), try $i"
      $a.Copy += $t.Elapsed.TotalMilliseconds
    }
    Start-Sleep 3
    Close-App $a
  }
}
# Low-end mode, switched on by clicking it in Settings, and measured the same way.
function Click($x, $y) { [S]::SetCursorPos($x, $y) | Out-Null; Start-Sleep -Milliseconds 400; [S]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [S]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 800 }
foreach ($a in $apps) {
  Open $a | Out-Null
  [S]::SetCursorPos($mid, 4) | Out-Null
  Start-Sleep 1
  Click ($mid - 57) 27
  Click ($mid + 100) 62
  [S]::SetCursorPos(5, 700) | Out-Null
  Start-Sleep 28
  $ids = Family $a.Process.Id
  $parts = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object IDProcess -in $ids
  $a.Low = ($parts | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB
  Write-Host "$($a.Name), low-end: $(($parts | ForEach-Object { '{0} {1:n1}' -f $_.Name, ($_.WorkingSetPrivate / 1MB) }) -join ', ')"
  Close-App $a
}
$logic = @{ Basic = (node bench/history.js | ConvertFrom-Json); Rust = (& ./got/bench-tool/bench.exe | ConvertFrom-Json) }

$rows = foreach ($a in $apps) {
  $a.Result = [ordered]@{
    'First time: visible (ms)' = $a.First
    'First time: ready to use (ms)' = $a.FirstReady
    'Usually: visible (ms)' = Median $a.Open
    'Usually: ready to use (ms)' = Median $a.Ready
    'Copy until "Copied" shows (ms)' = Median $a.Copy
    'Search 100 long items (microseconds)' = $logic[$a.Name].searchMicros
    'Add an item (microseconds)' = $logic[$a.Name].addMicros
    'Memory at rest (MB)' = ($a.Memory | Measure-Object -Average).Average
    'Memory at rest, low-end mode (MB)' = $a.Low
    'Processor at rest (% of one core)' = ($a.Cpu | Measure-Object -Average).Average
    'Installer (MB)' = $a.SetupMB
    'Installed (MB)' = $a.InstalledMB
  }
}
$out = @('| Measure | Basic | Rust | Basic / Rust |', '|---|---|---|---|')
foreach ($k in $apps[0].Result.Keys) {
  $b = $apps[0].Result[$k]; $r = $apps[1].Result[$k]
  $out += '| {0} | {1:N1} | {2:N1} | {3:N1}x |' -f $k, $b, $r, $(if ($r) { $b / $r } else { 0 })
}
$out += '', "All opens, ms. Basic: $(($apps[0].Open | ForEach-Object { [int]$_ }) -join ' '). Rust: $(($apps[1].Open | ForEach-Object { [int]$_ }) -join ' ')."
$out += "All copies, ms. Basic: $(($apps[0].Copy | ForEach-Object { [int]$_ }) -join ' '). Rust: $(($apps[1].Copy | ForEach-Object { [int]$_ }) -join ' ')."
$out += "Copies that failed in the other app. Basic: $($apps[0].Failed) of 16. Rust: $($apps[1].Failed) of 16. With no island open: $alone of 16."
$out | Write-Host
if ($env:GITHUB_STEP_SUMMARY) { $out | Add-Content $env:GITHUB_STEP_SUMMARY }

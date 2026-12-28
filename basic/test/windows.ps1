# Installs the finished app on a real Windows desktop and checks it there.
# Used by the GitHub build, for both versions. -Exe is where it installs, inside
# the user's local app data folder.
param([string]$Setup, [string]$Out, [string]$Exe)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
New-Item -ItemType Directory -Force $Out | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public struct R { public int L, T, Rt, B; }
public static class W {
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a, uint b, ref R r, uint c);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr a, IntPtr b);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  public static int Top() { var r = new R(); SystemParametersInfo(0x30, 0, ref r, 0); return r.T; }
}
'@
$failed = @()
function Check($name, $ok, $detail) {
  Write-Host ("{0}  {1}  ({2})" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name, $detail)
  if (-not $ok) { $script:failed += $name }
}
function Shot($name) {
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $i = New-Object Drawing.Bitmap $b.Width, $b.Height
  [Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size)
  $i.Save((Join-Path $Out "$name.png"))
}
function Light($x, $y) {
  $i = New-Object Drawing.Bitmap 1, 1
  [Drawing.Graphics]::FromImage($i).CopyFromScreen($x, $y, 0, 0, $i.Size)
  $i.GetPixel(0, 0).GetBrightness()
}

# Seconds until something is true, or -1 if it never happens.
function Until([scriptblock]$ready, $limit = 6) {
  $t = [Diagnostics.Stopwatch]::StartNew()
  while (-not (& $ready)) { if ($t.Elapsed.TotalSeconds -gt $limit) { return -1 }; Start-Sleep -Milliseconds 15 }
  [math]::Round($t.Elapsed.TotalSeconds, 2)
}

$before = [W]::Top()
Start-Process $Setup -ArgumentList '/S' -Wait
$exe = Join-Path $env:LOCALAPPDATA $Exe
$name = [IO.Path]::GetFileNameWithoutExtension($exe)
Check 'installs without admin rights' (Test-Path $exe) $exe
[W]::SetCursorPos(5, 700) | Out-Null
$t = [Diagnostics.Stopwatch]::StartNew()
$app = Start-Process $exe -PassThru
# Nothing else happens on the desktop meanwhile, so the app must manage alone.
while ([W]::Top() -eq $before -and $t.Elapsed.TotalSeconds -lt 30) { Start-Sleep -Milliseconds 50 }
$took = [math]::Round($t.Elapsed.TotalSeconds, 1)
Start-Sleep 3
$island = [W]::FindWindow([NullString]::Value, 'Dynamic Island')
Check 'island is visible' ([W]::IsWindowVisible($island)) $island
$top = [W]::Top()
Check 'strip is reserved' ($top -ge $before + 36) "work area starts at $top, was $before, after $took s on the very first start"

$form = "Add-Type -AssemblyName System.Windows.Forms; `$f = New-Object Windows.Forms.Form; `$f.Text = '{0}'; {1}; [Windows.Forms.Application]::Run(`$f)"
$max = Start-Process pwsh -PassThru -ArgumentList '-NoProfile', '-Command', ($form -f 'MaxTest', '$f.WindowState = ''Maximized''')
Start-Sleep 5
$r = New-Object R
$h = [W]::FindWindow([NullString]::Value, 'MaxTest')
[W]::GetWindowRect($h, [ref]$r) | Out-Null
Check 'maximized window starts below the island' ($h -ne 0 -and $r.T -ge $top - 12) "window top is $($r.T)"
Shot 'windows-1-resting'
$mid = [int]([Windows.Forms.Screen]::PrimaryScreen.Bounds.Width / 2)
$float = Start-Process pwsh -PassThru -ArgumentList '-NoProfile', '-Command', ($form -f 'FloatTest', "`$f.StartPosition = 'Manual'; `$f.Bounds = New-Object Drawing.Rectangle $($mid - 200), 90, 400, 200")
Start-Sleep 4
function TopOf($title) { $q = New-Object R; [W]::GetWindowRect([W]::FindWindow([NullString]::Value, $title), [ref]$q) | Out-Null; $q.T }
$floatTop = TopOf 'FloatTest'; $maxTop = TopOf 'MaxTest'
# A real browser, because its tabs are what must not be covered.
Start-Process msedge -ArgumentList '--start-maximized', '--no-first-run', '--disable-features=msEdgeStartupBoost', 'about:blank'
function EdgeTop { $e = @(Get-Process msedge -ErrorAction SilentlyContinue | Where-Object MainWindowHandle)[0]; if (-not $e) { return -999 }; $q = New-Object R; [W]::GetWindowRect($e.MainWindowHandle, [ref]$q) | Out-Null; $q.T }
Until { (EdgeTop) -gt -900 } 20 | Out-Null
Start-Sleep 4
$edgeTop = EdgeTop
Set-Clipboard 'Copied from another Windows app'
Start-Sleep -Milliseconds 900
Shot 'windows-2-copied'
# These copies happen in two steps, and fail if the island grabs the clipboard in between.
$bad = 0
foreach ($i in 1..15) {
  try { [Windows.Forms.Clipboard]::SetText("Two-step copy $i") } catch { $bad++ }
  Start-Sleep -Milliseconds 150
}
Check 'never breaks copying in other apps' ($bad -eq 0) "$bad of 15 copies failed"
Set-Clipboard 'Copied from another Windows app'
Start-Sleep 1
[W]::SetCursorPos($mid - 4, $before + 20) | Out-Null; Start-Sleep -Milliseconds 100
[W]::SetCursorPos($mid, $before + 20) | Out-Null
$opened = Until { (Light $mid 200) -lt 0.2 }
$aside = Until { (TopOf 'FloatTest') -ge 236 -and (TopOf 'MaxTest') -ge 236 }
Start-Sleep -Milliseconds 700
Shot 'windows-3-open'
Check 'pointing at it opens it' ($opened -ge 0 -and $opened -lt 1.5) "after $opened s"
[W]::SetCursorPos($mid - 60, 60) | Out-Null; Start-Sleep -Milliseconds 300
[W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep 1
Shot 'windows-4-timer'
Check 'windows move aside when it opens' ($aside -ge 0 -and $aside -lt 2 -and (TopOf 'FloatTest') -ge 236 -and (TopOf 'MaxTest') -ge 236) "after $aside s, normal window at $(TopOf 'FloatTest'), was $floatTop; maximized at $(TopOf 'MaxTest'), was $maxTop"
Check 'a browser moves aside too' ((EdgeTop) -ge 236) "top at $(EdgeTop), was $edgeTop"
Check 'the desktop and its icons stay still' ([W]::Top() -eq $top) "work area starts at $([W]::Top())"
[W]::SetCursorPos(5, 700) | Out-Null
Start-Sleep 2
Check 'the browser returns' ((EdgeTop) -eq $edgeTop) "top at $(EdgeTop)"
Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force
Check 'windows return to their places' ($floatTop -eq (TopOf 'FloatTest') -and $maxTop -eq (TopOf 'MaxTest')) "normal window at $(TopOf 'FloatTest'), maximized at $(TopOf 'MaxTest')"
Stop-Process -Id $float.Id
Start-Sleep 1
Check 'moving away closes it' ((Light $mid 200) -gt 0.5) "brightness $(Light $mid 200)"

$full = Start-Process pwsh -PassThru -ArgumentList '-NoProfile', '-Command', ($form -f 'FullTest', '$f.FormBorderStyle = ''None''; $f.WindowState = ''Maximized''; $f.Add_Shown({ $f.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $f.Activate() })')
Start-Sleep 5
[W]::SetForegroundWindow([W]::FindWindow([NullString]::Value, 'FullTest')) | Out-Null
Start-Sleep 1
Check 'hides for full-screen apps' (-not [W]::IsWindowVisible($island)) 'full-screen window open'
Shot 'windows-5-fullscreen'
Stop-Process -Id $full.Id
Start-Sleep 2
Check 'comes back afterwards' ([W]::IsWindowVisible($island)) 'full-screen window closed'
Stop-Process -Id $max.Id

$all = Get-CimInstance Win32_Process
$procs = @(Get-Process $name).Id
do { # include the helper programs it started
  $count = $procs.Count
  $procs = @($procs) + @($all | Where-Object { $_.ParentProcessId -in $procs -and $_.ProcessId -notin $procs } | ForEach-Object ProcessId)
} while ($procs.Count -gt $count)
$net = @(Get-NetTCPConnection -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -in $procs })
Check 'no network connections' ($net.Count -eq 0) "$($net.Count) found"
$main = Get-Process -Id $app.Id
$t = [Diagnostics.Stopwatch]::StartNew()
[W]::PostMessage($island, 0x10, 0, 0) | Out-Null
while ((Get-Process $name -ErrorAction SilentlyContinue) -and $t.Elapsed.TotalSeconds -lt 3) { Start-Sleep -Milliseconds 20 }
$left = @(Get-Process $name -ErrorAction SilentlyContinue)
if ($left) {
  Write-Host "Main process gone: $($main.HasExited). Window still there: $([W]::IsWindow($island)). Still running:"
  Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -in $left.Id } | ForEach-Object { Write-Host "  $($_.ProcessId) $($_.CommandLine)" }
  foreach ($p in $left) { Write-Host "  $($p.Id) window '$($p.MainWindowTitle)', threads: $(($p.Threads | Group-Object WaitReason | ForEach-Object { "$($_.Name) $($_.Count)" }) -join ', '), CPU $($p.TotalProcessorTime.TotalSeconds)" }
  Shot 'windows-6-stuck'
  while ((Get-Process $name -ErrorAction SilentlyContinue) -and $t.Elapsed.TotalSeconds -lt 20) { Start-Sleep -Milliseconds 100 }
}
$quit = [math]::Round($t.Elapsed.TotalSeconds, 2)
Start-Sleep -Milliseconds 300
Check 'quits and gives the strip back' ($quit -lt 3 -and [W]::Top() -eq $before) "gone after $quit s, work area starts at $([W]::Top())"
if ($failed) { throw "Failed: $($failed -join ', ')" }

# Checks on a real Windows desktop what happens when things change around the installed
# app: an update, other screens and desktops, songs, the volume, pictures and logs.
param([string]$Old, [string]$Setup, [string]$Exe, [string]$Player, [string]$Out)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Out | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public struct R { public int L, T, Rt, B; }
[StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct Mode {
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Name; public short Spec, Driver, Size, Extra; public int Fields, X, Y, Turn, Fixed;
  public short Color, Duplex, YRes, TT, Collate; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Form;
  public short Log; public int Bits, Width, Height, Flags, Hz, a, b, c, d, e, f, g, h;
}
public static class W {
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, ref R r, uint c);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int how);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr z, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr a, IntPtr b);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool EnumDisplaySettings(string d, int i, ref Mode m);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int ChangeDisplaySettings(ref Mode m, uint f);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  public static bool Cloaked(IntPtr h) { int v; DwmGetWindowAttribute(h, 14, out v, 4); return v != 0; }
  public static int Top() { var r = new R(); SystemParametersInfo(0x30, 0, ref r, 0); return r.T; }
  public static int Resize(int w, int h) { var m = new Mode(); m.Size = (short)Marshal.SizeOf(m); EnumDisplaySettings(null, -1, ref m); m.Width = w; m.Height = h; m.Fields = 0x180000; return ChangeDisplaySettings(ref m, 0); }
  public static int[] Now() { var m = new Mode(); m.Size = (short)Marshal.SizeOf(m); EnumDisplaySettings(null, -1, ref m); return new[] { m.Width, m.Height }; }
  public static void Press(params byte[] keys) { foreach (var k in keys) keybd_event(k, 0, 0, UIntPtr.Zero); Array.Reverse(keys); foreach (var k in keys) keybd_event(k, 0, 2, UIntPtr.Zero); }
}
'@
$failed = @()
function Check($name, $ok, $detail) {
  Write-Host ("{0}  {1}  ({2})" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name, $detail)
  if (-not $ok) { $script:failed += $name }
}
function Picture {
  $size = [W]::Now()
  $i = New-Object Drawing.Bitmap $size[0], $size[1]
  $g = [Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0, 0, 0, 0, $i.Size); $g.Dispose()
  $i
}
function Shot($name) { $i = Picture; $i.Save((Join-Path $Out "$name.png")); $i.Dispose() }
function Light($x, $y) { $i = Picture; $v = $i.GetPixel($x, $y).GetBrightness(); $i.Dispose(); $v }
function Until([scriptblock]$ready, $limit = 10) {
  $t = [Diagnostics.Stopwatch]::StartNew()
  while (-not (& $ready)) { if ($t.Elapsed.TotalSeconds -gt $limit) { return -1 }; Start-Sleep -Milliseconds 40 }
  [math]::Round($t.Elapsed.TotalSeconds, 2)
}
function Click($x, $y) { [W]::SetCursorPos($x, $y) | Out-Null; Start-Sleep -Milliseconds 400; [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 800 }
function Middle { [int]([W]::Now()[0] / 2) }
function Away { [W]::SetCursorPos(5, [W]::Now()[1] - 200) | Out-Null; Start-Sleep 2 }
function Island { [W]::FindWindow([NullString]::Value, 'Dynamic Island') }
function Place { $r = New-Object R; [W]::GetWindowRect((Island), [ref]$r) | Out-Null; $r }
# On screen, in front, in the middle, and with its strip.
function Fine {
  $h = Island; $r = Place
  $h -ne 0 -and [W]::IsWindowVisible($h) -and -not [W]::Cloaked($h) -and ([W]::GetWindowLong($h, -20) -band 8) -and
    [math]::Abs(($r.L + $r.Rt) / 2 - (Middle)) -le 2 -and $r.T -eq 0 -and [W]::Top() -ge 40
}
function About { $r = Place; "window $($r.L),$($r.T) to $($r.Rt),$($r.B), visible $([W]::IsWindowVisible((Island))), cloaked $([W]::Cloaked((Island))), work area from $([W]::Top()), screen $([W]::Now() -join 'x')" }
function Hurt($name, [scriptblock]$what, $limit = 10) { & $what | Out-Null; $t = Until { Fine } $limit; Start-Sleep 1; Check $name ($t -ge 0 -and (Fine)) "after $t s: $(About)" }


$exe = Join-Path $env:LOCALAPPDATA $Exe
Add-Type 'using System; using System.Runtime.InteropServices; public static class Q { [DllImport("user32.dll", EntryPoint="SystemParametersInfoW", SetLastError=true)] public static extern bool Get(uint a, uint b, out uint v, uint c); [DllImport("user32.dll", EntryPoint="SystemParametersInfoW")] public static extern bool Set(uint a, uint b, IntPtr v, uint c); [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i); [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(long p); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n); }'
function Jpg($name) {
  $i = Picture; $m = Middle; $c = $i.Clone((New-Object Drawing.Rectangle ($m - 260), 0, 520, 320), $i.PixelFormat)
  $s = New-Object IO.MemoryStream; $c.Save($s, [Drawing.Imaging.ImageFormat]::Jpeg); Write-Host "JPG $name $([Convert]::ToBase64String($s.ToArray()))"; $i.Dispose()
}
$v = [uint32]0
foreach ($k in 0x68, 0x201C, 0x1042) { $ok = [Q]::Get($k, 0, [ref]$v, 0); Write-Host ("setting {0:x}: {1} {2}" -f $k, $ok, $v) }
Write-Host "wheel present: $([Q]::GetSystemMetrics(75))"
$down = [uint32]([uint32]::MaxValue - 119)
# A plain window, to learn whether the wheel works at all on this computer.
$f = New-Object Windows.Forms.Form; $f.TopMost = $true; $f.StartPosition = 'Manual'; $f.Location = '100,400'; $f.Size = '300,200'
$script:got = 0; $f.add_MouseWheel({ $script:got = $_.Delta }); $f.Show(); $f.Activate()
function Pump($ms) { $t = [Diagnostics.Stopwatch]::StartNew(); while ($t.ElapsedMilliseconds -lt $ms) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 10 } }
[W]::SetCursorPos(250, 500) | Out-Null; Pump 500; Click 250 500; Pump 300
[W]::mouse_event(0x800, 0, 0, $down, [UIntPtr]::Zero); Pump 800
Write-Host "plain window got $($script:got), foreground $([W]::GetForegroundWindow() -eq $f.Handle)"
$f.Close(); Pump 200
Start-Process $Setup -ArgumentList '/S' -Wait
Away; Start-Process $exe; Until { Fine } 40; Start-Sleep 6
$mid = Middle
function Open { [W]::SetCursorPos($mid, 20) | Out-Null; Start-Sleep 2; Click ($mid - 57) 36; [W]::SetCursorPos($mid, 160) | Out-Null; Start-Sleep -Milliseconds 400 }
function Rows { $i2 = Picture; $o = foreach ($y in 60..240) { $i2.GetPixel($mid + 215, $y).ToArgb() }; $i2.Dispose(); $o -join ' ' }
function Turn($how, [scriptblock]$do) { $a = Rows; & $do | Out-Null; Start-Sleep 1; Write-Host "TURN $how scrolled: $((Rows) -ne $a), keyboard $([W]::GetForegroundWindow() -eq (Island))" }
function Under { $s = New-Object Text.StringBuilder 100; [Q]::GetClassName([Q]::WindowFromPoint(([long]160 -shl 32) -bor $mid), $s, 100) | Out-Null; "$s" }
Open; Write-Host "under the mouse: $(Under)"; Jpg 'settings'
Turn 'hover' { [W]::mouse_event(0x800, 0, 0, $down, [UIntPtr]::Zero) }
Turn 'hover, many steps' { 1..5 | % { [W]::mouse_event(0x800, 0, 0, $down, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 } }
Write-Host "route set: $([Q]::Set(0x201D, 0, [IntPtr]2, 3))"
Turn 'hover, routed to the mouse' { [W]::mouse_event(0x800, 0, 0, $down, [UIntPtr]::Zero) }
Turn 'posted' { [W]::PostMessage([Q]::WindowFromPoint(([long]160 -shl 32) -bor $mid), 0x20A, [IntPtr](-120 * 65536), [IntPtr]((160 -shl 16) -bor $mid)) }
Jpg 'after'
Away; [W]::Press(0x11, 0x10, 0x20); Start-Sleep 2; Click ($mid - 57) 36; [W]::SetCursorPos($mid, 160) | Out-Null; Start-Sleep -Milliseconds 400
Turn 'with the shortcut' { [W]::mouse_event(0x800, 0, 0, $down, [UIntPtr]::Zero) }
Turn 'key End' { [W]::Press(0x09); [W]::Press(0x23) }
Away
$i = New-Object Drawing.Bitmap 320, 200; $g = [Drawing.Graphics]::FromImage($i); $g.Clear([Drawing.Color]::Orange); $g.FillEllipse([Drawing.Brushes]::Navy, 60, 20, 160, 160); $i.Save("$env:TEMP\cover.png")
foreach ($n in 1..2) {
  $song = Start-Process $Player -PassThru -ArgumentList "`"Orbit $n`"", '"Paper Comets"', "$env:TEMP\cover.png"
  foreach ($k in 1..5) { Start-Sleep -Milliseconds 600; if ($k -in 2, 5) { Jpg "song$n-$k" } }
  Stop-Process -Id $song.Id; Start-Sleep 6
}
Start-Process $exe -ArgumentList '--quit' -Wait

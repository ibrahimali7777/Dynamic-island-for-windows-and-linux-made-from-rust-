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
$name = [IO.Path]::GetFileNameWithoutExtension($exe)
# A light background, so that the plain black island of a low-end PC is easy to find.
$wall = Join-Path $env:TEMP 'white.bmp'
$i = New-Object Drawing.Bitmap 64, 64; $g = [Drawing.Graphics]::FromImage($i); $g.Clear([Drawing.Color]::White); $i.Save($wall, [Drawing.Imaging.ImageFormat]::Bmp)
Add-Type 'using System.Runtime.InteropServices; public static class P { [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SystemParametersInfoW")] public static extern bool Set(uint a, uint b, string f, uint c); }'
[P]::Set(20, 0, $wall, 3) | Out-Null
$logs = Join-Path $env:USERPROFILE '.claude\projects\shop'
New-Item -ItemType Directory -Force $logs | Out-Null

# ---------- Updating the version from before ----------
Start-Process $Old -ArgumentList '/S' -Wait
Away
Start-Process $exe
Check 'the old version starts' ((Until { [W]::Top() -ge 40 } 40) -ge 0) (About)
Start-Sleep 4
[W]::SetCursorPos((Middle), 20) | Out-Null; Start-Sleep 2
Click ((Middle) - 57) 36
Click ((Middle) + 100) 71 # "Low-end"
Away; Start-Sleep 2
$was = (Get-Item $exe).Length
Start-Process $Setup -ArgumentList '/S' -Wait # while the old one runs
Start-Sleep 2
$running = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "$name.exe" -and $_.CommandLine -notlike '*--type=*' }).Count
Start-Process $exe
$t = Until { Fine } 40
Start-Sleep 4
$version = (Get-Item $exe).VersionInfo.ProductVersion
Check 'updates over the old version' ($version -like '1.1.0*' -and $t -ge 0) "version $version, $was to $((Get-Item $exe).Length) bytes, $running still running after the update, ready after $t s"
[W]::SetCursorPos((Middle), 20) | Out-Null; Start-Sleep 2
$dark = Light ((Middle) - 150) 246
Shot 'changes-1-updated'
Check 'the settings are kept' ($dark -lt 0.08) "brightness of the panel: $dark"
Away

# ---------- Screens and desktops ----------
$first = [W]::Now()
Hurt 'another screen size' { Write-Host "  result $([W]::Resize(1280, 720))"; Start-Sleep -Milliseconds 300 }
Shot 'changes-2-other-screen'
Hurt 'back to the first size' { [W]::Resize($first[0], $first[1]) }
Hurt 'pushed away from its place' { [W]::SetWindowPos((Island), 0, 40, 300, 0, 0, 0x15) }
Hurt 'hidden by something else' { [W]::ShowWindow((Island), 0) }
Hurt 'no longer in front' { [W]::SetWindowPos((Island), [IntPtr](-2), 0, 0, 0, 0, 0x13) }
Hurt 'told of a full-screen app that is not there' { [W]::PostMessage((Island), 0x8051, 2, 1); Start-Sleep -Milliseconds 400 }
Hurt 'a new desktop' { [W]::Press(0x5B, 0x11, 0x44); Start-Sleep 2 }
Shot 'changes-3-new-desktop'
Hurt 'back to the first desktop' { [W]::Press(0x5B, 0x11, 0x73); Start-Sleep 2 }
Hurt 'Explorer starts again' { Stop-Process -Name explorer -Force; Start-Sleep 3; if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer } } 30
Start-Sleep 3
Get-Process explorer -ErrorAction SilentlyContinue | Out-Null

# ---------- The size of the notch ----------
$mid = Middle
[W]::SetCursorPos($mid, 20) | Out-Null; Start-Sleep 2
Click ($mid - 57) 36
[W]::SetCursorPos($mid, 160) | Out-Null; Start-Sleep -Milliseconds 300 # between two rows
function Rows { $i2 = Picture; $o = foreach ($y in 60..240) { [int]($i2.GetPixel($mid + 215, $y).GetBrightness() * 100) }; $i2.Dispose(); $o -join ' ' }
$still = Rows
[W]::mouse_event(0x800, 0, 0, [uint32]([uint32]::MaxValue - 119), [UIntPtr]::Zero); Start-Sleep 1 # one step of the wheel
$turned = Rows
Check 'the wheel scrolls the settings' ($still -ne $turned) 'pointing between two rows'
Click ($mid + 160) 147
Shot 'changes-4-settings'
Away
[W]::PostMessage((Island), 0x112, 0xF060, 0) | Out-Null; Start-Sleep 2 # closing it leaves the notch
Shot 'changes-4-notch'
$in = Light ($mid + 80) 26; $out1 = Light ($mid + 100) 10; $out2 = Light $mid 40
Check "the notch can be as big as Apple's" ($in -lt 0.1 -and $out1 -gt $in + 0.1 -and $out2 -gt $in + 0.1) "brightness $in inside, $out1 beside and $out2 below"
[W]::SetCursorPos($mid + 80, 26) | Out-Null
$t = Until { (Light ($mid - 150) 240) -lt 0.12 } 4
Check 'and all of it opens the island' ($t -ge 0) "after $t s"
Away
Start-Process $exe
Until { Fine } | Out-Null; Start-Sleep 1

# ---------- Pictures ----------
$mid = Middle
$i = New-Object Drawing.Bitmap 320, 200; $g = [Drawing.Graphics]::FromImage($i); $g.Clear([Drawing.Color]::Orange); $g.FillEllipse([Drawing.Brushes]::Navy, 60, 20, 160, 160)
[Windows.Forms.Clipboard]::SetImage($i); 
$t = Until { (Light ($mid + 100) 72) -lt 0.12 } 4
Start-Sleep -Milliseconds 700; Shot 'changes-4-picture'
$i2 = Picture; $found = $false; foreach ($x in ($mid - 140)..($mid - 70)) { $p = $i2.GetPixel($x, 44); if ($p.R -gt 180 -and $p.B -lt 90) { $found = $true } }; $i2.Dispose()
Check 'a screenshot shows in the island' ($t -ge 0 -and $found) "after $t s, picture seen: $found"
Start-Sleep 1
Set-Clipboard 'Text after the picture'; Start-Sleep 3
[W]::SetCursorPos($mid, 20) | Out-Null; Start-Sleep 2
Click ($mid - 173) 36 # clipboard
Shot 'changes-5-list'
Click ($mid - 100) 135 # the second thing in the list
Start-Sleep 1
$back = [Windows.Forms.Clipboard]::GetImage()
Check 'a copied picture can be copied again' ($back -and $back.Width -eq 320 -and $back.Height -eq 200 -and $back.GetPixel(5, 5).ToArgb() -eq [Drawing.Color]::Orange.ToArgb() -and $back.GetPixel(140, 100).ToArgb() -eq [Drawing.Color]::Navy.ToArgb()) $(if ($back) { "$($back.Width)x$($back.Height), $($back.GetPixel(5, 5)), $($back.GetPixel(140, 100))" } else { "none, only: $([Windows.Forms.Clipboard]::GetDataObject().GetFormats() -join ', ')" })
Away

# ---------- News ----------
function Dark($x, $y) { (Light $x $y) -lt 0.12 }
$line = { param($kind, $ago, $reason) (@{ type = $kind; timestamp = [DateTime]::UtcNow.AddSeconds(-$ago).ToString('o'); cwd = 'C:\work\shop'; message = @{ content = 'x'; stop_reason = $reason } } | ConvertTo-Json -Compress) + "`n" }
[IO.File]::AppendAllText("$logs\one.jsonl", (& $line 'user' 20 '')); Start-Sleep 2
Check 'the space for news is empty' (-not (Dark ($mid - 100) 72)) (About)
[IO.File]::AppendAllText("$logs\one.jsonl", (& $line 'assistant' 0 'end_turn'))
$t = Until { Dark ($mid + 100) 72 } 6
Start-Sleep -Milliseconds 500; Shot 'changes-6-claude'
Check 'says when Claude Code is done' ($t -ge 0) "after $t s"
Start-Sleep 7
$sound = @(Get-CimInstance Win32_SoundDevice).Count
[W]::Press(0xAE); [W]::Press(0xAE)
$t = Until { Dark ($mid - 92) 29 } 3
Shot 'changes-7-volume'
Check 'shows the volume' ($t -ge 0) "after $t s, $sound sound devices"
Start-Sleep 4
$i.Save("$env:TEMP\cover.png")
$song = Start-Process $Player -PassThru -ArgumentList '"Slow Orbit"', '"Paper Comets"', "$env:TEMP\cover.png"
$t = Until { Dark ($mid + 100) 72 } 8
Start-Sleep -Milliseconds 700; Shot 'changes-8-song'
$i2 = Picture; $cover = $i2.GetPixel($mid - 134, 36); $i2.Dispose()
Check 'shows a new song' ($t -ge 0) "after $t s"
$near = { param($p) $p.R -gt 180 -and $p.B -lt 90 }
$found = $false; $i2 = Picture; foreach ($x in ($mid - 140)..($mid - 95)) { foreach ($y in 20..76) { if (& $near $i2.GetPixel($x, $y)) { $found = $true } } }; $i2.Dispose()
Check 'with its cover' $found "colour at its left: $cover"
Start-Sleep 5; Shot 'changes-9-playing'
Check 'and keeps it while it plays' (Dark ($mid + 60) 29) "brightness $(Light ($mid + 60) 29)"
Stop-Process -Id $song.Id
$t = Until { -not (Dark ($mid + 70) 29) } 6
Check 'and lets it go afterwards' ($t -ge 0) "after $t s"
Check 'all is well at the end' (Fine) (About)
Start-Process $exe -ArgumentList '--quit' -Wait
if ($failed) { throw "Failed: $($failed -join ', ')" }

# Drags the installed island with real mouse input and checks that it follows.
param([string]$Setup, [string]$Exe, [int]$Times = 12)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices;
public struct DR { public int L, T, Rt, B; }
public static class D {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out DR r);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("gdi32.dll")] static extern uint GetPixel(IntPtr dc, int x, int y);
  static IntPtr dc = GetDC(IntPtr.Zero);
  public static uint Colour(int x, int y) { return GetPixel(dc, x, y); }
  public static int Middle(IntPtr h) { DR r; GetWindowRect(h, out r); return (r.L + r.Rt) / 2; }
}
'@
Start-Process (Resolve-Path $Setup) -ArgumentList '/S' -Wait
[D]::SetCursorPos(5, 700) | Out-Null
$t = [Diagnostics.Stopwatch]::StartNew()
$p = Start-Process (Join-Path $env:LOCALAPPDATA $Exe) -PassThru
Start-Sleep 3
$h = [D]::FindWindow([NullString]::Value, 'Dynamic Island')
# The very first start after installing takes long. It has started once pointing opens the panel.
$mid = [int]([Windows.Forms.Screen]::PrimaryScreen.Bounds.Width / 2)
$empty = [D]::Colour($mid, 218)
[D]::SetCursorPos($mid, 22) | Out-Null
while ([D]::Colour($mid, 218) -eq $empty) {
  if ($t.Elapsed.TotalSeconds -gt 60) { throw 'It did not open within a minute' }
  Start-Sleep -Milliseconds 50
}
Write-Host "INFO  first start: ready after $([math]::Round($t.Elapsed.TotalSeconds, 1)) s"
[D]::SetCursorPos(5, 700) | Out-Null
# Longer than it waits before it gives its memory back, so the first drag has to wake it.
Start-Sleep 20
$bad = 0
foreach ($i in 1..$Times) {
  $from = [D]::Middle($h)
  $by = if ($i % 2) { 120 } else { -120 }
  # Odd pairs press at once, the others wait until the panel is fully open.
  $wait = if ($i % 4 -in 1, 2) { 20 } else { 900 }
  # Glide up to the pill like a hand does, in about a tenth of a second.
  foreach ($s in 10..0) { [D]::SetCursorPos($from + 12 * $s, 22 + 30 * $s) | Out-Null; Start-Sleep -Milliseconds 8 }
  Start-Sleep -Milliseconds $wait
  [D]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 60
  foreach ($s in 1..12) { [D]::mouse_event(1, $by / 12, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 25 }
  Start-Sleep -Milliseconds 100
  $cursor = [Windows.Forms.Cursor]::Position.X - $from
  [D]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 300
  $moved = [D]::Middle($h) - $from
  $ok = [math]::Abs($moved - $cursor) -le 4 -and $cursor -ne 0
  if (-not $ok) { $bad++ }
  Write-Host "$(if ($ok) { 'PASS' } else { 'FAIL' })  drag $i after $wait ms: mouse moved $cursor, island moved $moved"
  [D]::SetCursorPos(5, 700) | Out-Null
  # Now and then wait until the app has given its memory back, and drag right after that.
  Start-Sleep -Milliseconds $(if ($i % 4) { 1500 } else { 7500 })
}
Start-Process (Join-Path $env:LOCALAPPDATA $Exe) -ArgumentList '--quit' -Wait
$p.WaitForExit(5000) | Out-Null
if ($bad) { throw "$bad of $Times drags failed" }

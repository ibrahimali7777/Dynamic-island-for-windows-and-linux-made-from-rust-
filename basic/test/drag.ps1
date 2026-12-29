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
  public static int Middle(IntPtr h) { DR r; GetWindowRect(h, out r); return (r.L + r.Rt) / 2; }
}
'@
Start-Process (Resolve-Path $Setup) -ArgumentList '/S' -Wait
[D]::SetCursorPos(5, 700) | Out-Null
$p = Start-Process (Join-Path $env:LOCALAPPDATA $Exe) -PassThru
Start-Sleep 12
$h = [D]::FindWindow([NullString]::Value, 'Dynamic Island')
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

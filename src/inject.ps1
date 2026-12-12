# Windows only. Two uses:
#  - default: reads UTF-8 text from stdin and submits it to the Claude Code input in
#    VS Code (activate window, "Claude Code: Focus Input" keybinding, paste, Enter).
#    The user's clipboard text is restored afterwards.
#  - -Presses N: focuses the input and sends -PressKeys N times (e.g. Shift+Tab to
#    cycle the permission mode); stdin is ignored.
param(
  [string]$WindowTitle = 'Visual Studio Code',
  [string]$FocusKeys = '^%+{F9}',
  [int]$Presses = 0,
  [string]$PressKeys = '+{TAB}'
)
$ErrorActionPreference = 'Stop'
$text = ''
if ($Presses -le 0) {
  [Console]::InputEncoding = [System.Text.Encoding]::UTF8
  $text = [Console]::In.ReadToEnd()
  if ([string]::IsNullOrWhiteSpace($text)) { exit 0 }
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class VbWin {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

  // EnumWindows walks top-down in z-order, so the first match is the most recently used window.
  public static IntPtr Find(string part) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, sb.Capacity);
      if (sb.ToString().Contains(part)) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static void Activate(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9); // SW_RESTORE
    // Windows only lets the foreground process change focus; a synthetic Alt
    // keypress lifts that lock so SetForegroundWindow succeeds.
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    SetForegroundWindow(h);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
  }
}
'@

$hwnd = [VbWin]::Find($WindowTitle)
if ($hwnd -eq [IntPtr]::Zero) { throw "No open window whose title contains '$WindowTitle'." }

[VbWin]::Activate($hwnd)
Start-Sleep -Milliseconds 250
[System.Windows.Forms.SendKeys]::SendWait($FocusKeys)
Start-Sleep -Milliseconds 300

if ($Presses -gt 0) {
  for ($i = 0; $i -lt $Presses; $i++) {
    [System.Windows.Forms.SendKeys]::SendWait($PressKeys)
    Start-Sleep -Milliseconds 150
  }
  exit 0
}

$previous = $null
try { $previous = Get-Clipboard -Raw } catch { }
Set-Clipboard -Value $text
[System.Windows.Forms.SendKeys]::SendWait('^v')
Start-Sleep -Milliseconds 200
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
Start-Sleep -Milliseconds 300

if ($null -ne $previous) { Set-Clipboard -Value $previous }

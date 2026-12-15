$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class AssistantNative {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[AssistantNative]::SetProcessDPIAware() | Out-Null

$script:walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$script:processNames = @{}
$script:elements = @{}

function Clip-Text($text, [int]$max) {
  if ($null -eq $text) { return '' }
  $string = [string]$text
  if ($string.Length -le $max) { return $string }
  return $string.Substring(0, $max) + '...'
}

function Get-ProcessName([int]$processId) {
  if ($script:processNames.ContainsKey($processId)) {
    return $script:processNames[$processId]
  }
  $name = ''
  try { $name = (Get-Process -Id $processId -ErrorAction Stop).ProcessName } catch { $name = '' }
  $script:processNames[$processId] = $name
  return $name
}

function Get-WindowInfo($element) {
  $current = $element.Current
  return [pscustomobject]@{
    handle = [int64]$current.NativeWindowHandle
    title = Clip-Text $current.Name 220
    processId = [int]$current.ProcessId
    processName = Get-ProcessName ([int]$current.ProcessId)
    controlType = ($current.ControlType.ProgrammaticName -replace '^ControlType\.', '')
  }
}

function Get-TopWindows {
  $foreground = [int64][AssistantNative]::GetForegroundWindow()
  $items = @()
  $children = [System.Windows.Automation.AutomationElement]::RootElement.FindAll(
    [System.Windows.Automation.TreeScope]::Children,
    [System.Windows.Automation.Condition]::TrueCondition
  )
  foreach ($element in $children) {
    try {
      $current = $element.Current
      if (-not $current.Name) { continue }
      if ($current.IsOffscreen) { continue }
      if ($current.ProcessId -le 0) { continue }
      $info = Get-WindowInfo $element
      $items += [pscustomobject]@{
        element = $element
        info = $info
        foreground = ($info.handle -eq $foreground)
      }
    } catch {
      # Some windows disappear while enumerating.
    }
  }
  return @($items | Sort-Object -Property @{ Expression = { if ($_.foreground) { 0 } else { 1 } } }, @{ Expression = { $_.info.title } })
}

function Find-Window([string]$needle) {
  $foregroundHandle = [int64][AssistantNative]::GetForegroundWindow()
  $trimmed = ''
  if ($null -ne $needle) { $trimmed = $needle.Trim() }
  if (-not $trimmed) {
    try {
      $element = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$foregroundHandle)
      return [pscustomobject]@{ element = $element; info = (Get-WindowInfo $element) }
    } catch {
      $top = @(Get-TopWindows)
      if ($top.Count -gt 0) { return $top[0] }
      return $null
    }
  }

  if ($trimmed -match '^(0x)?[0-9a-fA-F]+$') {
    try {
      $handle = [int64]$trimmed
      if ($trimmed.StartsWith('0x') -or $trimmed.StartsWith('0X')) {
        $handle = [Convert]::ToInt64($trimmed.Substring(2), 16)
      }
      $element = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$handle)
      if ($null -ne $element) {
        return [pscustomobject]@{ element = $element; info = (Get-WindowInfo $element) }
      }
    } catch {
      # Fall through to a text match.
    }
  }

  $lower = $trimmed.ToLowerInvariant()
  $matches = @()
  foreach ($item in @(Get-TopWindows)) {
    $title = ([string]$item.info.title).ToLowerInvariant()
    $process = ([string]$item.info.processName).ToLowerInvariant()
    if ($title.Contains($lower) -or $process.Contains($lower)) {
      $matches += $item
    }
  }
  if ($matches.Count -gt 0) { return $matches[0] }
  return $null
}

function Show-WindowHandle([int64]$handle) {
  if ($handle -le 0) { return }
  try { [AssistantNative]::SetForegroundWindow([IntPtr]$handle) | Out-Null } catch { }
  Start-Sleep -Milliseconds 80
}

function Get-PatternSafe($element, $pattern) {
  try { return $element.GetCurrentPattern($pattern) } catch { return $null }
}

function Get-StoredElement([string]$id) {
  if (-not $id) { throw 'No element id was provided. Take a new snapshot first.' }
  if (-not $script:elements.ContainsKey($id)) {
    throw 'Element id not found or snapshot expired. Take a new snapshot.'
  }
  return $script:elements[$id]
}

function Get-ElementText($element) {
  $name = ''
  $value = ''
  $text = ''
  try { $name = [string]$element.Current.Name } catch { }
  $valuePattern = Get-PatternSafe $element ([System.Windows.Automation.ValuePattern]::Pattern)
  if ($null -ne $valuePattern) {
    try { $value = [string]$valuePattern.Current.Value } catch { }
  }
  $textPattern = Get-PatternSafe $element ([System.Windows.Automation.TextPattern]::Pattern)
  if ($null -ne $textPattern) {
    try { $text = [string]$textPattern.DocumentRange.GetText(-1) } catch { }
  }
  if (-not $text) {
    $legacy = Get-PatternSafe $element ([System.Windows.Automation.LegacyIAccessiblePattern]::Pattern)
    if ($null -ne $legacy) {
      try {
        $value = [string]$legacy.Current.Value
        if (-not $text) { $text = [string]$legacy.Current.Description }
      } catch { }
    }
  }
  return [pscustomobject]@{
    name = Clip-Text $name 300
    value = Clip-Text $value 4000
    text = Clip-Text $text 4000
  }
}

function Click-Point($element, [int64]$windowHandle, [bool]$double) {
  Show-WindowHandle $windowHandle
  try { $element.SetFocus() } catch { }
  $rect = $element.Current.BoundingRectangle
  if ($rect.IsEmpty -or $rect.Width -le 0 -or $rect.Height -le 0) {
    throw 'The element has no clickable bounds.'
  }
  $x = [int][Math]::Round($rect.X + ($rect.Width / 2))
  $y = [int][Math]::Round($rect.Y + ($rect.Height / 2))
  [AssistantNative]::SetCursorPos($x, $y) | Out-Null
  Start-Sleep -Milliseconds 60
  [AssistantNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  [AssistantNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  if ($double) {
    Start-Sleep -Milliseconds 80
    [AssistantNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
    [AssistantNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  }
}

function Invoke-Element($element, [int64]$windowHandle) {
  $pattern = Get-PatternSafe $element ([System.Windows.Automation.InvokePattern]::Pattern)
  if ($null -ne $pattern) { $pattern.Invoke(); return 'invoke' }
  $pattern = Get-PatternSafe $element ([System.Windows.Automation.SelectionItemPattern]::Pattern)
  if ($null -ne $pattern) { $pattern.Select(); return 'select' }
  $pattern = Get-PatternSafe $element ([System.Windows.Automation.TogglePattern]::Pattern)
  if ($null -ne $pattern) { $pattern.Toggle(); return 'toggle' }
  $pattern = Get-PatternSafe $element ([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
  if ($null -ne $pattern) { $pattern.Expand(); return 'expand' }
  $pattern = Get-PatternSafe $element ([System.Windows.Automation.LegacyIAccessiblePattern]::Pattern)
  if ($null -ne $pattern) {
    try { $pattern.DoDefaultAction(); return 'default' } catch { }
  }
  Click-Point $element $windowHandle $false
  return 'mouse'
}

function Paste-Text([string]$text) {
  $oldText = ''
  $hadText = $false
  try {
    $hadText = [System.Windows.Forms.Clipboard]::ContainsText()
    if ($hadText) { $oldText = [System.Windows.Forms.Clipboard]::GetText() }
    [System.Windows.Forms.Clipboard]::SetText($text)
  } catch {
    throw 'Could not access the clipboard to type text.'
  }
  Start-Sleep -Milliseconds 80
  Send-Shortcut 'ctrl+v'
  Start-Sleep -Milliseconds 350
  try {
    if ($hadText) { [System.Windows.Forms.Clipboard]::SetText($oldText) }
  } catch { }
}

function Get-VirtualKey([string]$token) {
  $key = $token.Trim().ToLowerInvariant()
  $named = @{
    'enter' = 0x0D; 'return' = 0x0D; 'tab' = 0x09; 'esc' = 0x1B; 'escape' = 0x1B
    'space' = 0x20; 'backspace' = 0x08; 'delete' = 0x2E; 'del' = 0x2E; 'insert' = 0x2D
    'home' = 0x24; 'end' = 0x23; 'pageup' = 0x21; 'pagedown' = 0x22
    'up' = 0x26; 'down' = 0x28; 'left' = 0x25; 'right' = 0x27
    'plus' = 0xBB; 'minus' = 0xBD; 'comma' = 0xBC; 'period' = 0xBE
    'slash' = 0xBF; 'backslash' = 0xDC; 'semicolon' = 0xBA; 'quote' = 0xDE
    'grave' = 0xC0; 'bracketleft' = 0xDB; 'bracketright' = 0xDD
  }
  if ($named.ContainsKey($key)) { return [byte]$named[$key] }
  if ($key -match '^f([1-9]|1[0-9]|2[0-4])$') {
    return [byte](0x70 + [int]$Matches[1] - 1)
  }
  if ($key.Length -eq 1) { return [byte][int][char]$key.ToUpperInvariant() }
  throw "Unsupported key: $token"
}

function Send-Shortcut([string]$combo) {
  if (-not $combo) { throw 'No key combination was provided.' }
  $modifiers = @()
  $main = ''
  foreach ($part in ($combo -split '\+')) {
    $token = $part.Trim()
    if (-not $token) { continue }
    switch ($token.ToLowerInvariant()) {
      'ctrl' { $modifiers += 0x11 }
      'control' { $modifiers += 0x11 }
      'alt' { $modifiers += 0x12 }
      'shift' { $modifiers += 0x10 }
      'win' { $modifiers += 0x5B }
      'windows' { $modifiers += 0x5B }
      default { $main = $token }
    }
  }
  if (-not $main) { throw 'No main key in the shortcut.' }
  $vk = Get-VirtualKey $main
  $extended = @(0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E) -contains ([int]$vk)
  $downFlag = 0
  $upFlag = 0x0002
  if ($extended) { $downFlag = 0x0001; $upFlag = 0x0003 }
  foreach ($modifier in $modifiers) {
    [AssistantNative]::keybd_event([byte]$modifier, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 15
  }
  [AssistantNative]::keybd_event($vk, 0, $downFlag, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 35
  [AssistantNative]::keybd_event($vk, 0, $upFlag, [UIntPtr]::Zero)
  for ($index = $modifiers.Count - 1; $index -ge 0; $index--) {
    [AssistantNative]::keybd_event([byte]$modifiers[$index], 0, 0x0002, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 15
  }
}

function Set-ElementValue($element, [int64]$windowHandle, [string]$text) {
  $valuePattern = Get-PatternSafe $element ([System.Windows.Automation.ValuePattern]::Pattern)
  if ($null -ne $valuePattern) {
    try {
      if (-not $valuePattern.Current.IsReadOnly) {
        $valuePattern.SetValue($text)
        return 'value'
      }
    } catch { }
  }
  Show-WindowHandle $windowHandle
  try { $element.SetFocus() } catch { }
  Send-Shortcut 'ctrl+a'
  Paste-Text $text
  return 'clipboard'
}

function Invoke-Snapshot($payload) {
  $windowQuery = ''
  if ($null -ne $payload.window) { $windowQuery = [string]$payload.window }
  $snapshotId = ''
  if ($null -ne $payload.snapshotId) { $snapshotId = [string]$payload.snapshotId }
  if (-not $snapshotId) { $snapshotId = 's1' }
  $depth = 6
  if ($null -ne $payload.depth) {
    $depth = [Math]::Max(1, [Math]::Min(15, [int]$payload.depth))
  }
  $limit = 160
  if ($null -ne $payload.maxElements) {
    $limit = [Math]::Max(20, [Math]::Min(500, [int]$payload.maxElements))
  }

  if ($script:elements.Count -gt 12000) { $script:elements.Clear() }

  $found = Find-Window $windowQuery
  if ($null -eq $found) {
    if ($windowQuery) { throw "Window not found: $windowQuery" }
    throw 'Could not find the active window.'
  }
  $windowElement = $found.element
  $windowInfo = $found.info
  if ($windowQuery) { Show-WindowHandle ([int64]$windowInfo.handle) }

  $nodes = New-Object System.Collections.ArrayList
  $script:truncated = $false

  function Add-Node($element, [int]$level) {
    if ($nodes.Count -ge $limit) { $script:truncated = $true; return }
    try {
      $current = $element.Current
      if ($level -gt 0 -and $current.IsOffscreen) { return }
      if ($current.ProcessId -le 0) { return }

      $value = ''
      if (-not $current.IsPassword) {
        $valuePattern = Get-PatternSafe $element ([System.Windows.Automation.ValuePattern]::Pattern)
        if ($null -ne $valuePattern) {
          try { $value = [string]$valuePattern.Current.Value } catch { }
        }
      }
      $patterns = @()
      $available = @(
        @('Invoke', [System.Windows.Automation.InvokePattern]::Pattern),
        @('Value', [System.Windows.Automation.ValuePattern]::Pattern),
        @('Toggle', [System.Windows.Automation.TogglePattern]::Pattern),
        @('SelectionItem', [System.Windows.Automation.SelectionItemPattern]::Pattern),
        @('ExpandCollapse', [System.Windows.Automation.ExpandCollapsePattern]::Pattern),
        @('Scroll', [System.Windows.Automation.ScrollPattern]::Pattern),
        @('Text', [System.Windows.Automation.TextPattern]::Pattern),
        @('Window', [System.Windows.Automation.WindowPattern]::Pattern),
        @('Selection', [System.Windows.Automation.SelectionPattern]::Pattern)
      )
      foreach ($pair in $available) {
        try {
          $null = $element.GetCurrentPattern($pair[1])
          $patterns += $pair[0]
        } catch { }
      }

      $script:nodeCounter++
      $nodeId = 'e' + $script:nodeCounter
      $script:elements[$snapshotId + ':' + $nodeId] = $element
      $nodes.Add([pscustomobject]@{
        id = $nodeId
        depth = $level
        name = Clip-Text $current.Name 180
        type = ($current.ControlType.ProgrammaticName -replace '^ControlType\.', '')
        automationId = Clip-Text $current.AutomationId 120
        className = Clip-Text $current.ClassName 120
        value = Clip-Text $value 220
        enabled = [bool]$current.IsEnabled
        focusable = [bool]$current.IsKeyboardFocusable
        patterns = @($patterns)
      }) | Out-Null

      if ($level -ge $depth) { return }
      $child = $script:walker.GetFirstChild($element)
      while ($null -ne $child) {
        Add-Node $child ($level + 1)
        if ($nodes.Count -ge $limit) { $script:truncated = $true; break }
        $child = $script:walker.GetNextSibling($child)
      }
    } catch {
      # Skip elements that disappear while walking.
    }
  }

  $script:nodeCounter = 0
  Add-Node $windowElement 0

  $windowList = @()
  foreach ($item in @(Get-TopWindows)) {
    $windowList += $item.info
    if ($windowList.Count -ge 15) { break }
  }

  return [pscustomobject]@{
    ok = $true
    snapshotId = $snapshotId
    activeWindow = $windowInfo
    windows = @($windowList)
    nodes = @($nodes.ToArray())
    truncated = [bool]$script:truncated
  }
}

function Invoke-Action($payload) {
  $action = ''
  if ($null -ne $payload.action) { $action = ([string]$payload.action).Trim().ToLowerInvariant() }
  if (-not $action) { throw 'No action was provided.' }

  if ($action -eq 'launch') {
    $target = ''
    if ($null -ne $payload.value) { $target = [string]$payload.value }
    if (-not $target) { throw 'No application or URL was provided.' }
    if ($payload.args) {
      Start-Process -FilePath $target -ArgumentList ([string]$payload.args) | Out-Null
    } else {
      Start-Process -FilePath $target | Out-Null
    }
    Start-Sleep -Milliseconds 700
    return [pscustomobject]@{ ok = $true; action = $action; detail = "launched $target" }
  }

  if ($action -eq 'activate_window') {
    $query = ''
    if ($null -ne $payload.window) { $query = [string]$payload.window }
    $found = Find-Window $query
    if ($null -eq $found) { throw "Window not found: $query" }
    Show-WindowHandle ([int64]$found.info.handle)
    return [pscustomobject]@{ ok = $true; action = $action; detail = "activated $($found.info.title)"; windowTitle = $found.info.title }
  }

  if ($action -eq 'key') {
    $keys = ''
    if ($null -ne $payload.key) { $keys = [string]$payload.key }
    if (-not $keys) { throw 'No key combination was provided.' }
    $windowHandle = 0
    try { $windowHandle = [int64]$payload.windowHandle } catch { $windowHandle = 0 }
    Show-WindowHandle $windowHandle
    if ($payload.id) {
      $element = Get-StoredElement ([string]$payload.id)
      try { $element.SetFocus() } catch { }
    }
    Send-Shortcut $keys
    return [pscustomobject]@{ ok = $true; action = $action; detail = "sent $keys" }
  }

  if ($action -eq 'close_window') {
    $query = ''
    if ($null -ne $payload.window) { $query = [string]$payload.window }
    $found = Find-Window $query
    if ($null -eq $found) { throw "Window not found: $query" }
    $pattern = Get-PatternSafe $found.element ([System.Windows.Automation.WindowPattern]::Pattern)
    if ($null -eq $pattern) { throw 'This window does not support closing through UI Automation.' }
    $pattern.Close()
    Start-Sleep -Milliseconds 300
    return [pscustomobject]@{ ok = $true; action = $action; detail = "closed $($found.info.title)" }
  }

  $element = Get-StoredElement ([string]$payload.id)
  $windowHandle = 0
  try { $windowHandle = [int64]$payload.windowHandle } catch { $windowHandle = 0 }

  if ($action -eq 'read') {
    $info = Get-ElementText $element
    return [pscustomobject]@{ ok = $true; action = $action; name = $info.name; value = $info.value; text = $info.text }
  }

  if ($action -eq 'focus') {
    Show-WindowHandle $windowHandle
    $element.SetFocus()
    return [pscustomobject]@{ ok = $true; action = $action; detail = 'focused' }
  }

  if ($action -eq 'set_value') {
    $text = ''
    if ($null -ne $payload.value) { $text = [string]$payload.value }
    $method = Set-ElementValue $element $windowHandle $text
    $info = Get-ElementText $element
    $resultValue = $info.value
    if (-not $resultValue) { $resultValue = $info.text }
    return [pscustomobject]@{ ok = $true; action = $action; detail = $method; value = $resultValue }
  }

  if ($action -eq 'type') {
    $text = ''
    if ($null -ne $payload.value) { $text = [string]$payload.value }
    if (-not $text) { throw 'No text was provided.' }
    Show-WindowHandle $windowHandle
    try {
      if (-not $element.Current.HasKeyboardFocus) { $element.SetFocus() }
    } catch { }
    Paste-Text $text
    return [pscustomobject]@{ ok = $true; action = $action; detail = 'typed' }
  }

  if ($action -eq 'click' -or $action -eq 'invoke') {
    $method = Invoke-Element $element $windowHandle
    return [pscustomobject]@{ ok = $true; action = $action; detail = $method }
  }

  if ($action -eq 'double_click') {
    Click-Point $element $windowHandle $true
    return [pscustomobject]@{ ok = $true; action = $action; detail = 'mouse' }
  }

  if ($action -eq 'select') {
    $pattern = Get-PatternSafe $element ([System.Windows.Automation.SelectionItemPattern]::Pattern)
    if ($null -ne $pattern) {
      $pattern.Select()
      return [pscustomobject]@{ ok = $true; action = $action; detail = 'select' }
    }
    $method = Invoke-Element $element $windowHandle
    return [pscustomobject]@{ ok = $true; action = $action; detail = $method }
  }

  if ($action -eq 'toggle') {
    $pattern = Get-PatternSafe $element ([System.Windows.Automation.TogglePattern]::Pattern)
    if ($null -ne $pattern) {
      $pattern.Toggle()
      $state = ''
      try { $state = [string]$pattern.Current.ToggleState } catch { }
      return [pscustomobject]@{ ok = $true; action = $action; detail = "toggle=$state" }
    }
    $method = Invoke-Element $element $windowHandle
    return [pscustomobject]@{ ok = $true; action = $action; detail = $method }
  }

  if ($action -eq 'expand' -or $action -eq 'collapse') {
    $pattern = Get-PatternSafe $element ([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
    if ($null -eq $pattern) { throw 'This element does not support expanding or collapsing.' }
    if ($action -eq 'expand') { $pattern.Expand() } else { $pattern.Collapse() }
    return [pscustomobject]@{ ok = $true; action = $action; detail = $action }
  }

  if ($action -eq 'scroll') {
    $amount = 1
    if ($null -ne $payload.amount) { $amount = [int]$payload.amount }
    $pattern = Get-PatternSafe $element ([System.Windows.Automation.ScrollPattern]::Pattern)
    if ($null -ne $pattern) {
      $scrollAmount = [System.Windows.Automation.ScrollAmount]::SmallIncrement
      if ([Math]::Abs($amount) -ge 3) { $scrollAmount = [System.Windows.Automation.ScrollAmount]::LargeIncrement }
      if ($amount -lt 0) {
        $scrollAmount = [System.Windows.Automation.ScrollAmount]::SmallDecrement
        if ([Math]::Abs($amount) -ge 3) { $scrollAmount = [System.Windows.Automation.ScrollAmount]::LargeDecrement }
      }
      $pattern.Scroll([System.Windows.Automation.ScrollAmount]::NoAmount, $scrollAmount)
      return [pscustomobject]@{ ok = $true; action = $action; detail = 'scroll' }
    }
    Show-WindowHandle $windowHandle
    try { $element.SetFocus() } catch { }
    if ($amount -ge 0) { Send-Shortcut 'pagedown' } else { Send-Shortcut 'pageup' }
    return [pscustomobject]@{ ok = $true; action = $action; detail = 'keyboard' }
  }

  throw "Unsupported action: $action"
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $requestId = $null
  try {
    $payload = $line | ConvertFrom-Json
    if ($null -ne $payload.requestId) { $requestId = $payload.requestId }
    $command = ''
    if ($null -ne $payload.command) { $command = [string]$payload.command }
    if ($command -eq 'snapshot') {
      $result = Invoke-Snapshot $payload
    } elseif ($command -eq 'action') {
      $result = Invoke-Action $payload
    } elseif ($command -eq 'ping') {
      $result = [pscustomobject]@{ ok = $true; detail = 'pong' }
    } else {
      throw "Unknown command: $command"
    }
    $result | Add-Member -NotePropertyName requestId -NotePropertyValue $requestId -Force
    $json = $result | ConvertTo-Json -Depth 16 -Compress
  } catch {
    $json = [pscustomobject]@{
      requestId = $requestId
      ok = $false
      error = $_.Exception.Message
    } | ConvertTo-Json -Depth 8 -Compress
  }
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

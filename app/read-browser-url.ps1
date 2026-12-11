param([string]$HwndDec)
$ErrorActionPreference = "SilentlyContinue"
if (-not $HwndDec) { exit 0 }

Add-Type -Path "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\WPF\UIAutomationClient.dll"
Add-Type -Path "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\WPF\UIAutomationTypes.dll"

$ptr = [IntPtr]::new([Int64]$HwndDec)
$win = [System.Windows.Automation.AutomationElement]::FromHandle($ptr)
if ($null -eq $win) { exit 0 }

$url = ""
$title = $win.Current.Name

# 查找浏览器地址栏 Edit 控件（兼容 Chrome / Edge / QQ浏览器 / 夸克 / 360 等 Chromium 内核）
$editCond = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
  [System.Windows.Automation.ControlType]::Edit
)
$edits = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $editCond)
for ($i = 0; $i -lt $edits.Count; $i++) {
  $el = $edits.Item($i)
  $valObj = $null
  if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valObj)) {
    $v = [string]$valObj.Current.Value
    if ($v -and ($v -match "^https?://" -or $v -match "^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(/|$)")) {
      $url = $v
      break
    }
  }
}

# 若主窗口名过于简短（如仅显示“QQ浏览器”），尝试抓取当前选中的 TabItem 标题
$tabTitle = ""
$tabCond = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
  [System.Windows.Automation.ControlType]::TabItem
)
$tabs = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)
for ($i = 0; $i -lt $tabs.Count; $i++) {
  $t = $tabs.Item($i)
  $selObj = $null
  if ($t.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selObj)) {
    if ($selObj.Current.IsSelected) {
      $tabTitle = [string]$t.Current.Name
      break
    }
  }
}

@{ title = $title; tabTitle = $tabTitle; url = $url } | ConvertTo-Json -Compress

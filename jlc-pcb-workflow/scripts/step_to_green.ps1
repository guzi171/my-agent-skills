<#
.SYNOPSIS
将嘉立创 EDA Pro CLI 导出的默认淡米黄色 FR-4 基板 .step 转为标准嘉立创阻焊绿油色（不改任何几何尺寸）。
.EXAMPLE
.\step_to_green.ps1 -InputStep "C:\path\3D_Board.step"
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$InputStep,
  [string]$OutputStep = "",
  [string]$TargetRgb = "0.10,0.45,0.22"
)

if (-not (Test-Path $InputStep)) {
  throw "输入 STEP 文件不存在: $InputStep"
}
if ([string]::IsNullOrWhiteSpace($OutputStep)) {
  $dir = Split-Path -Parent $InputStep
  $base = [System.IO.Path]::GetFileNameWithoutExtension($InputStep)
  $ext = [System.IO.Path]::GetExtension($InputStep)
  $OutputStep = Join-Path $dir "${base}_绿色板${ext}"
}

$pattern = "COLOUR_RGB\('',0\.937179583391,0\.9357410338,0\.649182888601\)"
$replacement = "COLOUR_RGB('',$TargetRgb)"

$sr = [System.IO.StreamReader]::new($InputStep, [System.Text.Encoding]::ASCII)
$sw = [System.IO.StreamWriter]::new($OutputStep, $false, [System.Text.Encoding]::ASCII)
$hits = 0
try {
  while (($line = $sr.ReadLine()) -ne $null) {
    if ($line -match $pattern) {
      $line = [regex]::Replace($line, $pattern, $replacement)
      $hits++
    }
    $sw.WriteLine($line)
  }
} finally {
  $sr.Close()
  $sw.Close()
}

Write-Output "转换完成: $OutputStep"
Write-Output "替换基板颜色命中次数: $hits (文件大小: $((Get-Item $OutputStep).Length) bytes)"

<#
.SYNOPSIS
一键将本仓库全部 Skills 安装/同步到本机常用 Agent 全局技能目录：
- ~/.agents/skills/       （Codex / 通用 Agent）
- ~/.codex/skills/        （Codex）
- ~/.gemini/config/skills/（Antigravity）
#>
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

$Skills = @(
  @{ Name = "codex-project-memory";   Source = Join-Path $RepoRoot "memory\codex-project-memory" },
  @{ Name = "cross-pc-shared-memory"; Source = Join-Path $RepoRoot "memory\cross-pc-shared-memory" },
  @{ Name = "session-handoff";        Source = Join-Path $RepoRoot "memory\session-handoff" },
  @{ Name = "jlc-pcb-workflow";       Source = Join-Path $RepoRoot "jlc-pcb-workflow" }
)

$Targets = @(
  (Join-Path $env:USERPROFILE ".agents\skills"),
  (Join-Path $env:USERPROFILE ".codex\skills"),
  (Join-Path $env:USERPROFILE ".gemini\config\skills")
)

foreach ($targetRoot in $Targets) {
  New-Item -ItemType Directory -Force -Path $targetRoot | Out-Null
  foreach ($s in $Skills) {
    $dest = Join-Path $targetRoot $s.Name
    if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
    Copy-Item -Recurse -Force $s.Source $dest
    Write-Output "[OK] $($s.Name) -> $dest"
  }
}

# 若本机已安装 ego-browser 技能，也顺手同步一份给 Antigravity 发现目录
$egoSkill = Join-Path $env:USERPROFILE ".agents\skills\ego-browser"
if (Test-Path $egoSkill) {
  $egoDest = Join-Path $env:USERPROFILE ".gemini\config\skills\ego-browser"
  if (Test-Path $egoDest) { Remove-Item -Recurse -Force $egoDest }
  Copy-Item -Recurse -Force $egoSkill $egoDest
  Write-Output "[OK] ego-browser -> $egoDest"
}

Write-Output "`n全部 Skills 已同步安装完成！"

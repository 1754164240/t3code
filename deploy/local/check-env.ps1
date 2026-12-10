<#
.SYNOPSIS
  白域（Whitefield）V4.0 本机环境自检脚本（Windows PowerShell）
.DESCRIPTION
  只读检测本机工具链、Managed Policy 合规性与本地白域后台服务状态，不修改任何个人 Agent 配置。
#>
param(
  [int]$Port = 18773,
  [string]$PolicyFile = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Resolve-Path (Join-Path $ScriptDir "..\..")
if ([string]::IsNullOrWhiteSpace($PolicyFile)) {
  $PolicyFile = Join-Path $RepoRoot "deploy\policy.json"
}
$ServerBin = Join-Path $RepoRoot "apps\server\dist\bin.mjs"

function Test-ToolVersion([string]$Label, [string]$Cmd, [string]$Arg = "--version") {
  $found = Get-Command $Cmd -ErrorAction SilentlyContinue
  if ($null -eq $found) {
    Write-Host "[WARN] ${Label}: 未在 PATH 中找到 ($Cmd)" -ForegroundColor Yellow
    return
  }
  try {
    $out = (& $Cmd $Arg 2>&1 | Select-Object -First 1)
    Write-Host "[OK]   ${Label}: $out" -ForegroundColor Green
  } catch {
    Write-Host "[OK]   ${Label}: $($found.Source)" -ForegroundColor Green
  }
}

Write-Host "=== 白域本机环境自检 (Windows $([Environment]::OSVersion.VersionString)) ==="
Test-ToolVersion "Node.js" "node"
Test-ToolVersion "Git" "git"
Test-ToolVersion "Claude Code" "claude"
Test-ToolVersion "Codex CLI" "codex"
Test-ToolVersion "Java" "java" "-version"
Test-ToolVersion "Maven" "mvn"
Test-ToolVersion "Python" "python"

if ((Test-Path $ServerBin) -and (Test-Path $PolicyFile)) {
  & node $ServerBin policy check $PolicyFile | Out-Null
  if ($LASTEXITCODE -eq 0) {
    Write-Host "[OK]   Managed Policy 校验通过: $PolicyFile" -ForegroundColor Green
  } else {
    Write-Error "Managed Policy 校验失败: $PolicyFile"
    exit 1
  }
} else {
  Write-Host "[WARN] 跳过 Policy 校验（未找到 $ServerBin 或 $PolicyFile）" -ForegroundColor Yellow
}

try {
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:${Port}/api/whitefield/health" -TimeoutSec 2
  if ($health.ok) {
    Write-Host "[OK]   本机白域后台服务在线: http://127.0.0.1:${Port}" -ForegroundColor Green
  } else {
    Write-Host "[WARN] 本机白域服务返回异常响应" -ForegroundColor Yellow
  }
} catch {
  Write-Host "[WARN] 本机白域后台服务未监听端口 $Port" -ForegroundColor Yellow
}

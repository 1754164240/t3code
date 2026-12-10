# 白域（Whitefield）Windows 本机一键安装脚本（PowerShell）
param(
  [int]$Port = 18773,
  [string]$HomeDir = (Join-Path $env:USERPROFILE ".whitefield"),
  [string]$EnvFile = "",
  [switch]$SkipBuild,
  [switch]$NoService
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Resolve-Path (Join-Path $ScriptDir "..\..")

$NodeBin = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $NodeBin) {
  throw "未检测到 node，请先安装 Node.js (>= 22.16)。"
}

$ServerBin = Join-Path $RepoRoot "apps\server\dist\bin.mjs"
$ClientIndex = Join-Path $RepoRoot "apps\server\dist\client\index.html"

if ((-not $SkipBuild) -or (-not (Test-Path $ServerBin)) -or (-not (Test-Path $ClientIndex))) {
  $VpBin = (Get-Command vp -ErrorAction SilentlyContinue).Source
  if (-not $VpBin) {
    throw "需要构建产物但未找到 vp（Vite+），请先安装 Vite+ 或在已构建目录加 -SkipBuild。"
  }
  Write-Host "==> 正在构建白域 Web 前端与服务端..."
  Push-Location $RepoRoot
  try {
    & $VpBin run --filter t3 build
  } finally {
    Pop-Location
  }
}

$LogsDir = Join-Path $HomeDir "logs"
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

$EnvTarget = Join-Path $HomeDir "whitefield.env"
if ($EnvFile -ne "") {
  Copy-Item -Force $EnvFile $EnvTarget
} elseif (-not (Test-Path $EnvTarget)) {
  @"
NODE_ENV=production
WF_LOCAL_MODE=true
WF_AUTH_LOCAL_AUTO=true
T3CODE_HOST=127.0.0.1
T3CODE_PORT=$Port
T3CODE_HOME=$HomeDir
WF_SKILLS_SOURCE_DIR=$(Join-Path $RepoRoot "enterprise-skills")
WF_WORKFLOWS_SOURCE_DIR=$(Join-Path $RepoRoot "enterprise-workflows")
# WF_PORTAL_ALLOWED_ORIGINS=https://portal.corp.example.com
# WF_CLAUDE_BASE_URL=https://llm-gateway.internal.example.com/anthropic
# WF_CLAUDE_API_KEY=replace-with-your-claude-api-key
# WF_CODEX_BASE_URL=https://llm-gateway.internal.example.com/openai/v1
# WF_CODEX_API_KEY=replace-with-your-codex-api-key
"@ | Set-Content -Encoding UTF8 -Path $EnvTarget
}

$StartScript = Join-Path $HomeDir "start.ps1"
@"
`$ErrorActionPreference = "Stop"
if (Test-Path "$EnvTarget") {
  Get-Content "$EnvTarget" | ForEach-Object {
    `$line = `$_.Trim()
    if (`$line -eq "" -or `$line.StartsWith("#")) { return }
    `$idx = `$line.IndexOf("=")
    if (`$idx -gt 0) {
      `$k = `$line.Substring(0, `$idx).Trim()
      `$v = `$line.Substring(`$idx + 1).Trim()
      [System.Environment]::SetEnvironmentVariable(`$k, `$v, "Process")
    }
  }
}
if (-not `$env:NODE_ENV) { `$env:NODE_ENV = "production" }
if (-not `$env:WF_LOCAL_MODE) { `$env:WF_LOCAL_MODE = "true" }
if (-not `$env:WF_AUTH_LOCAL_AUTO) { `$env:WF_AUTH_LOCAL_AUTO = "true" }
& "$NodeBin" "$ServerBin" serve --host 127.0.0.1 --port "$Port" --base-dir "$HomeDir"
"@ | Set-Content -Encoding UTF8 -Path $StartScript

if ($NoService) {
  Write-Host "==> 已生成本机启动脚本: $StartScript"
  exit 0
}

$TaskName = "WhitefieldLocalServer"
$Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$StartScript`""
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

$HealthUrl = "http://127.0.0.1:$Port/api/whitefield/health"
Write-Host "==> 正在等待本机白域服务就绪 ($HealthUrl)..."
$Ready = $false
for ($i = 0; $i -lt 30; $i++) {
  try {
    $resp = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
    if ($resp.ok -eq $true) {
      $Ready = $true
      break
    }
  } catch {
    Start-Sleep -Milliseconds 500
  }
}

if ($Ready) {
  Write-Host ""
  Write-Host "白域本机安装成功！"
  Write-Host "  本机访问地址: http://127.0.0.1:$Port/"
  Write-Host "  健康探测接口: $HealthUrl"
  Write-Host "  配置文件路径: $EnvTarget"
} else {
  Write-Warning "服务已注册但暂未在 15 秒内响应健康检查，请手动运行 $StartScript 查看输出。"
  exit 1
}

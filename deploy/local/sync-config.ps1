<#
.SYNOPSIS
  白域（Whitefield）V4.0 企业配置安全同步脚本（Windows PowerShell）
.DESCRIPTION
  从 PITP 后端拉取授权配置清单，校验白名单路径与 SHA-256 后原子更新到隔离的企业配置目录
  （默认 %USERPROFILE%\.whitefield\enterprise-config），不覆盖用户个人的 Claude/Codex 配置。
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$PitpUrl,
  [string]$AccessKey = $env:PITP_ACCESS_KEY,
  [string]$Signature = $env:PITP_SIGNATURE,
  [string]$Cookie = $env:PITP_COOKIE,
  [string]$TargetDir = (Join-Path $env:USERPROFILE ".whitefield\enterprise-config")
)

$ErrorActionPreference = "Stop"
$BaseUrl = $PitpUrl.TrimEnd("/")
New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null

$EtagFile = Join-Path $TargetDir ".manifest.etag"
$Headers = @{}
if (-not [string]::IsNullOrWhiteSpace($AccessKey) -and -not [string]::IsNullOrWhiteSpace($Signature)) {
  $Headers["accessKey"] = $AccessKey
  $Headers["signature"] = $Signature
} elseif (-not [string]::IsNullOrWhiteSpace($Cookie)) {
  $Headers["Cookie"] = $Cookie
}
if (Test-Path $EtagFile) {
  $Headers["If-None-Match"] = (Get-Content -Raw $EtagFile).Trim()
}

$StageDir = Join-Path $TargetDir (".stage-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

try {
  try {
    $Resp = Invoke-WebRequest -Uri "$BaseUrl/api/ai/client/config" -Headers $Headers -UseBasicParsing
  } catch {
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 304) {
      Write-Host "[OK] 企业配置无变更（304 Not Modified），保留当前版本。" -ForegroundColor Green
      exit 0
    }
    throw
  }

  $Parsed = $Resp.Content | ConvertFrom-Json
  $Manifest = if ($null -ne $Parsed.data) { $Parsed.data } else { $Parsed }
  if ([string]::IsNullOrWhiteSpace($Manifest.version) -or $null -eq $Manifest.files) {
    throw "无效的配置清单结构"
  }

  $AllowedPaths = @("claude/settings.json", "codex/config.toml", "t3/policy.json")
  foreach ($File in $Manifest.files) {
    if ($AllowedPaths -notcontains $File.path) {
      throw "拒绝不在白名单内的配置路径: $($File.path)"
    }
    $LocalStageFile = Join-Path (Join-Path $StageDir "files") ($File.path -replace "/", "\")
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $LocalStageFile) | Out-Null
    Invoke-WebRequest -Uri "$BaseUrl/api/ai/client/config/files/$($File.id)" -Headers $Headers -OutFile $LocalStageFile -UseBasicParsing
    $ActualSha = (Get-FileHash -Algorithm SHA256 -Path $LocalStageFile).Hash.ToLowerInvariant()
    if ($ActualSha -ne $File.sha256.ToLowerInvariant()) {
      throw "$($File.path) SHA-256 校验失败，已保留原配置"
    }
  }

  foreach ($File in $Manifest.files) {
    $Src = Join-Path (Join-Path $StageDir "files") ($File.path -replace "/", "\")
    $Dst = Join-Path $TargetDir ($File.path -replace "/", "\")
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Dst) | Out-Null
    Move-Item -Force -Path $Src -Destination $Dst
  }

  ($Manifest | ConvertTo-Json -Depth 10) | Set-Content -Encoding UTF8 (Join-Path $TargetDir "manifest.json")
  $NewEtag = $Resp.Headers["ETag"]
  if (-not [string]::IsNullOrWhiteSpace($NewEtag)) {
    $NewEtag.Trim() | Set-Content -Encoding UTF8 $EtagFile
  }

  Write-Host "[OK] 企业配置同步完成并已校验 SHA-256 -> $TargetDir（未修改个人 Claude/Codex 配置）。" -ForegroundColor Green
} finally {
  if (Test-Path $StageDir) {
    Remove-Item -Recurse -Force $StageDir -ErrorAction SilentlyContinue
  }
}

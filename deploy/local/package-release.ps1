# 白域（Whitefield）V4.0 企业受控发行包构建脚本（Windows PowerShell）
param(
  [string]$Version = "v4.0-stage2",
  [string]$OutDir = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
if ([string]::IsNullOrWhiteSpace($OutDir)) {
  $OutDir = Join-Path $RepoRoot "dist-release"
}

$PkgName = "whitefield-enterprise-$Version"
$StageDir = Join-Path ([System.IO.Path]::GetTempPath()) ("wf-pkg-" + [System.Guid]::NewGuid().ToString("N"))
$PkgRoot = Join-Path $StageDir $PkgName

try {
  New-Item -ItemType Directory -Force -Path (Join-Path $PkgRoot "deploy\local"), (Join-Path $PkgRoot "docs") | Out-Null
  Copy-Item -Recurse -Force (Join-Path $RepoRoot "deploy\local\*") (Join-Path $PkgRoot "deploy\local")
  Copy-Item -Force (Join-Path $RepoRoot "deploy\policy.json") (Join-Path $PkgRoot "deploy\policy.json")
  Copy-Item -Force (Join-Path $RepoRoot "deploy\mcp-deepwiki.policy.json") (Join-Path $PkgRoot "deploy\mcp-deepwiki.policy.json")
  Copy-Item -Force (Join-Path $RepoRoot "deploy\mcp-deepwiki.settings.json") (Join-Path $PkgRoot "deploy\mcp-deepwiki.settings.json")
  Copy-Item -Force (Join-Path $RepoRoot "deploy\whitefield.env.example") (Join-Path $PkgRoot "deploy\whitefield.env.example")
  Copy-Item -Recurse -Force (Join-Path $RepoRoot "enterprise-skills") (Join-Path $PkgRoot "enterprise-skills")
  Copy-Item -Recurse -Force (Join-Path $RepoRoot "enterprise-workflows") (Join-Path $PkgRoot "enterprise-workflows")
  Copy-Item -Force (Join-Path $RepoRoot "scripts\whitefield-mcp-smoke.mjs") (Join-Path $PkgRoot "whitefield-mcp-smoke.mjs")
  Copy-Item -Force (Join-Path $RepoRoot "scripts\whitefield-java-test-verify.mjs") (Join-Path $PkgRoot "whitefield-java-test-verify.mjs")
  Copy-Item -Force (Join-Path $RepoRoot "docs\operations-upgrade-rollback.md") (Join-Path $PkgRoot "docs\operations-upgrade-rollback.md")

  $Commit = try { (git -C $RepoRoot rev-parse --short HEAD).Trim() } catch { "unknown" }
  @{
    name = "whitefield-enterprise"
    version = $Version
    commit = $Commit
    builtAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  } | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 (Join-Path $PkgRoot "manifest.json")

  $Lines = Get-ChildItem -Path $PkgRoot -Recurse -File | Sort-Object FullName | ForEach-Object {
    $Hash = (Get-FileHash -Algorithm SHA256 -Path $_.FullName).Hash.ToLowerInvariant()
    $Rel = $_.FullName.Substring($PkgRoot.Length + 1).Replace("\", "/")
    "$Hash  ./$Rel"
  }
  $Lines | Set-Content -Encoding UTF8 (Join-Path $PkgRoot "SHA256SUMS")

  New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
  $ZipPath = Join-Path $OutDir "$PkgName.zip"
  if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
  Compress-Archive -Path $PkgRoot -DestinationPath $ZipPath
  $ZipHash = (Get-FileHash -Algorithm SHA256 -Path $ZipPath).Hash.ToLowerInvariant()
  "$ZipHash  $PkgName.zip" | Set-Content -Encoding UTF8 "$ZipPath.sha256"

  Write-Host "[OK] 受控发行包已生成: $ZipPath"
  Write-Host "[OK] 校验文件: $ZipPath.sha256"
} finally {
  if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
}

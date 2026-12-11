#!/usr/bin/env bash
set -euo pipefail

# 白域（Whitefield）V4.0 企业受控发行包构建脚本（macOS / Linux）
# 产物包含：安装/检查/同步/卸载脚本、托管策略模板（企业版 + DeepWiki 联调版）、
# 8 个企业 Skills、持久化 Workflows、运维升级回滚手册，以及 SHA256SUMS 校验清单。

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
VERSION="${1:-v4.0-stage2}"
OUT_DIR="${2:-${REPO_ROOT}/dist-release}"

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "${STAGE_DIR}"' EXIT

PKG_NAME="whitefield-enterprise-${VERSION}"
PKG_ROOT="${STAGE_DIR}/${PKG_NAME}"
mkdir -p "${PKG_ROOT}/deploy/local" "${PKG_ROOT}/docs"

cp -R "${REPO_ROOT}/deploy/local/"* "${PKG_ROOT}/deploy/local/"
cp "${REPO_ROOT}/deploy/policy.json" "${PKG_ROOT}/deploy/policy.json"
cp "${REPO_ROOT}/deploy/mcp-deepwiki.policy.json" "${PKG_ROOT}/deploy/mcp-deepwiki.policy.json"
cp "${REPO_ROOT}/deploy/mcp-deepwiki.settings.json" "${PKG_ROOT}/deploy/mcp-deepwiki.settings.json"
cp "${REPO_ROOT}/deploy/whitefield.env.example" "${PKG_ROOT}/deploy/whitefield.env.example"
cp -R "${REPO_ROOT}/enterprise-skills" "${PKG_ROOT}/enterprise-skills"
cp -R "${REPO_ROOT}/enterprise-workflows" "${PKG_ROOT}/enterprise-workflows"
cp "${REPO_ROOT}/scripts/whitefield-mcp-smoke.mjs" "${PKG_ROOT}/whitefield-mcp-smoke.mjs"
cp "${REPO_ROOT}/scripts/whitefield-java-test-verify.mjs" "${PKG_ROOT}/whitefield-java-test-verify.mjs"
cp "${REPO_ROOT}/docs/operations-upgrade-rollback.md" "${PKG_ROOT}/docs/operations-upgrade-rollback.md"

GIT_COMMIT="$(git -C "${REPO_ROOT}" rev-parse --short HEAD 2>/dev/null || echo unknown)"
BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
cat > "${PKG_ROOT}/manifest.json" <<EOF
{
  "name": "whitefield-enterprise",
  "version": "${VERSION}",
  "commit": "${GIT_COMMIT}",
  "builtAt": "${BUILD_TIME}",
  "includes": [
    "deploy/local/",
    "deploy/policy.json",
    "deploy/mcp-deepwiki.policy.json",
    "deploy/mcp-deepwiki.settings.json",
    "enterprise-skills/",
    "enterprise-workflows/",
    "whitefield-mcp-smoke.mjs",
    "whitefield-java-test-verify.mjs",
    "docs/operations-upgrade-rollback.md"
  ]
}
EOF

(cd "${PKG_ROOT}" && find . -type f ! -name "SHA256SUMS" | LC_ALL=C sort | xargs shasum -a 256 > SHA256SUMS)

mkdir -p "${OUT_DIR}"
TARBALL="${OUT_DIR}/${PKG_NAME}.tar.gz"
tar -czf "${TARBALL}" -C "${STAGE_DIR}" "${PKG_NAME}"
shasum -a 256 "${TARBALL}" > "${TARBALL}.sha256"

echo "[OK] 受控发行包已生成: ${TARBALL}"
echo "[OK] 校验文件: ${TARBALL}.sha256"

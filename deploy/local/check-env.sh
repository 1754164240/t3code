#!/usr/bin/env bash
set -euo pipefail

# 白域（Whitefield）V4.0 本机环境自检脚本（macOS / Linux）
# 只读检测本机工具链、白域本地服务状态与 Managed Policy 合规性，不修改用户任何个人配置。

PORT="${WF_LOCAL_PORT:-18773}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
POLICY_FILE="${WF_POLICY_FILE:-${REPO_ROOT}/deploy/policy.json}"
SERVER_BIN="${REPO_ROOT}/apps/server/dist/bin.mjs"

check_cmd() {
  local label="$1"
  local cmd="$2"
  if command -v "${cmd}" >/dev/null 2>&1; then
    local ver
    ver="$("${cmd}" --version 2>&1 | head -n 1 || true)"
    echo "[OK]   ${label}: ${ver}"
  else
    echo "[WARN] ${label}: 未在 PATH 中找到 (${cmd})"
  fi
}

echo "=== 白域本机环境自检 (OS: $(uname -s)/$(uname -m)) ==="
check_cmd "Node.js" node
check_cmd "Git" git
check_cmd "Claude Code" claude
check_cmd "Codex CLI" codex
check_cmd "Java" java
check_cmd "Maven" mvn
check_cmd "Python3" python3

if [[ -f "${SERVER_BIN}" && -f "${POLICY_FILE}" ]]; then
  if node "${SERVER_BIN}" policy check "${POLICY_FILE}" >/dev/null 2>&1; then
    echo "[OK]   Managed Policy 校验通过: ${POLICY_FILE}"
  else
    echo "[FAIL] Managed Policy 校验失败: ${POLICY_FILE}" >&2
    exit 1
  fi
else
  echo "[WARN] 跳过 Policy 校验（未找到 ${SERVER_BIN} 或 ${POLICY_FILE}）"
fi

if curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/api/whitefield/health" >/dev/null 2>&1; then
  echo "[OK]   本机白域后台服务在线: http://127.0.0.1:${PORT}"
else
  echo "[WARN] 本机白域后台服务未监听端口 ${PORT}"
fi

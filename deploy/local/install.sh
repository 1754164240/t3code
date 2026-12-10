#!/usr/bin/env bash
set -euo pipefail

# 白域（Whitefield）本机一键安装脚本（macOS / Linux）
# 将白域服务端 + Web 前端打包后安装为当前用户的本机后台服务，仅监听 127.0.0.1（不对外暴露）。
# 外部企业平台可通过 http://127.0.0.1:<PORT>/api/whitefield/health 探测并跳转至本机工作台。

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

PORT="${WF_LOCAL_PORT:-18773}"
WF_HOME="${WF_LOCAL_HOME:-${HOME}/.whitefield}"
ENV_SOURCE=""
SKIP_BUILD="false"
NO_SERVICE="false"

usage() {
  cat <<EOF
用法: $0 [选项]

选项:
  --port <端口>          本机监听端口（默认: ${PORT}，仅绑定 127.0.0.1）
  --home <目录>          本机数据目录（默认: ${WF_HOME}）
  --env-file <文件>      导入预置环境变量文件（模型网关、企业 MCP 等）
  --skip-build           跳过编译打包（已存在 apps/server/dist 时可用）
  --no-service           仅生成启动脚本，不注册开机自启后台服务
  -h, --help             显示帮助
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port)
      PORT="$2"
      shift 2
      ;;
    --home)
      WF_HOME="$2"
      shift 2
      ;;
    --env-file)
      ENV_SOURCE="$2"
      shift 2
      ;;
    --skip-build)
      SKIP_BUILD="true"
      shift
      ;;
    --no-service)
      NO_SERVICE="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

NODE_BIN="$(command -v node || true)"
if [[ -z "${NODE_BIN}" ]]; then
  echo "错误: 未检测到 node，请先安装 Node.js (>= 22.16)。" >&2
  exit 1
fi

SERVER_BIN="${REPO_ROOT}/apps/server/dist/bin.mjs"
CLIENT_INDEX="${REPO_ROOT}/apps/server/dist/client/index.html"

if [[ "${SKIP_BUILD}" != "true" ]] || [[ ! -f "${SERVER_BIN}" ]] || [[ ! -f "${CLIENT_INDEX}" ]]; then
  if [[ -f "${HOME}/.config/vite-plus/env" ]]; then
    # shellcheck disable=SC1090
    source "${HOME}/.config/vite-plus/env"
  fi
  VP_BIN="$(command -v vp || true)"
  if [[ -z "${VP_BIN}" ]]; then
    echo "错误: 需要构建产物但未找到 vp（Vite+）。请先安装 Vite+ 或在已构建目录加 --skip-build。" >&2
    exit 1
  fi
  echo "==> 正在构建白域 Web 前端与服务端（vp run --filter t3 build）..."
  (cd "${REPO_ROOT}" && "${VP_BIN}" run --filter t3 build)
fi

mkdir -p "${WF_HOME}/logs"
chmod 700 "${WF_HOME}"

ENV_TARGET="${WF_HOME}/whitefield.env"
if [[ -n "${ENV_SOURCE}" ]]; then
  if [[ ! -f "${ENV_SOURCE}" ]]; then
    echo "错误: 指定的环境变量文件不存在: ${ENV_SOURCE}" >&2
    exit 1
  fi
  cp "${ENV_SOURCE}" "${ENV_TARGET}"
  chmod 600 "${ENV_TARGET}"
elif [[ ! -f "${ENV_TARGET}" ]]; then
  cat > "${ENV_TARGET}" <<EOF
# 白域本机环境配置（仅本机用户可读）
NODE_ENV=production
WF_LOCAL_MODE=true
WF_AUTH_LOCAL_AUTO=true
T3CODE_HOST=127.0.0.1
T3CODE_PORT=${PORT}
T3CODE_HOME=${WF_HOME}
WF_SKILLS_SOURCE_DIR=${REPO_ROOT}/enterprise-skills
WF_WORKFLOWS_SOURCE_DIR=${REPO_ROOT}/enterprise-workflows

# 可选：限制允许探测 /api/whitefield/health 的外部平台 Origin（逗号分隔；留空允许任意来源探测健康状态）
# WF_PORTAL_ALLOWED_ORIGINS=https://portal.corp.example.com

# 公司统一模型网关（按实际地址和密钥填写）
# WF_CLAUDE_BASE_URL=https://llm-gateway.internal.example.com/anthropic
# WF_CLAUDE_API_KEY=replace-with-your-claude-api-key
# WF_CODEX_BASE_URL=https://llm-gateway.internal.example.com/openai/v1
# WF_CODEX_API_KEY=replace-with-your-codex-api-key

# 企业 MCP 服务地址（可选）
# WF_MCP_TOKEN=replace-with-your-enterprise-mcp-token
# WF_MCP_KB_URL=https://mcp.internal.example.com/kb/mcp
EOF
  chmod 600 "${ENV_TARGET}"
fi

START_SCRIPT="${WF_HOME}/start.sh"
cat > "${START_SCRIPT}" <<EOF
#!/usr/bin/env bash
set -euo pipefail
export PATH="$(dirname "${NODE_BIN}"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:\${PATH:-}"
if [[ -f "${ENV_TARGET}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_TARGET}"
  set +a
fi
export NODE_ENV="\${NODE_ENV:-production}"
export WF_LOCAL_MODE="\${WF_LOCAL_MODE:-true}"
export WF_AUTH_LOCAL_AUTO="\${WF_AUTH_LOCAL_AUTO:-true}"
export WF_SKILLS_SOURCE_DIR="\${WF_SKILLS_SOURCE_DIR:-${REPO_ROOT}/enterprise-skills}"
export WF_WORKFLOWS_SOURCE_DIR="\${WF_WORKFLOWS_SOURCE_DIR:-${REPO_ROOT}/enterprise-workflows}"
exec "${NODE_BIN}" "${SERVER_BIN}" serve \\
  --host 127.0.0.1 \\
  --port "\${T3CODE_PORT:-${PORT}}" \\
  --base-dir "\${T3CODE_HOME:-${WF_HOME}}"
EOF
chmod 700 "${START_SCRIPT}"

if [[ "${NO_SERVICE}" == "true" ]]; then
  echo "==> 已生成本机启动脚本: ${START_SCRIPT}"
  echo "    前台运行命令: ${START_SCRIPT}"
  exit 0
fi

OS_NAME="$(uname -s)"
if [[ "${OS_NAME}" == "Darwin" ]]; then
  PLIST_DIR="${HOME}/Library/LaunchAgents"
  PLIST_PATH="${PLIST_DIR}/com.whitefield.local.plist"
  mkdir -p "${PLIST_DIR}"
  cat > "${PLIST_PATH}" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key>
    <string>com.whitefield.local</string>
    <key>ProgramArguments</key>
    <array>
      <string>/bin/bash</string>
      <string>${START_SCRIPT}</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>${WF_HOME}/logs/launchd.stdout.log</string>
    <key>StandardErrorPath</key>
    <string>${WF_HOME}/logs/launchd.stderr.log</string>
  </dict>
</plist>
EOF
  USER_UID="$(id -u)"
  launchctl bootout "gui/${USER_UID}/com.whitefield.local" 2>/dev/null || true
  launchctl bootstrap "gui/${USER_UID}" "${PLIST_PATH}"
  launchctl kickstart -k "gui/${USER_UID}/com.whitefield.local" 2>/dev/null || true
  echo "==> 已安装并启动 macOS LaunchAgent: ${PLIST_PATH}"
elif [[ "${OS_NAME}" == "Linux" ]]; then
  UNIT_DIR="${HOME}/.config/systemd/user"
  UNIT_PATH="${UNIT_DIR}/whitefield-local.service"
  mkdir -p "${UNIT_DIR}"
  cat > "${UNIT_PATH}" <<EOF
[Unit]
Description=Whitefield Local AI Workspace
After=network-online.target

[Service]
Type=simple
ExecStart=/usr/bin/env bash ${START_SCRIPT}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now whitefield-local.service
  echo "==> 已安装并启动 Linux systemd 用户服务: ${UNIT_PATH}"
else
  echo "警告: 未识别的系统 ${OS_NAME}，已跳过系统服务注册。请手动运行: ${START_SCRIPT}" >&2
  exit 0
fi

HEALTH_URL="http://127.0.0.1:${PORT}/api/whitefield/health"
echo "==> 正在等待本机白域服务就绪 (${HEALTH_URL})..."
READY="false"
for _ in $(seq 1 30); do
  if curl -fsS "${HEALTH_URL}" >/dev/null 2>&1; then
    READY="true"
    break
  fi
  sleep 0.5
done

if [[ "${READY}" == "true" ]]; then
  echo ""
  echo "白域本机安装成功！"
  echo "  本机访问地址: http://127.0.0.1:${PORT}/"
  echo "  健康探测接口: ${HEALTH_URL}"
  echo "  配置文件路径: ${ENV_TARGET}"
  echo "  运行日志目录: ${WF_HOME}/logs/"
else
  echo ""
  echo "警告: 服务已注册但暂未在 15 秒内响应健康检查，请查看日志：" >&2
  echo "  ${WF_HOME}/logs/" >&2
  exit 1
fi

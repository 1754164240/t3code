#!/usr/bin/env bash
set -euo pipefail

# 白域（Whitefield）本机后台服务卸载脚本（macOS / Linux）

WF_HOME="${WF_LOCAL_HOME:-${HOME}/.whitefield}"
PURGE="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --home)
      WF_HOME="$2"
      shift 2
      ;;
    --purge)
      PURGE="true"
      shift
      ;;
    -h|--help)
      echo "用法: $0 [--home <目录>] [--purge]"
      echo "  --purge  同时删除数据目录（默认保留 ${WF_HOME} 内的项目记录、会话和归档报告）"
      exit 0
      ;;
    *)
      echo "未知参数: $1" >&2
      exit 1
      ;;
  esac
done

OS_NAME="$(uname -s)"
if [[ "${OS_NAME}" == "Darwin" ]]; then
  PLIST_PATH="${HOME}/Library/LaunchAgents/com.whitefield.local.plist"
  USER_UID="$(id -u)"
  launchctl bootout "gui/${USER_UID}/com.whitefield.local" 2>/dev/null || true
  if [[ -f "${PLIST_PATH}" ]]; then
    rm -f "${PLIST_PATH}"
    echo "==> 已停止并移除 macOS LaunchAgent: ${PLIST_PATH}"
  else
    echo "==> 未发现 macOS LaunchAgent 配置。"
  fi
elif [[ "${OS_NAME}" == "Linux" ]]; then
  UNIT_PATH="${HOME}/.config/systemd/user/whitefield-local.service"
  systemctl --user disable --now whitefield-local.service 2>/dev/null || true
  if [[ -f "${UNIT_PATH}" ]]; then
    rm -f "${UNIT_PATH}"
    systemctl --user daemon-reload 2>/dev/null || true
    echo "==> 已停止并移除 Linux systemd 用户服务: ${UNIT_PATH}"
  else
    echo "==> 未发现 systemd 用户服务配置。"
  fi
fi

if [[ "${PURGE}" == "true" ]]; then
  rm -rf "${WF_HOME}"
  echo "==> 已清除本机数据目录: ${WF_HOME}"
else
  echo "==> 本机数据目录已保留: ${WF_HOME}（如需彻底清理请加 --purge）"
fi

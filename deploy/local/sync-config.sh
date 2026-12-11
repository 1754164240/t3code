#!/usr/bin/env bash
set -euo pipefail

# 白域（Whitefield）V4.0 企业配置安全同步脚本（macOS / Linux）
# 从 PITP 后端 /api/ai/client/config 拉取已授权原生配置模板（不含明文长期密钥），
# 校验 SHA-256 后原子切换至隔离的企业配置目录（默认 ~/.whitefield/enterprise-config），
# 严禁覆盖用户个人的 ~/.claude 或 ~/.codex 配置文件。

PITP_BASE_URL="${PITP_BASE_URL:-}"
PITP_ACCESS_KEY="${PITP_ACCESS_KEY:-}"
PITP_SIGNATURE="${PITP_SIGNATURE:-}"
PITP_COOKIE="${PITP_COOKIE:-}"
TARGET_DIR="${WF_ENTERPRISE_CONFIG_DIR:-${HOME}/.whitefield/enterprise-config}"

usage() {
  cat <<EOF
用法: $0 --pitp-url <PITP基础地址> [--target-dir <隔离配置目录>]
      $0 --rollback [--target-dir <隔离配置目录>]
环境变量（二选一用于 PITP 认证）:
  PITP_ACCESS_KEY + PITP_SIGNATURE   PITP user_key API 签名认证
  PITP_COOKIE                        已登录会话 Cookie（如 MS_SESSION_ID=...）
EOF
}

ROLLBACK_MODE=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --pitp-url)
      PITP_BASE_URL="$2"
      shift 2
      ;;
    --target-dir)
      TARGET_DIR="$2"
      shift 2
      ;;
    --rollback)
      ROLLBACK_MODE=true
      shift 1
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

if [[ "${ROLLBACK_MODE}" == "true" ]]; then
  BACKUP_DIR="${TARGET_DIR}/.backup-prev"
  if [[ ! -f "${BACKUP_DIR}/manifest.json" ]]; then
    echo "错误: 未找到可回滚的上一版本备份 (${BACKUP_DIR})" >&2
    exit 1
  fi
  for REL_PATH in "claude/settings.json" "codex/config.toml" "t3/policy.json"; do
    if [[ -f "${BACKUP_DIR}/${REL_PATH}" ]]; then
      mkdir -p "$(dirname "${TARGET_DIR}/${REL_PATH}")"
      cp -f "${BACKUP_DIR}/${REL_PATH}" "${TARGET_DIR}/${REL_PATH}"
    else
      rm -f "${TARGET_DIR}/${REL_PATH}"
    fi
  done
  cp -f "${BACKUP_DIR}/manifest.json" "${TARGET_DIR}/manifest.json"
  if [[ -f "${BACKUP_DIR}/.manifest.etag" ]]; then
    cp -f "${BACKUP_DIR}/.manifest.etag" "${TARGET_DIR}/.manifest.etag"
  else
    rm -f "${TARGET_DIR}/.manifest.etag"
  fi
  echo "[OK] 已回滚企业配置至上一已验证版本 -> ${TARGET_DIR}"
  exit 0
fi

if [[ -z "${PITP_BASE_URL}" ]]; then
  echo "错误: 必须指定 --pitp-url 或设置 PITP_BASE_URL" >&2
  exit 1
fi

PITP_BASE_URL="${PITP_BASE_URL%/}"
mkdir -p "${TARGET_DIR}"
ETAG_FILE="${TARGET_DIR}/.manifest.etag"
TMP_STAGE="$(mktemp -d "${TARGET_DIR}/.stage.XXXXXX")"
trap 'rm -rf "${TMP_STAGE}"' EXIT

AUTH_HEADERS=()
if [[ -n "${PITP_ACCESS_KEY}" && -n "${PITP_SIGNATURE}" ]]; then
  AUTH_HEADERS+=(-H "accessKey: ${PITP_ACCESS_KEY}" -H "signature: ${PITP_SIGNATURE}")
elif [[ -n "${PITP_COOKIE}" ]]; then
  AUTH_HEADERS+=(-H "Cookie: ${PITP_COOKIE}")
fi
if [[ -f "${ETAG_FILE}" ]]; then
  AUTH_HEADERS+=(-H "If-None-Match: $(cat "${ETAG_FILE}")")
fi

HEADERS_OUT="${TMP_STAGE}/headers.txt"
MANIFEST_OUT="${TMP_STAGE}/manifest.json"

HTTP_CODE="$(curl -sS -D "${HEADERS_OUT}" -o "${MANIFEST_OUT}" -w "%{http_code}" \
  "${AUTH_HEADERS[@]}" \
  "${PITP_BASE_URL}/api/ai/client/config")"

if [[ "${HTTP_CODE}" == "304" ]]; then
  echo "[OK] 企业配置无变更（304 Not Modified），保留当前版本。"
  exit 0
fi

if [[ "${HTTP_CODE}" != "200" ]]; then
  echo "错误: 拉取 PITP 配置清单失败，HTTP ${HTTP_CODE}" >&2
  exit 1
fi

node -e '
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const raw = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const manifest = raw && typeof raw === "object" && "data" in raw && raw.data ? raw.data : raw;
if (!manifest || typeof manifest.version !== "string" || !Array.isArray(manifest.files)) {
  throw new Error("无效的配置清单结构");
}
const allowedRelPaths = new Set(["claude/settings.json", "codex/config.toml", "t3/policy.json"]);
for (const file of manifest.files) {
  if (!file || typeof file.id !== "string" || typeof file.path !== "string" || typeof file.sha256 !== "string") {
    throw new Error("配置清单文件条目字段缺失");
  }
  if (!allowedRelPaths.has(file.path)) {
    throw new Error(`拒绝不在白名单内的配置路径: ${file.path}`);
  }
}
fs.writeFileSync(process.argv[2], JSON.stringify(manifest, null, 2) + "\n", "utf8");
' "${MANIFEST_OUT}" "${TMP_STAGE}/normalized-manifest.json"

# 下载并校验每个白名单文件
while IFS=$'\t' read -r FILE_ID REL_PATH EXPECTED_SHA; do
  DEST_FILE="${TMP_STAGE}/files/${REL_PATH}"
  mkdir -p "$(dirname "${DEST_FILE}")"
  FILE_HTTP="$(curl -sS -o "${DEST_FILE}" -w "%{http_code}" \
    "${AUTH_HEADERS[@]}" \
    "${PITP_BASE_URL}/api/ai/client/config/files/${FILE_ID}")"
  if [[ "${FILE_HTTP}" != "200" ]]; then
    echo "错误: 下载配置文件 ${FILE_ID} 失败（HTTP ${FILE_HTTP}），已中止同步并保留原版本。" >&2
    exit 1
  fi
  ACTUAL_SHA="$(shasum -a 256 "${DEST_FILE}" | awk '{print $1}')"
  if [[ "${ACTUAL_SHA}" != "${EXPECTED_SHA}" ]]; then
    echo "错误: ${REL_PATH} SHA-256 校验不匹配（期望 ${EXPECTED_SHA}，实际 ${ACTUAL_SHA}），已回滚。" >&2
    exit 1
  fi
done < <(node -e '
const m = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
for (const f of m.files) {
  process.stdout.write(`${f.id}\t${f.path}\t${f.sha256}\n`);
}
' "${TMP_STAGE}/normalized-manifest.json")

# 保存上一已验证版本以便手动回滚
if [[ -f "${TARGET_DIR}/manifest.json" ]]; then
  BACKUP_DIR="${TARGET_DIR}/.backup-prev"
  rm -rf "${BACKUP_DIR}"
  mkdir -p "${BACKUP_DIR}"
  cp -f "${TARGET_DIR}/manifest.json" "${BACKUP_DIR}/manifest.json"
  if [[ -f "${ETAG_FILE}" ]]; then
    cp -f "${ETAG_FILE}" "${BACKUP_DIR}/.manifest.etag"
  fi
  for REL_PATH in "claude/settings.json" "codex/config.toml" "t3/policy.json"; do
    if [[ -f "${TARGET_DIR}/${REL_PATH}" ]]; then
      mkdir -p "$(dirname "${BACKUP_DIR}/${REL_PATH}")"
      cp -f "${TARGET_DIR}/${REL_PATH}" "${BACKUP_DIR}/${REL_PATH}"
    fi
  done
fi

# 全部校验通过后原子切换
for REL_PATH in "claude/settings.json" "codex/config.toml" "t3/policy.json"; do
  SRC="${TMP_STAGE}/files/${REL_PATH}"
  if [[ -f "${SRC}" ]]; then
    DST="${TARGET_DIR}/${REL_PATH}"
    mkdir -p "$(dirname "${DST}")"
    mv -f "${SRC}" "${DST}"
  fi
done
mv -f "${TMP_STAGE}/normalized-manifest.json" "${TARGET_DIR}/manifest.json"

NEW_ETAG="$(grep -i '^etag:' "${HEADERS_OUT}" | tail -n 1 | awk '{print $2}' | tr -d '\r\n' || true)"
if [[ -n "${NEW_ETAG}" ]]; then
  printf '%s\n' "${NEW_ETAG}" > "${ETAG_FILE}"
fi

echo "[OK] 企业配置同步完成并已校验 SHA-256 -> ${TARGET_DIR}（未修改个人 ~/.claude 与 ~/.codex）。"

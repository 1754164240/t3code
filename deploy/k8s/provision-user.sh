#!/usr/bin/env bash
# 为指定研发渲染或部署独立的白域环境（方案 A：每人一 Pod + PVC + SSO 路由）
# 用法：
#   ./deploy/k8s/provision-user.sh <user_id> <user_email> [base_domain] [image] [--apply]
set -euo pipefail

if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <user_id> <user_email> [base_domain] [image] [--apply]" >&2
  exit 1
fi

USER_ID="$1"
USER_EMAIL="$2"
BASE_DOMAIN="${3:-whitefield.internal.example.com}"
IMAGE="${4:-whitefield-web:latest}"
APPLY="${5:-}"

if [[ ! "$USER_ID" =~ ^[a-z0-9-]+$ ]]; then
  echo "Error: user_id must match ^[a-z0-9-]+$" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RENDERED="$(sed \
  -e "s|__USER_ID__|${USER_ID}|g" \
  -e "s|__USER_EMAIL__|${USER_EMAIL}|g" \
  -e "s|__BASE_DOMAIN__|${BASE_DOMAIN}|g" \
  -e "s|__IMAGE__|${IMAGE}|g" \
  "${SCRIPT_DIR}/user-environment.yaml")"

if [[ "$APPLY" == "--apply" ]]; then
  printf "%s\n" "$RENDERED" | kubectl apply -f -
  echo "Provisioned https://${USER_ID}.${BASE_DOMAIN} for ${USER_EMAIL}"
else
  printf "%s\n" "$RENDERED"
fi

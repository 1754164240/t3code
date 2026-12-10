# 白域 Web 平台部署指南

## 推荐方式：本机一键安装 + 外部平台入口接入

每位研发/测试人员在本机运行白域后台服务（`127.0.0.1:18773`），公司现有平台放置统一入口链接并自动探测本机服务状态，彻底避免多人跑单测时的文件、端口与资源冲突。

详细步骤与外部平台接入 SDK / 示例页请见 [`deploy/local/README.md`](./local/README.md)：

```bash
# macOS / Linux 一键安装并启动本机后台服务
./deploy/local/install.sh

# Windows (PowerShell) 一键安装并启动本机后台服务
powershell -ExecutionPolicy Bypass -File .\deploy\local\install.ps1
```

---

## 1. 管理员策略 (`policy.json`)

`deploy/policy.json` 收敛了白域环境的默认能力：

- 仅开放 `claudeAgent`（Claude Code）与 `codex`（Codex）两个 Agent 引擎；
- 禁用 T3 Connect 云中继、遥测、浏览器 Cookie 导入和上游自动更新；
- 默认开启 MCP Gateway 与 Durable Workflows；
- 预置公司模型网关环境变量与企业 MCP 服务列表（通过 `${ENV}` 引用，不落盘明文密钥）。

验证策略文件：

```bash
node apps/server/src/bin.ts policy check deploy/policy.json
```

放置路径（管理员可写、运行用户只读）：

- Linux / 容器：`/etc/t3code/policy.json`
- macOS：`/Library/Application Support/T3Code/policy.json`

## 2. 环境变量

参考 `deploy/whitefield.env.example` 配置公司模型网关（`WF_CLAUDE_*`、`WF_CODEX_*`）及现有企业 MCP 地址（`WF_MCP_*`）。
本地开发若暂无真实 MCP 服务，可使用 `scripts/whitefield-mcp-mock.mjs`（见 `deploy/mcp-mock.settings.json`）。

## 3. Docker 单人容器部署

```bash
# 1) 构建镜像（在 t3code 仓库根目录执行）
docker build -f deploy/Dockerfile -t whitefield-web:latest .

# 2) 准备环境变量并启动
cp deploy/whitefield.env.example deploy/whitefield.env
docker compose -f deploy/docker-compose.yml up -d

# 如需叠加企业 OIDC SSO 反向代理：
docker compose -f deploy/docker-compose.yml --profile sso up -d
```

## 4. Kubernetes 集群部署（每人一 Pod + PVC + SSO 网关）

```bash
# 1) 创建命名空间并部署公共 oauth2-proxy
kubectl apply -f deploy/k8s/oauth2-proxy.yaml

# 2) 下发管理员策略 ConfigMap 与模型网关 Secret
kubectl -n whitefield create configmap whitefield-managed-policy \
  --from-file=policy.json=deploy/policy.json
kubectl -n whitefield create secret generic whitefield-shared-gateway \
  --from-env-file=deploy/whitefield.env

# 3) 为单个研发开通隔离环境（输出 YAML 审核，加 --apply 直接部署）
./deploy/k8s/provision-user.sh alice alice@corp.example.com whitefield.corp.example.com registry.corp/whitefield-web:latest --apply
```

每个研发访问 `https://<user_id>.<base_domain>` 时，Ingress 先经 `oauth2-proxy` 完成企业 OIDC 登录，并校验 `X-Auth-Request-Email` 与环境归属邮箱一致后才转发到该研发专属 Pod。

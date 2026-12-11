# 白域（Whitefield）受控发行、MCP 切换与配置升级回滚运维手册

> 适用版本：白域 V4.0（阶段 2）
> 配套仓库：`t3code`、`perceptor-web`、`perceptor-server`、`perceptor-job-executor`

## 1. 发行包构建与校验

### macOS / Linux

```bash
bash deploy/local/package-release.sh v4.0-stage2
shasum -a 256 -c dist-release/whitefield-enterprise-v4.0-stage2.tar.gz.sha256
```

### Windows（PowerShell）

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\local\package-release.ps1 -Version v4.0-stage2
```

发行包仅包含受控脚本、策略模板、8 个企业 Skills、Workflows 与运维文档，不包含任何长期模型 API Key 或个人用户目录配置。

---

## 2. MCP 配置切换：DeepWiki 联调 vs 企业内网 MCP

### 2.1 联调阶段（无企业 MCP 时使用 DeepWiki 公开 MCP）

- 策略文件：`deploy/mcp-deepwiki.policy.json`（只读 Streamable HTTP 端点 `https://mcp.deepwiki.com/mcp`，已锁定 `maxRuntimeMode: "approval-required"` 与 `mcpServers`）。
- 校验策略与联通性/权限边界：

```bash
node apps/server/dist/bin.mjs policy check deploy/mcp-deepwiki.policy.json
node scripts/whitefield-mcp-smoke.mjs --repo pingdotgg/t3code
```

预期结果：

1. `policy check` 返回 `PASS`；
2. `tools/list` 仅返回公开只读工具（`read_wiki_structure`、`read_wiki_contents`、`ask_wiki_question`）；
3. 未认证调用私有/写工具（如 `generate_wiki`）被服务端明确拒绝（`isError: true`）。

### 2.2 生产切换（接入企业内网 MCP）

1. 将托管策略切换为 `deploy/policy.json`，在 PITP/终端环境变量中注入 `WF_MCP_KB_URL`、`WF_MCP_REQ_URL`、`WF_MCP_DEFECT_URL`、`WF_MCP_TEST_URL`、`WF_MCP_LOG_URL` 与短期 `WF_MCP_TOKEN`。
2. 逐个使用 `node scripts/whitefield-mcp-smoke.mjs --url <企业MCP地址>` 核验握手、工具列表与服务端未授权拒绝行为。

---

## 3. 配置发布、原子升级与自动/手动回滚

### 3.1 管理员在 PITP 发布新配置版本

调用 `POST /api/ai/client/config/publish`（仅 `admin` / `super_group` 允许，服务端自动拒绝明文 `sk-` / `Bearer` 密钥入库，并写入脱敏 `OperatingLogService` 审计日志）。

### 3.2 员工本机安全拉取与升级（不触碰个人 `~/.claude` / `~/.codex`）

```bash
PITP_ACCESS_KEY="<ak>" PITP_SIGNATURE="<sig>" \
  bash deploy/local/sync-config.sh --pitp-url https://pitp.corp.example.com
```

安全机制：

- 携带 `If-None-Match`（ETag），配置未变更时直接返回 `304 Not Modified`；
- 仅允许白名单路径 `claude/settings.json`、`codex/config.toml`、`t3/policy.json`；
- 下载到临时目录并逐文件校验 SHA-256；**任一文件下载失败或哈希不匹配，立即中止并保留当前有效版本，绝不产生半更新状态**；
- 全部校验通过后先快照当前版本至 `.backup-prev`，再原子切换到隔离目录 `~/.whitefield/enterprise-config`。

### 3.3 手动回滚至上一已验证版本

```bash
bash deploy/local/sync-config.sh --rollback
```

回滚后重启本地白域服务（不会删除 `~/.whitefield` 下的历史会话与报告归档），再执行 `bash deploy/local/check-env.sh` 复核健康状态。

---

## 4. Java 单元测试确定性核验

在执行 Java 单元测试后，运行以下命令确定性解析 Surefire XML、JaCoCo XML 并校验 `src/main/**` 业务源码零修改：

```bash
node scripts/whitefield-java-test-verify.mjs --repo /path/to/java-repo --surefire-dir backend/target/surefire-reports
```

若 `src/main/**` 出现任何改动、或测试失败数/错误数大于 0，脚本返回非 0 退出码，阻止生成虚假「通过」报告。

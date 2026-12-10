# ADR-001：PITP 集成 T3 Code Web（iframe）、后端配置分发与现有白域资产对齐决策

- **日期**：2026-12-10
- **状态**：Proposed（基于阶段 0 源码盘点，待阶段 0.4/0.5 真机联调验证后转 Accepted）
- **涉及仓库**：`t3code`、`perceptor-web`、`perceptor-server`

---

## 1. 背景与阶段 0 源码盘点事实

按照《白域 V4.0 实施方案》，我们在不动代码前完成了三仓实证盘点，发现四项直接影响实现架构的事实：

1. **现有白域工作台与 Skills 已具备扎实可复用基础**：
   - `t3code`（已同步至 `689f274589`）中已有位于 T3 Web 应用壳内的 `WhitefieldHome.tsx`（4 张场景卡 + 最近会话 + 本地报告归档）、`ReportArchiveService.ts`（已支持 8 类固定五段式报告解析）、8 个重写并验证完毕的 `wf-*` Skills 与双引擎同步服务，以及 `deploy/local/` 本机后台安装脚本。
   - 但早期 MVP 走的是「外部平台新标签页直跳 `http://127.0.0.1:18773` + 自定义登录页/本机免密」，且 `apps/server/src/http.ts:891-894` 硬编码 `frame-ancestors 'none'` 与 `X-Frame-Options: DENY`，不支持被 PITP `<iframe>` 嵌入。
2. **`perceptor-web` 的隐藏陷阱**：
   - 前端为 Vue 2.7 + Element UI + `vue-router` hash 模式，Nginx `default.conf` 未配置 CSP/`X-Frame-Options`，易于通过反向代理和 iframe 嵌入 T3 Web。
   - 但 `src/business/App.vue:79,180-254` 实现了 **30 分钟无操作自动登出**，仅监听父窗口 `window` 的 `mousemove`/`keydown`/`click`。用户在 iframe 内连续操作 T3 Web 不会冒泡到父窗口，满 30 分钟会被强行踢出登录。
3. **`perceptor-server` 的认证与密钥安全陷阱**：
   - 后端为 Java 21 + Spring Boot 4.1.1 + Apache Shiro 3.0.1 + MyBatis 4.0.1 + **PostgreSQL 与 MySQL/OceanBase 双库 Liquibase**，统一响应封装为 `ResultHolder { success, message, data }`。
   - 后端当前没有独立的 LLM/Model 管理表；现有 `ai_config` 存在 `atp_dict_detail`（明文 `ai_key`、`varchar(128)`），且 `ShiroConfig.java:98` 对 `/globalconfig/dictdetail/map` 放行 **`anon` 匿名访问**，绝对不能将企业模型网关配置/凭证存入字典表。
   - `ShiroConfig.java:110` 的 `"/**" -> "rest,apikey, csrf, authc"` 会让 `rest` 在 `apikey` 之前拦截无 Cookie 的客户端请求；`LocalRealm.java:82-88` 在 `run.mode=local` 下会拒绝 `ApiKeyFilter` 的随机密码登录；`LocalRealm.java:141-144` 将 `@RequiresPermissions` 写死为 `return true`（no-op）。
4. **T3 Managed Policy 实测事实**：
   - 固定版本 `t3code` 实测原生支持 `limits.maxRuntimeMode: "approval-required"` 与 `settings.defaultRuntimeMode`；而当前 `deploy/policy.json` 尚未设置 `maxRuntimeMode`（上游默认 `defaultRuntimeMode = "full-access"`）。

---

## 2. 架构决策

### 决策 1：PITP iframe 嵌入与 T3 受控 `WF_FRAME_ANCESTORS` 白名单

- **`perceptor-web`**：新增一级菜单「AI 工作台」与独立模块 `src/business/components/aiWorkspace/`，通过同源反代路径（默认 `/ai-workbench/`，可配置环境变量覆盖）以全高 `<iframe>` 加载 T3 Web；在 `vue.config.js`、`default.conf` 及非 Docker 部署脚本补充代理规则（含 WebSocket `Upgrade`）。
- **解决 30 分钟空闲登出**：在 `perceptor-web` `App.vue` 中，当用户位于 `/ai-workspace` 路由且通过心跳/焦点或可信同源 `postMessage` 确认 iframe 活跃时刷新 `lastActivityTime`（避免误踢，同时保留离开页面后的空闲安全登出）。
- **`t3code`**：在 `apps/server/src/http.ts` 中保持默认 `Content-Security-Policy: frame-ancestors 'none'` 与 `X-Frame-Options: DENY` 不变；仅当管理员显式配置环境变量 `WF_FRAME_ANCESTORS`（受控来源白名单，如 `https://pitp.example.internal` 或本地联调 `http://localhost:8080`）时，将 `Content-Security-Policy` 设为 `frame-ancestors 'self' <whitelist>` 并移除冲突的 `X-Frame-Options: DENY`（禁止配置 `*`）。

### 决策 2：认证边界回归「PITP 登录 + T3 原生配对」，收敛白域首页

- 在 PITP iframe 场景下，不把独立 `WhitefieldLoginPage` 作为主入口，由 PITP 管理用户登录、T3 原生配对管理本地执行环境授权（`WhitefieldLoginPage` 仅在非 iframe 独立部署显式开启时作为可选兜底，不干扰原生配对）。
- 改造 `WhitefieldHome.tsx`：
  1. 顶部徽章接 T3 原生环境真实连接状态（不以 `window.location.hostname` 硬编码“本机运行”）；
  2. 移除顶部误导性的「退出登录」按钮（在 iframe 内绝不能误触发登出或让用户以为退出 PITP），改为按需显示「连接/配对环境」或「断开执行环境」；
  3. 仅在原生 `workflowsEnabled` 开启且流程可用时展示「持久化流程」入口，否则隐藏；
  4. 侧栏增加「白域工作台」返回入口；
  5. `threadSceneStore.ts` 按 `environmentId` 隔离存储并随环境切换清空旧视图状态；
  6. `ReportArchiveService.ts` 与 `WhitefieldReportsSection.tsx` 补齐 `environmentId`、`sha256` 去重（内容变更保留新版本不覆盖历史证据）及点击报告跳回关联会话。
- 更新 `deploy/policy.json`：增加 `limits.maxRuntimeMode: "approval-required"` 与 `settings.defaultRuntimeMode: { "locked": true, "value": "approval-required" }`，并用 `t3 policy check` 验证。

### 决策 3：`perceptor-server` 配置与短期凭证分发采用独立安全链路（双库兼容）

- **新增最小表 `ai_client_config_version`**（同时提供 PostgreSQL 与 MySQL/OceanBase Liquibase 迁移脚本）：仅存 `id, version, schema_version, min_client_version, manifest_json, artifact_files_json, sha256, status, published_by, published_at, created_at, updated_at`，不存任何明文长期 API Key，不新建用户/项目表。
- **接口契约**（沿用 `perceptor-server` 的 `ResultHolder` 或按客户端同步脚本需要处理 ETag）：
  - `GET /api/ai/client/config`：支持 `If-None-Match` / `ETag`，按当前已认证用户权限返回可用 Provider、文件清单、SHA-256 与 Skills 版本；
  - `GET /api/ai/client/config/files/{fileId}`：仅按白名单 `fileId` 返回对应受控配置文本（禁止任意路径参数）；
  - `POST /api/ai/client/model-credential`：复用企业模型网关接口或受控服务端环境变量签发/转发短期凭证，并显式调用 `OperatingLogService.create(...)` 写审计日志（脱敏，严禁记录凭证原文）。
- **Shiro 与权限安全**：
  - 在 `ShiroConfig.java` 中为 `/api/ai/client/**` 在 `"/**"` 之前配置显式链（允许 `user_key` 签名或有效 Shiro 会话，拒绝匿名访问），同步修复 `LocalRealm` 对 `ApiKeyFilter` 登录的兼容性，确保 `run.mode=local` 下 API Key 认证真实生效；
  - 权限校验全部在 Service 层显式检查用户状态与管理员/授权角色（绝不依赖 `LocalRealm` 中恒真的 `@RequiresPermissions`）；
  - 严禁读取或复用 `anon` 暴露的 `atp_dict_detail` 存储企业模型凭证（并建议后续单独收敛 `/globalconfig/dictdetail/map` 对敏感字典的匿名访问）。

### 决策 4：保留并复用现有 8 个 `wf-*` Skills，补齐客户端同步与自检脚本

- 遵循 V4.0 §3.5 明确原则，继续以当前已验证的 8 个 `wf-*` Skills 为唯一权威源码（不另造第二套平行目录），并在 `scenes.ts` 中清晰展示各分析子场景映射。
- 在 `deploy/local/` 补齐 `check-env.ps1`/`check-env.sh` 与 `sync-config.ps1`/`sync-config.sh`（认证请求 PITP `/api/ai/client/config`、校验 SHA-256、临时目录暂存并原子切换专用 Claude/Codex/Policy 配置、失败保留最后有效版本）。

---

## 3. 风险与后续验证门禁

1. **浏览器直连门禁（阶段 0.4）**：待真实企业 HTTPS 域名与 Windows Edge/Chrome 策略下验证 iframe + WSS/本地配对 + PNA 权限；若企业策略明确阻断浏览器直连本机回环，则另写 ADR-002 评估内网最小受控中继，不默认走公网官方中继。
2. **模型网关兼容门禁（阶段 0.5）**：需实测企业内网网关同时支持 Claude Messages 与 Codex Responses 协议（含流式工具调用与多轮上下文），未实测前不得标记为「已验证」。
3. **本机构建环境限制**：当前开发机 PATH 中未安装 `mvn` 且 Java 为 17（`perceptor-server` 要求 Java 21），后端编译与测试执行需在配置 JDK 21 + Maven 环境后补齐实跑证据。

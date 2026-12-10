# 白域（Whitefield）本机安装与外部平台入口接入指南

## 架构说明

每位研发/测试人员在**自己电脑上安装并运行白域后台服务**（仅绑定 `127.0.0.1:18773`，不对外开放端口），公司现有平台放置统一入口按钮，点击后直接打开用户本机白域页面：

- **彻底零冲突**：项目仓库、Git Worktree、单元测试监听端口、会话记录、归档报告与 CPU/内存资源 100% 在各自本机隔离。
- **开箱即用**：开机自动启动本机后台服务；通过外部平台入口跳转时自动识别本机回环模式（`WF_LOCAL_MODE=true`），无需反复输入配对码或密码。
- **带参直达 + 一键返回**：外部平台可通过 URL 参数预选场景、预填文档/代码路径，并在白域工作台顶部显示「返回来源平台」按钮。

---

## 一、本机一键安装（员工电脑，仅需一次）

### macOS / Linux

在仓库根目录执行：

```bash
./deploy/local/install.sh
```

可选参数：

```bash
# 指定公司统一环境变量文件（模型网关、企业 MCP 等）或自定义端口
./deploy/local/install.sh --env-file ./deploy/whitefield.env --port 18773

# 仅生成启动脚本，不注册开机自启（适合临时体验）
./deploy/local/install.sh --no-service
```

卸载后台服务（默认保留 `~/.whitefield` 数据；加 `--purge` 彻底清理）：

```bash
./deploy/local/uninstall.sh
```

### Windows（PowerShell）

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\local\install.ps1
```

卸载后台服务：

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\local\uninstall.ps1
```

安装完成后，白域服务将常驻运行在：

- 页面地址：`http://127.0.0.1:18773/`
- 健康探测：`http://127.0.0.1:18773/api/whitefield/health`
- 配置文件：`~/.whitefield/whitefield.env`（Windows：`%USERPROFILE%\.whitefield\whitefield.env`）

---

## 二、在外部公司平台放置入口

### 方式 1：引入轻量 SDK（推荐）

将 [`whitefield-launcher.js`](./whitefield-launcher.js) 放入外部平台静态资源目录，在入口页面引入：

```html
<script src="/static/whitefield-launcher.js"></script>
<script>
  // 1. 探测用户本机是否已安装并启动白域（已兼容 Chrome Private Network Access 预检）
  WhitefieldLauncher.probeWhitefieldLocal().then((res) => {
    if (res.running) {
      console.log("本机白域已就绪:", res.version);
    } else {
      console.log("未检测到本机白域，可引导用户安装");
    }
  });

  // 2. 点击按钮打开本机白域（可直达指定场景并预填表单参数）
  function openUnitTest(filePath) {
    WhitefieldLauncher.openWhitefield({
      scene: "unit-test",
      params: { target: filePath },
      portalName: "研发测试门户",
      returnUrl: window.location.href,
      onNotRunning: () => {
        alert("未检测到本机白域服务，请先下载并运行白域本机安装脚本。");
      },
    });
  }
</script>
```

### 方式 2：直接放置超链接

外部平台也可以直接放普通链接（建议 `target="_blank" rel="noopener noreferrer"`）：

| 场景         | 跳转链接示例                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| 白域首页     | `http://127.0.0.1:18773/?portalName=测试平台&returnUrl=https%3A%2F%2Fportal.corp.example.com`          |
| 详细设计评审 | `http://127.0.0.1:18773/?scene=design-review&doc=docs/order.md&reqId=REQ-001&returnUrl=...`            |
| AI 代码分析  | `http://127.0.0.1:18773/?scene=code-analysis&skill=wf-api-call-chain&target=POST+%2Fapi%2Forders`      |
| AI 单元测试  | `http://127.0.0.1:18773/?scene=unit-test&target=src/order/reconcile.ts&framework=Vitest&returnUrl=...` |

> **安全说明**：
>
> - 本机免密进入（`POST /api/whitefield/auth/local`）仅在服务端严格绑定回环地址（`127.0.0.1` / `localhost`）且显式启用 `WF_LOCAL_MODE=true` 时生效，并校验 `Sec-Fetch-Site` 与同源 `Origin`，防止恶意跨站页面触发；
> - 外部平台跨域探测仅开放无敏感信息的只读接口 `/api/whitefield/health`，可通过 `WF_PORTAL_ALLOWED_ORIGINS=https://portal.corp.example.com` 进一步收紧允许探测的平台域名；
> - 页面仍保持 `X-Frame-Options: DENY` 与 `Content-Security-Policy: frame-ancestors 'none'`，建议通过新标签页打开，不建议 `<iframe>` 嵌套。

---

## 三、本地预览外部平台入口 Demo

可直接用浏览器打开 [`portal-entry.html`](./portal-entry.html)（或用任意静态服务器托管，例如 `python3 -m http.server 8090 -d deploy/local` 后访问 `http://127.0.0.1:8090/portal-entry.html`），体验完整的「状态探测 → 带参直达本机白域 → 一键返回来源平台」全流程。

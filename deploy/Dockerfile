# syntax=docker/dockerfile:1.7
# 白域 Web 平台（方案 A：每人一个隔离容器环境）
# 构建上下文为 t3code 仓库根目录：
#   docker build -f deploy/Dockerfile -t whitefield-web:latest .

FROM node:24-bookworm-slim AS builder
WORKDIR /src

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

# 安装 Vite+ 与 pnpm
RUN curl -fsSL https://vite.plus | bash
ENV PATH="/root/.local/share/vite-plus/bin:/root/.local/bin:${PATH}"

COPY . .
RUN vp i --frozen-lockfile \
    && vp run --filter @t3tools/web build \
    && vp run --filter t3 build:bundle

FROM node:24-bookworm-slim AS runtime
WORKDIR /opt/whitefield

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git ripgrep openssh-client tini \
    && rm -rf /var/lib/apt/lists/*

# 预装 Claude Code 与 Codex CLI（供 Agent 引擎驱动调用）
RUN npm install -g @anthropic-ai/claude-code @openai/codex \
    && npm cache clean --force

# 非 root 运行用户（满足每人一环境隔离与 managed policy 权限要求）
RUN useradd --create-home --shell /bin/bash --uid 10001 whitefield \
    && mkdir -p /data/whitefield /workspace /etc/t3code \
    && chown -R whitefield:whitefield /data/whitefield /workspace

# 拷贝服务端与前端静态构建产物
COPY --from=builder /src/apps/server/dist /opt/whitefield/server/dist
COPY --from=builder /src/apps/server/package.json /opt/whitefield/server/package.json
COPY --from=builder /src/apps/web/dist /opt/whitefield/web/dist
COPY --from=builder /src/enterprise-skills /opt/whitefield/enterprise-skills
COPY --from=builder /src/enterprise-workflows /opt/whitefield/enterprise-workflows

# 管理员策略必须由 root 拥有、非运行用户不可写
COPY deploy/policy.json /etc/t3code/policy.json
RUN chmod 0644 /etc/t3code/policy.json && chown root:root /etc/t3code/policy.json

ENV NODE_ENV=production \
    HOME=/home/whitefield \
    T3CODE_HOME=/data/whitefield \
    WF_SKILLS_SOURCE_DIR=/opt/whitefield/enterprise-skills \
    WF_WORKFLOWS_SOURCE_DIR=/opt/whitefield/enterprise-workflows

USER whitefield
WORKDIR /workspace
EXPOSE 3773

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "/opt/whitefield/server/dist/bin.mjs", "serve", "--host", "0.0.0.0", "--port", "3773", "--base-dir", "/data/whitefield"]

FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PIXELOOP_DATA=/data/pixeloop \
    PIXELOOP_CHROMIUM=/usr/bin/chromium \
    PIXELOOP_GL=swiftshader \
    PIXELOOP_BIND_HOST=0.0.0.0

RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium \
      ffmpeg \
      python3 \
      python3-numpy \
      python3-pil \
      zip \
      fonts-noto-cjk \
      fonts-dejavu-core \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json LICENSE NOTICE.md SECURITY.md README.md README.zh-CN.md SKILL.md ./
COPY bin/pixeloop-cli.mjs ./bin/
COPY runtime/*.mjs runtime/*.py runtime/*.m runtime/template-examples.json ./runtime/
COPY client/desktop.js ./client/
COPY web/*.html web/*.css web/*.js ./web/

RUN useradd -m -u 10001 pixeloop && mkdir -p /data/pixeloop && chown -R pixeloop:pixeloop /data/pixeloop /app
USER pixeloop

VOLUME ["/data/pixeloop"]
EXPOSE 3456

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3456/health', {signal: AbortSignal.timeout(4000)}).then(async r => { process.exitCode = r.ok && (await r.json()).ok === true ? 0 : 1; }).catch(() => { process.exitCode = 1; })"]

# Default MCP entry requires PIXELOOP_MCP_TOKEN because it binds outside container loopback.
CMD ["node", "bin/pixeloop-cli.mjs", "mcp", "--http", "3456"]

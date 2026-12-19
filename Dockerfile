# Multi-stage production Docker image for Diary 2027 Studio (Hosted Multi-User Mode).
# Supports both linux/amd64 and linux/arm64; runs non-root with LLM features strictly disabled.

FROM oven/bun:1-slim AS builder
WORKDIR /src
COPY web ./web
COPY config ./config
COPY scripts ./scripts
RUN bun build --compile web/cli.ts --outfile /out/cf-diary

FROM debian:bookworm-slim AS runtime
ARG TARGETARCH
ARG TYPST_VERSION=0.15.1

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      poppler-utils \
      xz-utils \
    && rm -rf /var/lib/apt/lists/* \
    && ARCH="${TARGETARCH:-$(dpkg --print-architecture)}" \
    && case "${ARCH}" in \
         amd64) TYPST_ARCH="x86_64-unknown-linux-musl" ;; \
         arm64) TYPST_ARCH="aarch64-unknown-linux-musl" ;; \
         *) echo "Unsupported arch: ${ARCH}" && exit 1 ;; \
       esac \
    && curl -fsSL "https://github.com/typst/typst/releases/download/v${TYPST_VERSION}/typst-${TYPST_ARCH}.tar.xz" \
       | tar -xJ --strip-components=1 -C /usr/local/bin "typst-${TYPST_ARCH}/typst" \
    && chmod 0755 /usr/local/bin/typst \
    && typst --version \
    && pdftoppm -v

# Create unprivileged user and writable cache/tmp directory
RUN groupadd -g 10001 diary \
    && useradd -u 10001 -g 10001 -m -s /usr/sbin/nologin diary \
    && mkdir -p /app/config /var/cache/cf-diary \
    && chown -R diary:diary /var/cache/cf-diary

# Copy compiled binary and immutable runtime assets (templates, fonts, web UI)
COPY --from=builder /out/cf-diary /usr/local/bin/cf-diary
COPY assets/fonts /app/assets/fonts
COPY crafted /app/crafted
COPY lib /app/lib
COPY pages /app/pages
COPY profiles /app/profiles
COPY config/2027.yaml /app/config/2027.yaml
COPY planner.typ /app/planner.typ
COPY web/public /app/web/public
COPY LICENSE /app/LICENSE

ENV CF_DIARY_APP_ROOT=/app \
    CF_DIARY_HOME=/var/cache/cf-diary \
    CF_DIARY_HOSTED=1 \
    HOST=0.0.0.0 \
    PORT=4270 \
    CF_DIARY_BUILD_CONCURRENCY=2 \
    CF_DIARY_PREVIEW_CONCURRENCY=4 \
    CF_DIARY_QUEUE_MAX=50 \
    CF_DIARY_RATE_LIMIT_BUILDS=5 \
    CF_DIARY_RATE_LIMIT_WINDOW_SEC=600 \
    CF_DIARY_RATE_LIMIT_PREVIEWS=60 \
    CF_DIARY_BUILD_TTL_MIN=30 \
    CF_DIARY_PREVIEW_CACHE_MAX_MB=256 \
    CF_DIARY_PREVIEW_CACHE_ENTRIES=1500 \
    CF_DIARY_TRUST_PROXY=0

USER diary
WORKDIR /app
EXPOSE 4270

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/cf-diary"]
CMD ["studio", "--hosted"]

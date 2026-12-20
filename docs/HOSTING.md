# Diary 2027 Studio - Docker & Self-Hosting Guide

Complete guide for hosting `cf-diary` as a multi-user web service using Docker and GitHub Container Registry (`ghcr.io/codingfragments/diary`), with browser-only user storage, a bounded PDF build waitlist queue, per-IP rate limiting, and heavy preview caching.

---

## 1. Architecture in Hosted Mode (`--hosted` / `CF_DIARY_HOSTED=1`)

- **Browser-only user state**: Named configs and custom/edited device profiles are stored exclusively in the visitor's browser (`localStorage`), and PDF build/download history (including cached PDF blobs) is stored in `IndexedDB`. The container stores zero user configs or personal data.
- **No LLM or server mutations**: LLM Page Studio, graphical annotations, crafted page generation, feedback writes, private template overrides, and global build listings are hidden in the UI and blocked (`403`) on the API. Combining `--hosted` and `--enable-llm` is rejected at startup.
- **Capability-token isolation**: Every queued build receives a random 256-bit token (`?token=...`). Visitors can only stream SSE events, cancel, or download artifacts belonging to their own build. Ephemeral build files are automatically deleted after `CF_DIARY_BUILD_TTL_MIN` minutes.
- **Bounded build queue & live waitlist**: Concurrent full PDF builds are capped by `CF_DIARY_BUILD_CONCURRENCY`. Additional users wait in a FIFO queue (up to `CF_DIARY_QUEUE_MAX`) and see live SSE updates with their exact queue position (`Position #3 of 7`), active worker count, and estimated wait time.
- **Heavy preview caching**: Previews are cached by content-addressed SHA-256 keys (hashing only the config slice relevant to each `pageType`) across L1 memory LRU + L2 disk cache with singleflight request coalescing (concurrent identical previews compile only once) and HTTP `ETag` (`304`) support.

---

## 2. Hosting with the Prebuilt GHCR Image (Recommended)

Every `v*` release automatically publishes a multi-arch (`linux/amd64` + `linux/arm64`) image to GitHub Container Registry:

- `ghcr.io/codingfragments/diary:latest`
- `ghcr.io/codingfragments/diary:v0.2.1` (pinned release tag)

### Option A: Docker Compose (Zero Repo Clone Needed)

Save `docker-compose.yml` on your server (the repo's `docker-compose.yml` uses `ghcr.io/codingfragments/diary:latest` out of the box):

```yaml
services:
  diary-studio:
    image: ghcr.io/codingfragments/diary:latest
    ports:
      - "4270:4270"
    environment:
      CF_DIARY_HOSTED: "1"
      CF_DIARY_BUILD_CONCURRENCY: "2"
      CF_DIARY_PREVIEW_CONCURRENCY: "4"
      CF_DIARY_QUEUE_MAX: "50"
      CF_DIARY_RATE_LIMIT_BUILDS: "5"
      CF_DIARY_RATE_LIMIT_WINDOW_SEC: "600"
      CF_DIARY_RATE_LIMIT_PREVIEWS: "60"
      CF_DIARY_BUILD_TTL_MIN: "30"
      CF_DIARY_PREVIEW_CACHE_MAX_MB: "256"
      CF_DIARY_TRUST_PROXY: "1"
    volumes:
      - diary_cache:/var/cache/cf-diary
    restart: unless-stopped

volumes:
  diary_cache:
```

Start, inspect health, and upgrade to newer releases (fish shell):

```fish
docker compose up -d
curl -s http://127.0.0.1:4270/healthz
```

Upgrade to the latest published image:

```fish
docker compose pull && docker compose up -d
```

Stop the service:

```fish
docker compose down
```

### Option B: Single `docker run` Command

```fish
docker run -d --name cf-diary \
  -p 4270:4270 \
  -e CF_DIARY_BUILD_CONCURRENCY=2 \
  -e CF_DIARY_PREVIEW_CONCURRENCY=4 \
  -e CF_DIARY_QUEUE_MAX=50 \
  -e CF_DIARY_RATE_LIMIT_BUILDS=5 \
  -e CF_DIARY_RATE_LIMIT_WINDOW_SEC=600 \
  -e CF_DIARY_BUILD_TTL_MIN=30 \
  -e CF_DIARY_PREVIEW_CACHE_MAX_MB=256 \
  -e CF_DIARY_TRUST_PROXY=1 \
  -v cf_diary_cache:/var/cache/cf-diary \
  --restart unless-stopped \
  ghcr.io/codingfragments/diary:latest
```

### Option C: Building Locally from Source (`just` Recipes)

```fish
just docker-build                  # builds cf-diary-hosted:latest locally
just docker-run                    # runs on http://127.0.0.1:4270 (concurrency=2)
just docker-push v0.2.1            # builds and pushes ghcr.io/codingfragments/diary:v0.2.1
just studio-hosted                 # runs hosted mode directly via Bun without Docker
```

---

## 3. Environment Variables Reference

| Environment Variable | Default | Description |
|---|---|---|
| `CF_DIARY_HOSTED` | `0` (`1` in Docker) | Enables hosted multi-user mode |
| `HOST` | `0.0.0.0` (hosted) | Bind address |
| `PORT` | `4270` | HTTP listen port |
| `CF_DIARY_BUILD_CONCURRENCY` | `2` (`1..16`) | Maximum parallel Typst PDF builds |
| `CF_DIARY_PREVIEW_CONCURRENCY` | `4` (`1..32`) | Maximum parallel single-page preview renders (isolated from builds) |
| `CF_DIARY_QUEUE_MAX` | `50` (`1..500`) | Maximum waiting jobs before returning `503` |
| `CF_DIARY_RATE_LIMIT_BUILDS` | `5` | Max builds per IP within the rate-limit window |
| `CF_DIARY_RATE_LIMIT_WINDOW_SEC` | `600` (10 min) | Sliding window duration in seconds for build rate limiting |
| `CF_DIARY_RATE_LIMIT_PREVIEWS` | `60` | Max preview requests per minute per IP |
| `CF_DIARY_BUILD_TTL_MIN` | `30` | Minutes before ephemeral server build artifacts expire and are deleted |
| `CF_DIARY_PREVIEW_CACHE_MAX_MB` | `256` | Memory LRU cap in MB for cached preview PNGs |
| `CF_DIARY_PREVIEW_CACHE_ENTRIES` | `1500` | Maximum cached preview entries in memory LRU |
| `CF_DIARY_TRUST_PROXY` | `0` | Set to `1` behind Caddy/Nginx/Cloudflare to read `CF-Connecting-IP` / `X-Forwarded-For` |

---

## 4. Reverse Proxy Setup (HTTPS & Live SSE Streaming)

Always set `CF_DIARY_TRUST_PROXY=1` behind a reverse proxy so per-IP rate limiting and the 1-active-build-per-IP fairness rule apply to each visitor rather than the proxy IP.

### Caddy (Automatic HTTPS + Native SSE)

```caddyfile
diary.example.com {
    reverse_proxy 127.0.0.1:4270
}
```

### Nginx (Disable Buffering for SSE Waitlist & Progress)

```nginx
server {
    listen 443 ssl http2;
    server_name diary.example.com;

    location /api/runs/ {
        proxy_pass http://127.0.0.1:4270;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 300s;
    }

    location / {
        proxy_pass http://127.0.0.1:4270;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

---

## 5. Sizing, Caching & Monitoring

- **Sizing**: Each full 569-page Typst build peaks at ~150-250 MB RAM for ~3-5 seconds. A **2 vCPU / 1 GB RAM** server comfortably handles `CF_DIARY_BUILD_CONCURRENCY=2` and `CF_DIARY_PREVIEW_CONCURRENCY=4`. Scale `CF_DIARY_BUILD_CONCURRENCY` roughly 1 worker per vCPU.
- **Persistent Preview Cache Volume**: Mount `/var/cache/cf-diary` to a Docker volume (`diary_cache`) so L2 disk preview caches survive container restarts while ephemeral builds continue to expire automatically after `CF_DIARY_BUILD_TTL_MIN`.
- **Health & Metrics**: Poll `GET /healthz` (also wired into Docker `HEALTHCHECK`) for live JSON stats:
  - `queue`: `activeWorkers`, `maxWorkers`, `queueLength`, `maxQueueLength`, rolling `avgDurationMs`
  - `previews`: `active`, `max`, `waiting`
  - `cache`: `hits`, `misses`, `coalesced`, `memEntries`, `memBytes`, `maxBytes`
- **Public Package Visibility on GHCR**: After the first release push, if you want anonymous `docker pull ghcr.io/codingfragments/diary:latest` without logging in, set the `diary` package visibility to **Public** once in GitHub -> Packages -> `diary` -> Package settings.

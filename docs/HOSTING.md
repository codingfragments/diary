# Diary 2027 Studio - Hosted Multi-User Docker Mode

Guide for deploying `cf-diary` as a multi-user web service using Docker, with browser-only user storage, a bounded PDF build waitlist queue, per-IP rate limiting, and heavy preview caching.

---

## 1. What Changes in Hosted Mode (`--hosted` / `CF_DIARY_HOSTED=1`)

- **Browser-only user state**: Named configs and custom/edited device profiles are stored exclusively in the visitor's Chrome `localStorage`, and PDF build/download history (including cached PDF blobs) is stored in `IndexedDB`. The server stores zero user configs or personal data.
- **No LLM or server mutations**: LLM Page Studio, graphical annotations, crafted page generation, feedback writes, private template overrides, and global build listings are hidden in the UI and blocked (`403`) on the API. Starting with `--hosted --enable-llm` is rejected at startup.
- **Capability-token isolation**: Every queued build gets a random 256-bit download token (`?token=...`). Users can only stream SSE events, cancel, or download artifacts belonging to their own run. Ephemeral build files are automatically reaped after `CF_DIARY_BUILD_TTL_MIN` minutes.
- **Bounded build queue & live waitlist**: Multiple users can request full PDF builds concurrently up to `CF_DIARY_BUILD_CONCURRENCY`. Additional users wait in a FIFO queue (up to `CF_DIARY_QUEUE_MAX`) and receive live SSE updates with their exact queue position (`#3 of 7`), active worker count, and estimated wait time.
- **Heavy preview caching**: Previews are cached by content-addressed SHA-256 keys (normalizing only the config fields relevant to each page type) across L1 memory LRU + L2 disk cache with singleflight request coalescing (concurrent identical requests compile only once) and HTTP `ETag` (`304`) support.

---

## 2. Quick Start with Docker

### Using the Prebuilt Image from GHCR (Automated on Every Release)

Every `v*` release automatically publishes a multi-arch (`linux/amd64` + `linux/arm64`) image to GitHub Container Registry:

```fish
docker run -d --name cf-diary \
  -p 4270:4270 \
  -e CF_DIARY_BUILD_CONCURRENCY=2 \
  -e CF_DIARY_PREVIEW_CONCURRENCY=4 \
  -e CF_DIARY_QUEUE_MAX=50 \
  ghcr.io/codingfragments/diary:latest
```

Pin to a specific release tag (for example `ghcr.io/codingfragments/diary:v0.2.1`).

### Using `just` Recipes (Local Build & Manual Push)

```fish
just docker-build                  # builds cf-diary-hosted:latest
just docker-run                    # runs on http://127.0.0.1:4270 (concurrency=2)
just docker-push v0.2.1            # builds and pushes ghcr.io/codingfragments/diary:v0.2.1
```

Custom port or worker concurrency:

```fish
just docker-build cf-diary-hosted:v0.2.1
just docker-run 8080 4 cf-diary-hosted:v0.2.1
```

### Using Docker Compose

```fish
docker compose up --build -d
```

Open `http://127.0.0.1:4270` and check health at `http://127.0.0.1:4270/healthz`. Stop with `docker compose down`.

### Using `docker build` & `docker run`

```fish
docker build -t cf-diary-hosted .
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
  cf-diary-hosted
```

Inspect logs and health:

```fish
docker logs -f cf-diary
curl -s http://127.0.0.1:4270/healthz
```

### Running Hosted Mode Locally Without Docker

```fish
just studio-hosted                 # or: bun run web/cli.ts studio --hosted --port 4270 --build-concurrency 2
```

---

## 3. Configuration Environment Variables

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

## 4. Sizing & Reverse Proxy Notes

- **Sizing**: Each full 569-page Typst build peaks at ~150-250 MB RAM for ~3-5 seconds. A **2 vCPU / 1 GB RAM** container comfortably runs `CF_DIARY_BUILD_CONCURRENCY=2` and `CF_DIARY_PREVIEW_CONCURRENCY=4`. Scale `CF_DIARY_BUILD_CONCURRENCY` roughly 1 worker per vCPU.
- **Reverse Proxy (SSE)**: Disable response buffering for `/api/runs/*/events` (for example `proxy_buffering off;` in Nginx) so live queue waitlist updates and progress bars stream smoothly.
- **Health Endpoint**: `GET /healthz` returns HTTP `200` with live JSON stats for `queue`, `previews`, and `cache` (hits, misses, coalesced count).

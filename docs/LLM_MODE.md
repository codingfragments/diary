# Diary 2027 Studio - LLM Mode Deep Dive

Detailed reference for enabling, authenticating, configuring, and safely operating the embedded LLM design studio in `cf-diary`.

For general Diary Studio usage see [`docs/MANUAL.md`](MANUAL.md). For step-by-step walkthroughs see Lessons 7 and 8 of [`docs/TUTORIAL.md`](TUTORIAL.md).

---

## 1. Offline Mode vs. LLM Mode

By default, `cf-diary studio` starts in **Offline Inbox Mode** (`--disable-llm`):

- No external network calls or model invocations occur.
- Requests submitted in Tab 4 (**LLM Page Studio**) and visual markups saved from **Annotate & Adjust** are written locally as Markdown + JSON + composite PNGs under `~/.local/cf-diary/requests/` and `~/.local/cf-diary/annotations/`.
- All crafting buttons (`.llm-only`) are hidden in the UI, and LLM execution/crafting endpoints (`/api/requests/:id/run`, `/api/crafted/craft`, `/api/crafted/:slug/refine`) return HTTP `403`.

Passing `--enable-llm` unlocks **Live LLM Mode**:

```fish
cf-diary studio --enable-llm
```

In Live LLM Mode you can:
1. Run Vision LLM edits directly from **Annotate & Adjust** (producing versioned private templates `v1`, `v2`, `v3`).
2. Craft brand-new pages and layout alternatives (Week, Month, Notes, Workday, Weekend, Templates, Diary, Yearly, Quarterly, Monthly, Weekly) inside `~/.local/cf-diary/crafted/`.
3. Execute individual or queued (`Run All Pending`) page change requests with Before/After zoomable previews, Accept, and Revert.

---

## 2. Runner Backends and Dependencies

Diary Studio supports two independent LLM runner backends (`web/llm-runner.ts`). Pick whichever matches your local environment and model provider.

### Backend 1: Bare Headless `pi` (`--llm-mode pi`, default)

Uses the local `pi` coding agent binary as a sandboxed subprocess.

- **Dependencies required**:
  1. `pi` installed and available on `PATH` (check with `cf-diary doctor` or `pi --version`).
  2. Valid model provider or AI Gateway authentication already configured in `pi` (for example via `pi` login or configured provider credentials).
  3. Standard `cf-diary` build tools (`typst`, `pdftoppm`).
- **How `pi` is invoked**:
  Diary Studio always launches `pi` in strict isolated headless mode:
  ```text
  pi --no-extensions --no-mcp --no-skills --no-session --mode json --thinking <level> [--model <model>] -p <prompt>
  ```
  No user extensions, MCP servers, skills, or persistent sessions are loaded, keeping execution deterministic and fast.
- **Model discovery**: When Studio loads in `pi` mode, the server runs `pi --no-extensions --no-mcp --no-skills --no-session --list-models` to populate the model autocomplete dropdown in Tab 4.
- **Launch example**:
  ```fish
  cf-diary studio --enable-llm --llm-mode pi --llm-thinking low
  ```
  Or with an explicit model:
  ```fish
  cf-diary studio --enable-llm --llm-mode pi --llm-model openai/gpt-5.4 --llm-thinking medium
  ```

### Backend 2: Direct OpenAI-Compatible HTTP (`--llm-mode gateway`)

Calls any OpenAI-compatible `/chat/completions` HTTP API directly from `cf-diary` using a built-in tool-calling loop. **Does not require `pi` on `PATH`.**

- **Dependencies required**:
  1. Network access to an OpenAI-compatible `/v1/chat/completions` endpoint that supports function/tool calling. Works with:
     - OpenAI (`https://api.openai.com/v1`)
     - Datadog AI Gateway (`https://ai-gateway.us1.ddbuild.io/v1`, default gateway URL)
     - OpenRouter, LiteLLM proxy, Azure OpenAI-compatible gateways, or local tool-calling servers (Ollama/vLLM with OpenAI compatibility)
  2. An API key exported in the environment variable named by `--llm-api-key-env` (default: `OPENAI_API_KEY`).
  3. An explicit `--llm-model` value (required in `gateway` mode).
- **Security of API keys**: API keys are read strictly from `process.env[apiKeyEnv]` at runtime and are **never** written to `llm-config.json` or sent back to the browser. The UI only displays a boolean status (`OPENAI_API_KEY: set` or `unset`).
- **Built-in tool-calling loop (`maxTurns = 10`)**:
  The runner exposes 5 tightly scoped tools to the model:
  - `list_files(dir)`: lists `pages`, `lib`, `profiles`, or `crafted/items`.
  - `read_file(path)`: reads files inside allowed editable roots.
  - `edit_file(path, old_text, new_text)`: exact unique substring replacement.
  - `write_file(path, content)`: writes full contents to an allowed file.
  - `compile_typst()`: compiles `mode=sampler` with `rmpro` inside the workspace to verify syntax.
  All file paths are checked against a strict root allowlist (`pages/`, `lib/`, `profiles/`, `crafted/items/`, `config/2027.yaml`, `planner.typ`) with path-traversal rejection.
- **Launch examples (fish)**:
  Using OpenAI directly:
  ```fish
  set -x OPENAI_API_KEY "sk-..."
  cf-diary studio --enable-llm \
    --llm-mode gateway \
    --llm-gateway https://api.openai.com/v1 \
    --llm-model gpt-4.1
  ```
  Using a custom gateway and custom env var name:
  ```fish
  set -x MY_GATEWAY_KEY "token-..."
  cf-diary studio --enable-llm \
    --llm-mode gateway \
    --llm-gateway https://ai-gateway.us1.ddbuild.io/v1 \
    --llm-api-key-env MY_GATEWAY_KEY \
    --llm-model openai/gpt-5.4
  ```

---

## 3. Complete Options and Configuration Precedence

### CLI Flags

| Flag | Default | Valid Values | Notes |
|---|---|---|---|
| `--enable-llm` | `false` | boolean flag | Enables LLM execution and crafting UI/API |
| `--disable-llm` | `true` | boolean flag | Forces offline inbox mode |
| `--llm-mode <mode>` | `pi` | `pi`, `gateway` | Selects runner backend |
| `--llm-model <id>` | `""` (`pi` default) | max 160 chars | Required when `--llm-mode gateway` |
| `--llm-thinking <lvl>` | `low` | `off`, `minimal`, `low`, `medium`, `high` | Passed to `pi --thinking` (ignored in `gateway` mode) |
| `--llm-gateway <url>` | `https://ai-gateway.us1.ddbuild.io/v1` | `http://` or `https://` URL | Base URL; `/chat/completions` is appended automatically |
| `--llm-api-key-env <VAR>` | `OPENAI_API_KEY` | `^[A-Z_][A-Z0-9_]{0,63}$` | Name of env var holding bearer token |
| `--llm-timeout-ms <ms>` | `300000` (5 min) | integer `10000..900000` | Kills subprocess / aborts HTTP fetch on timeout |

### Environment Variables

| Env Var | Equivalent Flag | Purpose |
|---|---|---|
| `CF_DIARY_LLM_MODEL` | `--llm-model` | Default model ID |
| `CF_DIARY_LLM_GATEWAY` | `--llm-gateway` | Default OpenAI-compatible gateway URL |
| `CF_DIARY_LLM_API_KEY_ENV` | `--llm-api-key-env` | Default env var name for gateway API key |
| `OPENAI_API_KEY` (or custom) | none | Holds the actual secret bearer token (never persisted to disk) |

### Configuration Precedence

1. **Explicit CLI flags** (`--llm-mode`, `--llm-model`, `--llm-thinking`, `--llm-gateway`, `--llm-api-key-env`, `--llm-timeout-ms`) override everything for the current server launch.
2. **Persisted Studio UI config** (`~/.local/cf-diary/llm-config.json`, edited via **Tab 4 -> LLM Runner Configuration -> Save Runner Config**).
3. **Environment variables** (`CF_DIARY_LLM_*`).
4. **Built-in defaults** (`mode=pi`, `thinking=low`, `timeoutMs=300000`).

---

## 4. The 3 LLM Design Workflows in Detail

### Workflow A: Crafting New Pages and Layout Alternatives

Triggered from `+ Craft ...` buttons in **Tab 1** or **Tab 4** (or deep URL `?modal=craft&...`).

1. Studio constructs an ephemeral Typst overlay sandbox (`withTypstOverlay`) seeded with a placeholder `crafted/items/<slug>.typ` and a generated `crafted/registry.typ`.
2. The embedded LLM is instructed to edit **only** `crafted/items/<slug>.typ` implementing one contract:
   - Templates (`cadence: "template"`): `#let render(prof, f) = { ... }`
   - Layout alternatives & calendar/diary pages: `#let render(prof, cfg, ctx) = { ... }`
3. The host (`planner.typ`, `pages/hub.typ`, and built-in page wrappers) renders `page-anchor`, `top-nav`, headers, reciprocal nav pills, and footers automatically, keeping safe zones and semantic labels intact by construction.
4. Before committing anything, Studio verifies `typst compile` on **both `manta` and `rmpro`** inside the overlay sandbox.
5. On success, the file is versioned into `~/.local/cf-diary/crafted/versions/<slug>/vN.typ` and copied to `crafted/items/<slug>.typ`, `manifest.json` is updated, the item is optionally auto-activated in your active YAML config, and a live PNG preview is rendered.
6. On failure or cancellation, `~/.local/cf-diary/crafted/` is untouched.

### Workflow B: Visual Annotations (`Annotate & Adjust`)

Triggered from **Annotate & Adjust** under the Live Typst Preview.

1. Your boxes, arrows, freehand strokes, and numbered pins are normalized from viewport pixels to exact Typst page points (`460.8 x 614.4 pt`) regardless of zoom level.
2. Studio composites an `annotated.png` image and saves the session JSON + prompt text into `~/.local/cf-diary/annotations/` and `~/.local/cf-diary/requests/`.
3. When executed (`Save & Start LLM` or `Run LLM Loop`), the Vision LLM runs inside an ephemeral overlay sandbox (`withTypstOverlay`).
4. Studio diffs every `.typ` file in `pages/`, `lib/`, and `planner.typ` against the pre-run snapshot and saves only changed files as versioned private templates (`v1`, `v2`, `v3`) under `~/.local/cf-diary/templates/`.
5. Before/After PNG previews are rendered and displayed in **Tab 4** (click either image for the zoomable Before/After Lightbox). Roll back any file to `Default` or an older `vN` under **Tab 3 -> Versioned Templates**.

### Workflow C: Direct Text Requests, Batch Queue, and the `(Change)` Typst Diff Popup

Created via **Tab 4 -> Request New Page or Change Existing** (or **Request LLM Change on This Page** from Tab 1).

- Works identically in separated User Data Home mode (`~/.local/cf-diary/`, default for Homebrew) and repo dev mode (`--data-dir .`) - no `--data-dir` flag required.
- Runs inside the same ephemeral `withTypstOverlay` sandbox, persists changes to both built-in overrides (`pages/`, `lib/`, `planner.typ`) AND crafted items (`crafted/items/<slug>.typ`) as explicit `v1`/`v2`/`v3` versions, verifies Typst compilation against the overlay, and supports clean **Revert Files** rollback.
- **Change (`.typ` Diff) Popup**: Every completed LLM run (annotated request, plain-text request, or crafted page craft/refine) stores a unified `.typ` diff (`GET /api/requests/:id/diff`, `GET /api/crafted/:slug/diff`). Click **`Change`** on any request or crafted item card - or optionally enable **Auto-open Change diff** in Tab 4 - to inspect syntax-colored added/removed Typst lines, copy the diff, or jump straight to Before/After visual comparison. Deep-linkable via `?modal=diff&req=<id>&iter=<N>` or `?modal=diff&crafted=<slug>&ver=<N>`.
- Supports sequential batch execution (`Run All Pending`) with workspace locking (`409` conflict guard).

---

## 5. Concurrency, Cancellation, and Streaming

- All LLM runs execute asynchronously and stream real-time progress (`pct`, `stage`, log lines, terminal `done` or `error`) over Server-Sent Events (`/api/runs/:id/events`).
- Clicking **Cancel** calls `POST /api/runs/:id/cancel`, aborts the `AbortController`, terminates the `pi` subprocess or gateway HTTP request cleanly, and releases the workspace lock immediately.

---

## 6. Troubleshooting LLM Mode

| Symptom | Cause | Fix |
|---|---|---|
| Craft buttons are hidden / `403` on craft API | Studio started without `--enable-llm` | Restart with `cf-diary studio --enable-llm` |
| `pi: not found` in `cf-diary doctor` | `pi` CLI not installed on `PATH` | Install `pi`, or switch to `--llm-mode gateway --llm-model <model>` with an API key env var |
| `API key env var ... is unset` in gateway mode | Missing env var in the shell launching Studio | Export the key before running (fish: `set -x OPENAI_API_KEY "..."`) |
| `llm.model is required when llm.mode is 'gateway'` | Gateway mode needs an explicit model ID | Pass `--llm-model <model>` or set `CF_DIARY_LLM_MODEL` |
| `Typst verification failed for 'manta'` during craft | LLM generated invalid Typst syntax or referenced an unavailable color/symbol | Click **Design / Refine** again with clearer instructions, or pick a stronger model / higher `--llm-thinking` |
| Run times out at 300s | Large or complex layout with slow model | Raise timeout via `--llm-timeout-ms 600000` or Tab 4 Runner Config |

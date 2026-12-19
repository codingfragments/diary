# Diary 2027 Studio - User Manual

Complete reference for installing, configuring, customizing, building, and extending your hyperlinked 2027 e-paper planner with `cf-diary` and Diary Studio.

---

## 1. Overview and Core Concepts

`cf-diary` generates a single hyperlinked 2027 planner and diary PDF from declarative YAML configuration and Typst templates.

Core principles:

- **One source, multiple devices**: A single YAML configuration renders per-device PDFs for Supernote Manta, reMarkable Paper Pro, Supernote Nomad, or your own custom device profile. Profiles adjust margins, colors, line weights, and font sizes, while keeping identical page count and page order across devices (`manta == rmpro` parity is verified on every build).
- **Semantic hyperlink graph**: Every link targets a stable Typst label (never a hardcoded page number). From any page you can jump to the Year overview, any Month, any Week, any Day, Projects, Areas, Notes, or Templates.
- **E-paper ergonomics**: Tap targets are at least 7 mm (20 pt). Toolbar, swipe, and palm-rejection safe zones are kept free of links and verified automatically by `scripts/verify_pdf.py`.
- **Separated User Data Home**: Your personal configs, custom device profiles, private template overrides, LLM-crafted pages, annotations, requests, and generated PDFs live in `~/.local/cf-diary/` so upgrading `cf-diary` never overwrites your work.
- **Offline by default, optional LLM design mode**: Diary Studio runs 100% locally and offline by default. Passing `--enable-llm` unlocks the embedded LLM designer (visual page annotation edits, crafting brand-new pages, and crafting layout alternatives).

For full details on LLM runner backends (`pi` vs Direct AI Gateway HTTP), model access dependencies, API keys, configuration precedence, and troubleshooting, see [`docs/LLM_MODE.md`](LLM_MODE.md). For the underlying Typst compilation pipeline, overlay architecture, and quality gates, see [`docs/PIPELINE.md`](PIPELINE.md).

---

## 2. Installation and Upgrades

### Homebrew (macOS arm64 and Linux)

```fish
brew tap codingfragments/tap
brew install cf-diary
```

This installs `cf-diary` along with its required dependencies (`typst` and `poppler`) and bundled OFL fonts (`Poppins` and `Noto Sans Mono`).

Upgrade to the latest release:

```fish
brew update && brew upgrade cf-diary
```

### Prebuilt Archives (GitHub Releases / Mise)

Archives for `macos-arm64`, `linux-arm64`, and `linux-x64` are published on GitHub Releases (`https://github.com/codingfragments/diary/releases`). Each archive contains `bin/cf-diary`, `share/cf-diary/`, and `LICENSE`, plus `SHA256SUMS.txt`.

### From Source (Repository Development)

Requires `bun`, `typst`, `poppler` (`pdftoppm`), `python3`, and optionally `just`.

```fish
git clone https://github.com/codingfragments/diary.git
cd diary
just doctor
just studio
```

### Verify Your Installation

```fish
cf-diary doctor
```

`cf-diary doctor` checks `typst`, `pdftoppm`, optional `pi` CLI, bundled `Poppins` and `Noto Sans Mono` fonts, and the health of `~/.local/cf-diary/`.

---

## 3. User Data Home (`~/.local/cf-diary/`)

When you run `cf-diary init`, `cf-diary studio`, or `cf-diary build`, your personal workspace is initialized at `~/.local/cf-diary/` (override with `--data-dir <path>` or `CF_DIARY_HOME`):

| Directory / File | Purpose |
|---|---|
| `configs/` | Named personal diary configurations (`2027.yaml`, `work-2027.yaml`, etc.) |
| `profiles/` | Custom device profiles and overrides of built-in profiles (`*.yaml`) |
| `templates/` | Private Typst template overrides and versioned revisions (`v1`, `v2`, `v3`) |
| `crafted/` | LLM-crafted pages and layout alternatives (`manifest.json`, `items/*.typ`, `versions/`) |
| `annotations/` | Graphical page markup sessions (JSON coordinates + composite PNGs) |
| `requests/` | Saved LLM page change requests (offline inbox and audit history) |
| `builds/` | Generated PDFs, ZIP exports, manifests, and PNG contact sheets |
| `previews/` | Rendered Before/After preview PNGs for LLM Studio iterations |
| `studio.json`, `feedback.json`, `llm-config.json` | Active config selection, feedback backlog, and LLM runner settings |

Built-in templates and fonts remain immutable in the installed app root (`pkgshare`). At compile time, `cf-diary` constructs an ephemeral overlay sandbox merging built-ins with your `configs/`, `profiles/`, `templates/`, and `crafted/` files.

---

## 4. CLI Reference

```fish
cf-diary <command> [options]
```

### Commands

- `cf-diary init [--data-dir <dir>]`
  Initializes `~/.local/cf-diary/` and seeds starter `configs/2027.yaml` if none exists.
- `cf-diary doctor [--data-dir <dir>]`
  Verifies `typst`, `pdftoppm`, fonts, optional `pi`, active configs, profiles, and private overrides.
- `cf-diary studio [options]`
  Starts the local Diary Studio web app (default `http://127.0.0.1:4270`).
- `cf-diary build [options]`
  Builds PDFs headlessly from the command line without opening the browser.
- `cf-diary export [options]`
  Exports all or selected crafted pages/alternatives, private template overrides, custom device profiles, and optional named YAML configs into a portable `.zip` bundle (`--out <file.zip>`, `--crafted all|slugs|none`, `--templates all|paths|none`, `--profiles all|names|none`, `--config none|current|all|names`, `--include-versions`).
- `cf-diary import <bundle.zip> [options]`
  Previews (`--dry-run`) or selectively imports a `.zip` customization bundle into another run/machine (`--conflict version|skip|overwrite`, `--crafted ...`, `--templates ...`, `--profiles ...`, `--config ...`, `--rename-config old=new`, `--activate <name>`).

### `cf-diary build` Options

| Flag | Default | Description |
|---|---|---|
| `--config <name>` | First config (`2027`) | Named YAML config inside `<data-dir>/configs/` |
| `--profile <list>` | `manta,rmpro` | Comma-separated device profile names (built-in or custom) |
| `--mode <mode>` | `full` | `full`, `sampler`, `templates`, or `templates-all` |
| `--out <dir>` | `<data-dir>/builds/cli-<ts>` | Output directory for compiled PDFs |
| `--data-dir <dir>` | `~/.local/cf-diary` | Override user data home |

Example headless build:

```fish
cf-diary build --config 2027 --profile manta,rmpro --mode full --out ~/Desktop/diary-2027
```

### `cf-diary studio` Options

| Flag | Default | Description |
|---|---|---|
| `--port <port>` | `4270` (or `PORT` env) | Local HTTP port on `127.0.0.1` |
| `--data-dir <dir>` | `~/.local/cf-diary` | User data home (pass `.` for repo-local dev mode) |
| `--inbox-dir <dir>` | `<data-dir>` | Directory where offline requests are saved |
| `--enable-llm` | Off | Enables embedded LLM execution, Vision annotation runs, and page/alternative crafting |
| `--disable-llm` | On | Explicitly forces offline inbox mode |
| `--llm-mode <pi\|gateway>` | `pi` | LLM backend: bare headless `pi` CLI or Direct OpenAI-compatible AI Gateway HTTP |
| `--llm-model <model>` | Runner default | Model identifier (required in `gateway` mode, e.g. `openai/gpt-5.4`) |
| `--llm-thinking <level>` | `low` | Thinking level for `pi` mode: `off`, `minimal`, `low`, `medium`, `high` |
| `--llm-gateway <url>` | Configured default | OpenAI-compatible base URL for `gateway` mode |
| `--llm-api-key-env <VAR>` | `OPENAI_API_KEY` | Name of env var holding API key for `gateway` mode |
| `--llm-timeout-ms <ms>` | `300000` | Per-run LLM timeout (`10000` to `900000` ms) |

Example launching Studio in LLM mode:

```fish
cf-diary studio --enable-llm
```

Or with Direct AI Gateway HTTP (fish syntax):

```fish
set -x OPENAI_API_KEY "your-key"
cf-diary studio --enable-llm --llm-mode gateway --llm-model openai/gpt-5.4
```

---

## 5. Diary Studio Web App - Feature Guide

Open `http://127.0.0.1:4270` after starting `cf-diary studio`.

### Top Bar Controls

- **Named Config Switcher (`#config-switcher` and `+ Config`)**: Switch between multiple independent configurations (for example `2027` for personal and `work-2027` for work) or duplicate the active config under a new name. Switching guards against losing unsaved edits.
- **LLM Status Pill**: Shows `LLM: Off (Inbox)` in offline mode or the active runner and model/thinking level when `--enable-llm` is active.
- **Live Page Count Pill**: Recalculates the exact full-diary page count in real time as you toggle sections, notes, custom pages, templates, and crafted companions.
- **Unsaved Badge, Export / Import & Save Config**: Click **Export / Import** (`?modal=bundle`) to download a portable `.zip` containing all or selected crafted pages, private template overrides, custom device profiles, and (optionally) your current or named YAML configs, or import a bundle into another run with conflict preview (`NEW` vs `CONFLICT`, Save as new version / Rename config, Skip, or Overwrite). Click **Save Config** to persist edits to `<data-dir>/configs/<active>.yaml`.
- **Build & Download PDFs**: Opens the Build modal with live streaming progress and download history.

### Deep URL Navigation

Every piece of Diary Studio UI state is reflected in clean, bookmarkable History API URLs (reloadable directly and fully integrated with browser Back/Forward):

- **Tab paths**: `/pages`, `/content`, `/profiles`, `/studio`, `/feedback` (visiting `/` normalizes to `/pages`).
- **Global & Pages state**: `?config=<name>`, `page=<pageId>`, `profile=<slug>`, `bare=1`.
- **Profiles & Studio & Feedback state**: `/profiles?focus=<profile>`, `/studio?reqKind=...&reqTarget=...&reqProfile=...&req=<id>`, `/feedback?status=open|resolved`.
- **Modals and internal controls**:
  - Build modal: `?modal=build&buildMode=sampler&buildProfiles=manta,rmpro`
  - Annotator modal: `?modal=annotator&tool=arrow&color=blue&grid=1&zoom=1.5`
  - Lightbox modal: `?modal=lightbox&zoom=1:1` (live preview) or `?modal=lightbox&req=<id>&view=after&zoom=1.75` (Before/After compare)
  - Craft modal (LLM mode): `?modal=craft&craftKind=alternative&craftSlot=week` or `?modal=craft&craftSlug=<slug>`
  - Change (`.typ` diff) modal: `?modal=diff&req=<id>&iter=<N>` or `?modal=diff&crafted=<slug>&ver=<N>`
- **History granularity**: Major navigation steps (tabs, configs, pages, profiles, opening/closing modals, filters, card focus, Before/After toggle) push browser history entries, while fine adjustments (zoom, pen tool/color/grid, build options) update the URL in place so Back stays clean.

### Tab 1: Pages & Preview

Left column organizes all diary sections into 6 groups; right column renders a live Typst PNG preview.

1. **Group 1: Calendar**
   - **Week Start**: Switch between `Mon start` (ISO Monday) and `Sun start`. Automatically updates Year, Month, Week, and Day layouts and recalculates week count.
   - **Section Toggles**: Year Index, Annual Goals, Reading Log, TV & Film Log, Quarters Q1-Q4, Months (12), Habit Grid (Monthly), Fitness Log (Monthly), Gratitude Line-a-Day (Monthly), Monthly Review, and Weeks.
   - **Week Layout & Month Layout Pickers**: Select `Classic` or any LLM-crafted Week or Month layout alternative. In LLM mode, click `+ Craft Week Alt`, `+ Craft Month Alt`, or `+ Craft Calendar Page`.
   - **Crafted Calendar Pages**: Toggle any LLM-crafted Yearly (`+1p`), Quarterly (`+4p`), Monthly (`+12p`), or Weekly (`+52p`) companion pages on or off.
2. **Group 2: Daily Workday (Mon-Fri)**
   - Toggle all 365 daily pages on/off.
   - **Workday Layout** (4 built-in + any crafted alternatives):
     - `Classic Schedule`: 07-21 hourly timeline left; Top 3, 7 tasks, dotted notes right.
     - `Deep Work Blocks`: Top outcomes banner, 3 focus timeblocks, scratchpad.
     - `Cornell Notes`: Actions and cues left, wide dotted meeting notes right, bottom summary.
     - `Schedule + Reflection`: 07-20 timeline, Top 3, 5 tasks, evening reflection, dotted notes.
   - **Notes Page After Each Weekday**: Optional paired notes page (+261p) with identical weekday header and reciprocal `Day <-> Notes` links.
   - **Daily Notes Style**: `Dotted (5 mm)`, `Lined`, `Nude (Blank)`, plus any LLM-crafted notes styles.
3. **Group 3: Daily Weekend (Sat-Sun)**
   - **Weekend Layout** (3 built-in + any crafted alternatives): `Plans & Diary`, `Open Journal`, or `Same as Workday`.
4. **Group 4: Projects & Areas**
   - Toggle Projects and Areas sections independently and adjust active count, spare slots (hand-titled on tablet), and linked notes pages per item (`0..4`). Maximum 20 total slots per index to guarantee 7 mm tap targets.
5. **Group 5: Notes & Custom Pages**
   - Configure Notes Pool counts (Dotted, Lined, Blank; max 54 total pool pages) with inline `Index`, `Dotted`, `Lined`, `Blank` preview buttons.
   - **Composable Note Sections**: Create N repeating multi-template blueprints (for example 4 copies of `Project Sprint` = `1x Kanban + 2x Dotted`, or 2 copies of `Slide Deck` = `1x Lined + 4x Storybook`, or quick 1-click presets). Each section copy gets full Notes chrome (`< Notes` back-link, `Prev`/`Next` arrows across all pages in that copy, and page counter) and appears in the auto-paginating **Notes Index TOC** with a tappable badge and hand-writable title line.
   - Add, rename, style (any simple note pattern **or** any built-in/crafted template), preview inline, enable/disable, or delete **Custom Optional Pages**.
   - Toggle LLM-crafted **Diary Pages** (standalone pages with rich Typst layouts).
6. **Group 6: Templates Section**
   - 18 opt-in templates (all disabled by default so you only include what you use):
     - **11 Structured**: Meeting Notes, 1:1 / Stakeholder Notes, Future Log (6 Months), Brain Dump & Inbox, Eisenhower Priority Matrix, Finance & Budget Tracker, Mood & Sleep Tracker, Travel & Trip Planner, Kanban / Sprint Board, Decision Journal, Home Maintenance & Cleaning.
     - **7 Simple Paper**: Dotted (5 mm), Lined, Blank (Nude), Hexagonal, Storybook, Slides / Storyboard, Isometric.
   - Plus any LLM-crafted templates (Structured or Paper).
   - **Preview headerless**: Preview templates without header nav (matching standalone headerless PDF/ZIP exports).
7. **Live Typst Preview Pane**
   - Switch between all available device profiles (`Paper Pro`, `Manta`, `Nomad`, custom profiles).
   - Click the preview image to open the **Zoomable Lightbox** (`Fit`, `1:1`, `+`/`-`, wheel zoom, drag-to-pan, keyboard shortcuts `+`, `-`, `0`, `Esc`, and `ArrowLeft`/`ArrowRight` in Before/After compare mode).
   - **Annotate & Adjust**: Open the Graphical Page Annotator on the exact rendered preview.
   - **Request LLM Change on This Page**: Jumps to Tab 4 with the current page and profile pre-filled.

### Tab 2: Projects, Areas & Config

Detailed editors kept synchronized with Tab 1:

- **Areas & Projects Editors**: Rename items, assign each Project to an Area (links appear on Area and Project pages), reorder/add/delete slots, and configure spares and notes per item.
- **Notes Pool & Page Blocks**: Tune schedule start/end hours (up to `24` = Midnight), half-hour dotted ticks, Top priorities count (`1..5`), weekday/weekend task counts, week habit rows (`1..6`), and month goal lines (`2..6`).
- **Working Hours Windows**: Define one or more `HH:MM` to `HH:MM` windows (for example `08:00` to `18:30`); hours outside these windows are subtly shaded as exclusion zones on the daily timeline.
- **Holidays & Personal Fixed Dates**: Toggle built-in `Germany (NRW)` and `US Federal (incl. observed)` holiday sets, and add personal 2027 dates (birthdays, anniversaries, deadlines) that print automatically on Year, Month, Week, and Day pages.

### Tab 3: Device Profiles & Private Data Home

- **Built-in & Custom Profiles**: Edit margins, colors (`ink`, `mid`, `line`, `faint`, `accent`, `dot`), font sizes, and color-display flags for `manta`, `rmpro`, and `nomad`, or clone any profile into a new custom device (for example `kindle-scribe` or `boox-air`).
- **Private Template Overrides**: View any Typst files currently shadowing built-ins in `~/.local/cf-diary/templates/` and reset any override back to built-in defaults in one click.
- **Versioned Templates (Vision LLM)**: Inspect `v1` / `v2` / `v3` revisions created by Vision LLM annotation runs, view source content, and switch or roll back to Default at any time.

### Tab 4: LLM Page Studio

Operates in two explicit modes:

- **Offline Inbox Mode (default)**: Requests and visual annotations are saved cleanly as Markdown + JSON + composite PNGs in `~/.local/cf-diary/requests/` so you can copy prompts into any external coding agent.
- **Live LLM Mode (`--enable-llm`)**:
  - **Runner Configuration**: Choose between bare headless `pi` (with thinking level `off`..`high` and model selector) or Direct AI Gateway HTTP (custom base URL, model, API key env var, timeout).
  - **Crafted Pages & Layout Alternatives Library**: Create, preview, switch versions (`v1`/`v2`/`v3`), refine with LLM (with Before/After Lightbox), inspect Typst source, or delete crafted items.
  - **Requests & Iterations**: Queue single or batch (`Run All Pending`) LLM refinements in default `~/.local/cf-diary/` mode (no `--data-dir .` required) with streaming SSE progress bars, live logs, Cancel support, **`Change`** unified `.typ` diff popup (with **Auto-open Change diff** toggle), Before/After zoomable comparison, Accept, and Revert Files.

### Tab 5: Project Feedback

Log observations, layout ideas, or bugs tagged by category (`layout`, `navigation`, `device`, `feature`, `bug`, `general`), device, priority, and page reference. Filter by `All` / `Open` / `Resolved`, toggle status, or export the backlog to Markdown (`/api/feedback/export`).

---

## 6. Graphical Page Annotator

Click **Annotate & Adjust** under the Live Typst Preview to draw visual instructions directly over the rendered page:

- **Tools & Shortcuts**:
  - `Box` (`R`): Highlight a rectangular region.
  - `Arrow` (`A`): Point from one coordinate to another (for example "move this block here").
  - `Pen` (`P`): Freehand stroke.
  - `Pin` (`#`): Numbered comment pin.
- **Precision Aids**: Color selector (`Red`, `Blue`, `Green`), toggleable `10 mm grid`, zoom (`50%` to `400%` via `+`/`-`/`0` or `Ctrl`/`Cmd`+wheel), Undo (`Cmd+Z`), Redo (`Shift+Cmd+Z`), and per-mark comment boxes.
- **Exact Coordinate Mapping**: Every mark is converted 1:1 into exact Typst page points (`460.8 x 614.4 pt`) independent of zoom level, saved as both structured JSON and a composited `annotated.png`.
- **Save Behavior**: Click **Save Markup** (saves and closes cleanly with a post-save Action Toast) or **Save & Start LLM** (in `--enable-llm` mode, immediately launches the Vision LLM inside an overlay sandbox and versions the resulting template).

---

## 7. Crafting New Pages & Layout Alternatives (LLM Mode Only)

Available exclusively when Diary Studio is started with `--enable-llm` (hidden in UI and rejected with `403` by the API when LLM mode is off). See [`docs/LLM_MODE.md`](LLM_MODE.md) for all model-access dependencies, runner backends (`pi` vs `gateway`), CLI switches, and env vars.

### What You Can Craft

1. **Layout Alternatives** (replaces body layout while preserving exact page count):
   - `week` (`options.week_variant`)
   - `month` (`options.month_variant`)
   - `notes` (usable in Weekday Notes, Custom Pages, and previewable directly)
   - `workday` (`options.workday_variant`)
   - `weekend` (`options.weekend_variant`)
2. **New Pages**:
   - **Templates (`template`, Structured or Paper)**: Joins Group 6, appears in `Templates Index`, and exports cleanly in standalone headerless PDF + ZIP builds.
   - **Diary Standalone (`diary`, 1/yr)**: Rich LLM-designed custom diary page linked from Year and Notes Index.
   - **Recurring Companions**:
     - `yearly` (1/yr): Grouped with Annual Goals / Reading / TV logs.
     - `quarterly` (4/yr): Paired with Q1-Q4 pages with reciprocal quarter links.
     - `monthly` (12/yr): Paired with each Month's companion bar with reciprocal `<- Month` links.
     - `weekly` (52-53/yr): Paired with each Week page with reciprocal `<- W##` links.

### How Safe Crafting Works

- Each crafted item is stored as an isolated Typst file `~/.local/cf-diary/crafted/items/<slug>.typ` exporting a single `render(...)` function. The embedded LLM never edits `planner.typ` or built-in pages.
- The host automatically renders `page-anchor`, `top-nav`, headers, reciprocal back-links, and footers, passing safe body bounds (`ml`, `mr`, `body_top`, `body_bot`, `body_w`, `body_h`).
- Before committing `v1` (or `vN+1` on Refine), Diary Studio compiles and verifies the crafted page on **both `manta` and `rmpro`** inside an ephemeral overlay sandbox. Failed or cancelled runs leave your crafted library untouched.
- Deleting a crafted item automatically prunes it from your active config (resetting variant selectors to built-in defaults or removing it from enabled lists).

---

## 8. Adaptive Navigation and Index Pages

As you enable extra or crafted pages, navigation adapts automatically without shrinking tap targets below 7 mm (20 pt) or crowding device toolbar zones:

- **Sacred Top Navigation (`top-nav`)**: Always preserves exact 20 pt tab targets and safe margins.
- **Adaptive Pill Bar (`lib/adaptive.typ`)**: Used on Year, Month, Quarter, and Week companion headers. Measures pill widths against available header space; if all pills fit, every pill renders directly; if crowded, excess items spill cleanly into an accent-bordered `+N Hub` pill.
- **Adaptive Index Hub (`pages/hub.typ`, `lbl-hub()`)**: Automatically emitted when crafted pages are enabled, providing a categorized directory linking directly to Yearly, Diary/Custom, Quarterly, Monthly, and Weekly sections. When zero crafted pages are enabled, the Hub is omitted so default 2027 page order remains 100% identical to `manifest.frozen.json`.
- **Notes Index (`pages/notes.typ`)**: Adds a dedicated **Custom & Crafted Diary Pages** tappable section below the numbered Notes Pool whenever custom or crafted diary pages are enabled.
- **Templates Index (`pages/templates.typ`)**: Dynamically switches from 2 columns (up to 18 items) to 3 columns (19-30 items) and auto-paginates (`Page 1/N` with `Prev`/`Next` links) above 30 templates so every card stays `>= 20 pt` tall.

---

## 9. Building, Verifying, and Installing on Tablets

### Build Modes (Studio Modal or `cf-diary build`)

For a full diagram of the overlay sandbox, Typst compilation stages, manifest parity, and `verify_pdf.py` audit, see [`docs/PIPELINE.md`](PIPELINE.md).

1. **Individual Full Diary (`full`)**: Compiles all configured pages for every selected device profile, verifies exact manifest parity across profiles, and audits links.
2. **Sampler (`sampler`)**: Fast 1-page-per-active-type preview PDF with working cross-links plus native Typst PNG contact sheets (no ImageMagick required).
3. **Enabled Templates Only (`templates`)**: Standalone headerless combined PDF + ZIP of individual single-page template PDFs.
4. **All Templates (`templates-all`)**: Standalone headerless combined PDF + ZIP of all 18 built-in templates plus any crafted templates, even if disabled in the diary.

### Transferring PDFs to Your Tablet

- **Supernote Manta / Nomad**: Copy the `*-manta.pdf` (or `*-nomad.pdf`) file into the tablet's `Document` folder via USB, Supernote Partner app, or Supernote Cloud, then open it from Documents.
- **reMarkable Paper Pro**: Drag `*-rmpro.pdf` into the reMarkable desktop/mobile app, upload via my.remarkable.com, or use the USB web interface (`http://10.11.99.1`), then open it on the tablet.

### Repository Developer Commands (`justfile`)

```fish
just                  # list all recipes
just check            # fonts, docs punctuation, calibration, sampler, web tests, link audit
just build            # full dual-profile build + verify_pdf.py + freeze_check.py
just calibration      # build toolbar & tap-target calibration PDF + PNGs
just verify           # run scripts/verify_pdf.py safe-zone & link geometry audit
just freeze-check     # verify out/manifest.json matches manifest.frozen.json
just backup           # back up PDFs, manifest, config, profiles, and SHA256SUMS
```

---

## 10. Troubleshooting

- **Unresolved import after upgrading `cf-diary`**: Starting in `v0.1.4`, adaptive navigation and crafted label helpers live in dedicated `lib/adaptive.typ` so older private overrides of `lib/components.typ` or `lib/nav.typ` remain compatible. If you still see a mismatch from an older override of another page file, open **Device Profiles -> Private Template Overrides** and click **Reset to Built-in** on the affected file.
- **Missing fonts or tools**: Run `cf-diary doctor`. Reinstall via Homebrew (`brew reinstall cf-diary`) if `typst` or `poppler` is missing from `PATH`.
- **Craft buttons not visible or API returns `403`**: Crafting new pages and layout alternatives requires LLM mode. Restart Studio with `cf-diary studio --enable-llm`.
- **Capacity validation error on Save Config**: To guarantee `>= 7 mm` tap targets, Diary Studio enforces hard caps of 20 total Projects (active + spares), 20 total Areas, 4 notes per Project/Area, and 54 total Notes Pool pages. Reduce counts within those limits and save again.

# Diary 2027 (`cf-diary`)

A hyperlinked 2027 e-paper planner and diary generator with a local **Diary Studio** web app, built for **Supernote Manta**, **reMarkable Paper Pro**, **Supernote Nomad**, and custom e-paper tablets.

One declarative YAML configuration compiles per-device PDFs in Typst with identical page order across devices, 7 mm+ tappable navigation, toolbar safe zones, and an optional embedded LLM design studio.

---

## Fundamentals

- **One config, every device**: Profiles (`manta`, `rmpro`, `nomad`, or custom) tune margins, colors, line weights, and font sizes while preserving exact page count and page order across devices (`manta == rmpro` parity verified on every build).
- **Semantic hyperlinks**: Every tap target links to a stable Typst label (never a page number). Jump between Year, Quarters, Months, Weeks, Days, Projects, Areas, Notes, Templates, and the Adaptive Index Hub from any page.
- **E-paper ergonomics**: Tap targets are `>= 7 mm (20 pt)`, toolbar/swipe/corner safe zones stay link-free, and fonts are bundled (`Poppins` and `Noto Sans Mono`).
- **Separated User Data Home (`~/.local/cf-diary/`)**: Personal configs, custom device profiles, private template overrides, LLM-crafted pages, annotations, and builds live outside the app install so upgrades never overwrite your work.
- **Offline by default, opt-in LLM studio**: Everything works locally and offline out of the box. Start with `--enable-llm` to unlock Vision annotation edits and embedded LLM crafting of new pages and layout alternatives.

---

## First Steps

### 1. Install (Homebrew)

```fish
brew tap codingfragments/tap
brew install cf-diary
```

Or run from source (requires `bun`, `typst`, `poppler`, and `python3`):

```fish
git clone https://github.com/codingfragments/diary.git
cd diary
just studio
```

### 2. Verify Dependencies & Data Home

```fish
cf-diary init
cf-diary doctor
```

### 3. Open Diary Studio

```fish
cf-diary studio
```

Visit `http://127.0.0.1:4270` to customize layouts, switch devices in the Live Typst Preview, click **Save Config**, and click **Build & Download PDFs**.

To enable embedded LLM crafting and Vision annotations:

```fish
cf-diary studio --enable-llm
```

### 4. Headless CLI Build & Tablet Transfer

```fish
cf-diary build --config 2027 --profile manta,rmpro --mode full --out ~/Desktop/diary-2027
```

- **Supernote Manta / Nomad**: Copy `*-manta.pdf` (or `*-nomad.pdf`) into the tablet's `Document` folder.
- **reMarkable Paper Pro**: Upload `*-rmpro.pdf` via the reMarkable desktop/mobile app or USB web UI.

---

## Key Features

- **Flexible Calendar & Daily Layouts**: Mon/Sun week start, 4 built-in Workday layouts (`Classic`, `Deep Work`, `Cornell`, `Reflection`), 3 Weekend layouts, optional paired Weekday Notes pages (`Dotted`, `Lined`, `Blank`), configurable working-hours exclusion shading, and regional holidays + personal fixed dates.
- **Projects, Areas, Notes & 18 Opt-In Templates**: Linked Project/Area hubs with spare slots, numbered Notes Pool, custom optional pages, and 18 Structured + Paper templates exportable standalone as headerless PDF + ZIP.
- **Multi-Config & Custom Device Profiles**: Maintain separate named configs (e.g. `2027`, `work-2027`) and clone/tune device profiles for any e-paper tablet.
- **Deep URL Navigation & Zoomable Lightbox**: Clean bookmarkable URLs (`/pages`, `/content`, `/profiles`, `/studio`, `/feedback` + full modal/control query params) with Back/Forward history and `Fit` / `1:1` / pan-zoom preview inspection.
- **Graphical Page Annotator**: Draw boxes, arrows, freehand pen marks, and numbered pins mapped 1:1 to exact Typst pt coordinates on a 10 mm grid.
- **Embedded LLM Crafting & Adaptive Navigation (`--enable-llm`)**: Design new layout alternatives (Week, Month, Notes, Workday, Weekend) and brand-new pages (Templates, Diary, Yearly, Quarterly, Monthly, Weekly) verified on both Manta and Paper Pro, with adaptive `+N Hub` header pills, an auto-generated Index Hub, and auto-paginating indexes.

---

## Documentation

| Document | What you will find |
|---|---|
| [`docs/TUTORIAL.md`](docs/TUTORIAL.md) | Hands-on step-by-step walkthrough from install to tablet PDF, custom profiles, visual annotations, and LLM crafting |
| [`docs/MANUAL.md`](docs/MANUAL.md) | Complete user manual: CLI reference, User Data Home layout, every Studio tab and feature, deep URLs, adaptive nav, and troubleshooting |
| [`docs/LLM_MODE.md`](docs/LLM_MODE.md) | Deep dive into `--enable-llm`: `pi` vs Direct AI Gateway HTTP dependencies, auth, all flags & env vars, precedence, crafting & annotation workflows |
| [`docs/HOSTING.md`](docs/HOSTING.md) | Hosted multi-user Docker mode: browser-only storage, build waitlist queue, rate limits, heavy preview cache, and container deployment |
| [`docs/PIPELINE.md`](docs/PIPELINE.md) | Generation pipeline & Typst architecture: why Typst was chosen, ephemeral overlays, module map, parity checks, and safe-zone audits |
| [`docs/SETUP.md`](docs/SETUP.md) | Technical specification: exact page geometry, safe zones, page templates, label scheme, and device profiles |
| [`docs/PLAN.md`](docs/PLAN.md) | Project roadmap, phases, and verification checklist |
| [`docs/SUMMARY.md`](docs/SUMMARY.md) | Architectural decisions, device measurements, and design rationale |
| [`AGENTS.md`](AGENTS.md) | Rules and workflows for coding agents contributing to this repo |

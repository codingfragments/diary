# Plan

Target: a frozen, hyperlinked 2027 planner on both devices before 1 Jan 2027. Fallback: if iteration runs late, ship January in full plus a stable year, month and week skeleton. Structure must be frozen; visual polish can follow as long as page order does not change.

Tick boxes as work lands. Keep dates current.

## Phase 0: Project setup (by 13 Dec)

- [x] Repo skeleton, docs, prototype sample
- [x] `git init`, first commit
- [x] Install Typst (`brew install typst`) and a PDF viewer that auto-reloads (Skim), plus Poppins and Noto Sans Mono fonts
- [x] Decide week start (ISO Monday) and the 2026-W53 handling for 1 to 3 Jan (dedicated `2026-W53` page)

## Phase 1: Content definition (by 15 Dec, my input)

- [x] Write down what each page type must hold, from current habits (see `SETUP.md`, page templates, and `config/2027.yaml`)
- [x] List projects and areas for 2027, plus spare slots for each (6 projects + 6 spares, 5 areas + 3 spares, 2 linked notes pages each, editable placeholders in `config/2027.yaml`; plus 30-page back Notes pool)
- [x] Holidays and fixed dates to print (US federal + Germany NRW 2027 in `config/2027.yaml`, plus `fixed_dates` hook)

## Phase 2: Calibration (by 16 Dec)

- [x] Build a calibration page: mm rulers on all four edges, a 10 mm grid, labeled tap targets of 5, 7 and 9 mm, gray steps from #000 to #eee, line weights 0.3 to 0.8 pt (`pages/calibration.typ`, `calibration.typ`, `out/calibration.pdf`)
- [x] Load it on both devices, open and close toolbars, note occluded areas and gesture zones (verified links work on all devices, 7 mm tap floor comfortable even on Nomad, 10 mm hour height comfortable)
- [x] Record results in SETUP.md (toolbars section) and set per-profile margins (`profiles/manta.yaml`, `profiles/rmpro.yaml`)

## Phase 3: Port to Typst and data model (by 18 Dec)

- [x] Target layout:

```
config/2027.yaml       year, week start, holidays, projects, areas, spares
profiles/manta.yaml    page size, margins, line weights, grays, accent off
profiles/rmpro.yaml
pages/*.typ            one file per page type
lib/calendar.typ       pure date, ISO week, and holiday helpers
lib/components.typ     nav, breadcrumbs, lines, dots, checkbox, schedule, mini month
lib/nav.typ            label scheme, safe links, and manifest anchors
planner.typ            entry point, page order
justfile               renders all profiles, sampler, manifest parity, PNG previews
```

- [x] Port day (weekday + lighter weekend) and week pages from `prototype/planner_sample.py`
- [x] Page types read their block list from YAML (`config/2027.yaml`)

## Phase 4: Page types (by 22 Dec)

- [x] Year index, month, week, day (weekday + weekend), projects index, project, areas index, area, notes index, notes (dotted/lined/blank), calibration
- [x] Sampler build: 12-page sampler PDF (one page per type) with working links (`just sampler`) plus full 524-page dual-profile build (`just build`, 16,136 links, 1:1 manifest parity)
- [x] Contact sheet PNG for both profiles (`out/contact-sheet-manta.png`, `out/contact-sheet-rmpro.png`)

## Phase 5: Device iteration (by 28 Dec, 3 to 5 rounds)

- [x] Pre-freeze full-year audit on both profiles: `scripts/verify_pdf.py` audited all 577 pages and 18,036 link rects across Manta and Paper Pro (zero toolbar, corner, bottom-bar, or out-of-bounds violations; 1:1 manifest parity)
- [x] Tune per profile: grays, line weights, working-hours exclusion shading (`07:00` to `24:00`), margins, and 2027 areas/projects (`config/2027.yaml`, `profiles/manta.yaml`, `profiles/rmpro.yaml`)
- [ ] Final on-device pen & speed pass: load `out/planner-2027-manta.pdf` and `out/planner-2027-rmpro.pdf` on both devices and confirm page-turn speed and link tap reliability before tagging `v2027.0`

## Studio Web App & Configurable LLM Runner

- [x] Local Diary 2027 Studio web app (`web/`): grouped section picker, 4 workday + 3 weekend layout variants, Mon/Sun week start, direct counts, live Typst preview, PDF downloads, feedback log
- [x] CLI switches (`--enable-llm`, `--llm-mode pi|gateway`, `--llm-model`, `--llm-thinking`, `--llm-gateway`, `--llm-api-key-env`, `--inbox-dir`) with LLM disabled by default
- [x] Offline request inbox (`~/.local/cf-diary/requests/`) saving structured Markdown and JSON when LLM execution is disabled (and as an audit copy when enabled)
- [x] Dual LLM runner: bare `pi` headless (`--no-extensions --no-mcp --no-skills --no-session --mode json`) using AI Gateway by default, plus configurable Direct OpenAI-compatible AI Gateway HTTP tool-calling runner
- [x] Real-time SSE progress bar (0 to 100 percent), elapsed timer, live streaming log console, and Cancel button for both LLM runs and PDF builds

## Phase 6: Freeze (by 30 Dec)

- [x] Build writes `manifest.json` (page label to page number) and stores `manifest.frozen.json` (`just freeze`)
- [x] `just build` / `just freeze-check` fails if a new manifest reorders, shifts, or removes any frozen page (`scripts/freeze_check.py`)
- [x] Backup script (`just backup`) copies final PDFs, frozen manifest, config, profiles, and `SHA256SUMS.txt`
- [ ] Tag `v2027.0` once final on-device check is confirmed, load final PDFs on both devices, and run `just backup`

## After freeze

- Visual changes allowed if the manifest check passes.
- New projects go into reserved spare pages, never inserted.
- Re-render, verify manifest, replace the PDF on the device only if the device keeps annotations by page index. Test this once with a throwaway copy first.

## Long-Term Roadmap (M1 to M4)

Agreed architectural decisions:
- Single local user home: `~/.local/cf-diary/` (overrideable via `CF_DIARY_HOME` or `--data-dir`) for configs, profiles, private templates, graphical annotations, requests, builds, and feedback.
- Distribution: publish GitHub Release tarballs via GitHub Actions feeding both Homebrew (`codingfragments/homebrew-tap`) and Mise (`github:codingfragments/diary`).
- Graphical revisions: explicit versioned private templates (`v1`, `v2`, `v3`) stored in `~/.local/cf-diary/templates/` shadowing read-only built-ins.

### M1: User Data Home & Template Overlay

- [x] Decouple read-only bundled defaults from writable `~/.local/cf-diary/` (`configs/`, `profiles/`, `templates/`, `annotations/`, `requests/`, `builds/`, `feedback.json`, `studio.json`)
- [x] Add ephemeral Typst build overlay so `~/.local/cf-diary/templates/` shadows built-in templates cleanly without touching installed assets
- [x] Support named config switching in Studio (e.g. `2027.yaml`, `work-2027.yaml`), custom device profiles (Supernote Nomad preset + add/duplicate/delete profiles for Scribe, Boox, etc. in `~/.local/cf-diary/profiles/`), and 1-click reset of any private template back to built-in default
- [x] Add unified `cf-diary` CLI entry point (`cf-diary studio`, `cf-diary build`, `cf-diary init`, `cf-diary doctor`)

### M2: CI, GitHub Actions Releases, Homebrew & Mise

- [x] Bundle Poppins and Noto Sans Mono fonts in release artifacts (`assets/fonts/`) and pass `--font-path` to `typst compile`
- [x] Replace ImageMagick `montage` contact sheets with a native Typst contact-sheet page (`pages/contact-sheet.typ`, `web/contact-sheet.ts`) so runtime dependencies shrink to `typst` and `poppler`
- [x] Add `.github/workflows/ci.yml` running `just check` and `just build` on every PR and push to `main`
- [x] Add `.github/workflows/release.yml` on `v*` tags: `bun build --compile` multi-arch binaries (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`), `.tar.gz` archives + `SHA256SUMS.txt` on GitHub Releases (Mise compatible), and automated formula bump PR to `codingfragments/homebrew-tap` (when `HOMEBREW_TAP_TOKEN` is set)

### M3: Graphical Page Annotator Popup

- [x] Add an "Annotate & Adjust" popup modal on any live page preview with optional 10 mm grid and `pt` ruler overlay
- [x] Implement HTML5 Canvas / SVG marking tools: Rectangle/Region box, Arrow, Freehand pen, and Numbered comment pins (`#1`, `#2`, `#3`) paired with a sidebar comment list (plus Undo, Redo, color picker, Clear)
- [x] Map all canvas drawings 1:1 into exact `460.8 x 614.4 pt` Typst coordinates and export `annotated.png` + `annotations.json` to `~/.local/cf-diary/annotations/<id>/` (and to `~/.local/cf-diary/requests/` when LLM is disabled)

### M4: Vision LLM Loop & Explicit Template Versioning

- [x] Feed both `annotated.png` (multimodal vision input) and exact `pt`-coordinate `annotations.json` into both bare `pi` headless and Direct AI Gateway HTTP (`image_url`) runners (note: `pi -p` CLI mode does not support image inputs; the precise `pt`-coordinate text from `annotationsToPromptText` serves as the primary LLM input, with `annotated.png` saved alongside for human review and future multimodal runner integration)
- [x] Save each generated revision as an explicit versioned private template (`v1`, `v2`, `v3`) in `~/.local/cf-diary/templates/` with version metadata, side-by-side comparison, active version switcher, and rollback to earlier versions or built-in default

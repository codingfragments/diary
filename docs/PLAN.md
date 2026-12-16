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

- [ ] Each round: sampler on both devices, write on every page type, note issues, adjust, commit
- [ ] Tune per profile: grays, line weights, hour height, margins
- [ ] Full year build, check page-turn speed and link tap reliability on both devices

## Studio Web App & Configurable LLM Runner

- [x] Local Diary 2027 Studio web app (`web/`): grouped section picker, 4 workday + 3 weekend layout variants, Mon/Sun week start, direct counts, live Typst preview, PDF downloads, feedback log
- [x] CLI switches (`--enable-llm`, `--llm-mode pi|gateway`, `--llm-model`, `--llm-thinking`, `--llm-gateway`, `--llm-api-key-env`, `--inbox-dir`) with LLM disabled by default
- [x] Offline request inbox (`~/.local/cf-diary/requests/`) saving structured Markdown and JSON when LLM execution is disabled (and as an audit copy when enabled)
- [x] Dual LLM runner: bare `pi` headless (`--no-extensions --no-mcp --no-skills --no-session --mode json`) using AI Gateway by default, plus configurable Direct OpenAI-compatible AI Gateway HTTP tool-calling runner
- [x] Real-time SSE progress bar (0 to 100 percent), elapsed timer, live streaming log console, and Cancel button for both LLM runs and PDF builds

## Phase 6: Freeze (by 30 Dec)

- [ ] Build writes `manifest.json` (page label to page number)
- [ ] Tag `v2027.0`, store the frozen manifest
- [ ] `build.sh` fails if a new manifest reorders or removes any frozen page
- [ ] Load final PDFs on both devices, back up the files

## After freeze

- Visual changes allowed if the manifest check passes.
- New projects go into reserved spare pages, never inserted.
- Re-render, verify manifest, replace the PDF on the device only if the device keeps annotations by page index. Test this once with a throwaway copy first.

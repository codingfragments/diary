# AGENTS.md

Instructions for any coding agent working in this repo (Claude Code, pi, or others). Keep this file harness neutral: no tool-specific commands, slash commands or features.

## What this is

A generator for a hyperlinked 2027 planner and diary PDF, rendered per device for Supernote Manta and reMarkable Paper Pro. One source, several device profiles, identical page order across profiles.

## Read first

1. `docs/SUMMARY.md`: the discussion so far, decisions, device facts, risks, open questions.
2. `docs/PLAN.md`: phases, dates, checkboxes. Work on the earliest unchecked phase unless told otherwise.
3. `docs/SETUP.md`: the spec. Page geometry, zones, page templates, toolbar restrictions, navigation and label scheme, profiles. Implement against this file.

## Current state

- `prototype/planner_sample.py`: Python + ReportLab sample of the day and week page for 15 Jan 2027. Reference for measurements and look. Not the final renderer.
- `samples/`: PDFs and PNG previews of the prototype for both profiles.
- Target renderer is Typst (see the layout in PLAN.md, phase 3).

## Rules

- Page order is sacred after the freeze. Never insert, remove or reorder pages once `v2027.0` is tagged. The manifest check must pass.
- Link targets use the label scheme in SETUP.md. Never link by page number.
- No tap targets inside the toolbar and gesture zones in SETUP.md section 4. Minimum tap target is 7 mm.
- Profiles may differ only in margins, colors, line weights and font sizes. Never in page count or order.
- Fonts: Poppins and Noto Sans Mono. Never Inter, Roboto or Arial.
- Docs: no em dashes or en dashes as punctuation, no typographic quotes. On rendered pages an en dash is allowed only in ranges (11 to 17 Jan may render as `11 – 17`).

## Workflow

1. Change config, profile, page type or component.
2. Render both profiles.
3. Render PNG previews and look at them before reporting done. Check overflow, clipping, alignment and that links point to existing labels.
4. Commit in small steps with a clear message.

Commands (via `justfile`):

```
just                  # list all recipes
just sampler          # build 12-page sampler PDFs (both profiles) + PNG contact sheets
just build            # build full 524-page PDFs (both profiles) + manifest parity check
just calibration      # build out/calibration.pdf and PNG previews
just watch-sampler    # live-watch sampler PDF (default profile: rmpro)
just skim             # open latest sampler PDF in Skim
just check            # verify fonts, docs punctuation, calibration, sampler, parity, and links
```

## Keep the docs current

- A decision changed or a fact got verified: update `docs/SUMMARY.md`.
- A task finished or a date moved: update `docs/PLAN.md`.
- Geometry, templates, toolbars or nav changed: update `docs/SETUP.md` first, then the code.
- Remove "verify" markers in SETUP.md only after a measurement on the device.

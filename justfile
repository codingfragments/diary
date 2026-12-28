# Diary 2027 build orchestrator
# Run `just` to list available recipes.

set shell := ["bash", "-euo", "pipefail", "-c"]

out_dir := "out"
preview_dpi := "140"
font_flags := "--font-path assets/fonts"

# List all available recipes
default:
    @just --list

# Build the Phase 2 calibration PDF and PNG previews
calibration:
    @mkdir -p {{out_dir}}
    rm -f {{out_dir}}/calibration-prev-*.png
    typst compile {{font_flags}} calibration.typ {{out_dir}}/calibration.pdf
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/calibration.pdf {{out_dir}}/calibration-prev
    @ls -lh {{out_dir}}/calibration.pdf {{out_dir}}/calibration-prev-*.png

# Watch calibration.typ and recompile on save
watch-calibration:
    @mkdir -p {{out_dir}}
    typst watch {{font_flags}} calibration.typ {{out_dir}}/calibration.pdf

# Build sampler PDFs (all page types) for both profiles + manifest parity + native Typst contact sheets
sampler:
    @mkdir -p {{out_dir}}
    rm -f {{out_dir}}/prev-sampler-manta-*.png {{out_dir}}/prev-sampler-rmpro-*.png {{out_dir}}/prev-sampler-ipad-*.png {{out_dir}}/prev-sampler-nomad-*.png
    rm -f {{out_dir}}/contact-sheet-manta.png {{out_dir}}/contact-sheet-rmpro.png {{out_dir}}/contact-sheet-ipad.png {{out_dir}}/contact-sheet-nomad.png
    typst compile {{font_flags}} --input profile=manta --input mode=sampler planner.typ {{out_dir}}/planner-2027-sampler-manta.pdf
    typst compile {{font_flags}} --input profile=rmpro --input mode=sampler planner.typ {{out_dir}}/planner-2027-sampler-rmpro.pdf
    typst compile {{font_flags}} --input profile=ipad --input mode=sampler planner.typ {{out_dir}}/planner-2027-sampler-ipad.pdf
    typst compile {{font_flags}} --input profile=nomad --input mode=sampler planner.typ {{out_dir}}/planner-2027-sampler-nomad.pdf
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=manta --input mode=sampler > {{out_dir}}/manifest-sampler-manta.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=rmpro --input mode=sampler > {{out_dir}}/manifest-sampler-rmpro.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=ipad --input mode=sampler > {{out_dir}}/manifest-sampler-ipad.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=nomad --input mode=sampler > {{out_dir}}/manifest-sampler-nomad.json
    @diff -u {{out_dir}}/manifest-sampler-manta.json {{out_dir}}/manifest-sampler-rmpro.json || { echo "ERROR: Manta and Paper Pro sampler manifests differ!"; exit 1; }
    @diff -u {{out_dir}}/manifest-sampler-manta.json {{out_dir}}/manifest-sampler-ipad.json || { echo "ERROR: Manta and iPad sampler manifests differ!"; exit 1; }
    @diff -u {{out_dir}}/manifest-sampler-manta.json {{out_dir}}/manifest-sampler-nomad.json || { echo "ERROR: Manta and Nomad sampler manifests differ!"; exit 1; }
    @echo "Sampler manifest parity OK (manta == rmpro == ipad == nomad)"
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sampler-manta.pdf {{out_dir}}/prev-sampler-manta
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sampler-rmpro.pdf {{out_dir}}/prev-sampler-rmpro
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sampler-ipad.pdf {{out_dir}}/prev-sampler-ipad
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sampler-nomad.pdf {{out_dir}}/prev-sampler-nomad
    bun run web/contact-sheet.ts {{out_dir}}/contact-sheet-manta.png {{out_dir}}/prev-sampler-manta-*.png
    bun run web/contact-sheet.ts {{out_dir}}/contact-sheet-rmpro.png {{out_dir}}/prev-sampler-rmpro-*.png
    bun run web/contact-sheet.ts {{out_dir}}/contact-sheet-ipad.png {{out_dir}}/prev-sampler-ipad-*.png
    bun run web/contact-sheet.ts {{out_dir}}/contact-sheet-nomad.png {{out_dir}}/prev-sampler-nomad-*.png
    @ls -lh {{out_dir}}/planner-2027-sampler-*.pdf {{out_dir}}/contact-sheet-manta.png {{out_dir}}/contact-sheet-rmpro.png {{out_dir}}/contact-sheet-ipad.png {{out_dir}}/contact-sheet-nomad.png

# Watch planner.typ sampler mode for a profile (default: rmpro)
watch-sampler profile="rmpro":
    @mkdir -p {{out_dir}}
    typst watch {{font_flags}} --input profile={{profile}} --input mode=sampler planner.typ {{out_dir}}/planner-2027-sampler-{{profile}}.pdf

# Build landscape sampler PDFs for all profiles + landscape manifest parity + identity vs portrait + PNG contact sheets (SETUP.md section 7)
sampler-landscape:
    @mkdir -p {{out_dir}}
    rm -f {{out_dir}}/prev-sampler-landscape-*.png {{out_dir}}/contact-sheet-landscape-*.png
    typst compile {{font_flags}} --input profile=manta --input mode=sampler --input orientation=landscape planner.typ {{out_dir}}/planner-2027-sampler-manta-landscape.pdf
    typst compile {{font_flags}} --input profile=rmpro --input mode=sampler --input orientation=landscape planner.typ {{out_dir}}/planner-2027-sampler-rmpro-landscape.pdf
    typst compile {{font_flags}} --input profile=ipad --input mode=sampler --input orientation=landscape planner.typ {{out_dir}}/planner-2027-sampler-ipad-landscape.pdf
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=manta --input mode=sampler --input orientation=landscape > {{out_dir}}/manifest-sampler-manta-landscape.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=rmpro --input mode=sampler --input orientation=landscape > {{out_dir}}/manifest-sampler-rmpro-landscape.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=ipad --input mode=sampler --input orientation=landscape > {{out_dir}}/manifest-sampler-ipad-landscape.json
    @diff -u {{out_dir}}/manifest-sampler-manta-landscape.json {{out_dir}}/manifest-sampler-rmpro-landscape.json || { echo "ERROR: Manta and Paper Pro landscape sampler manifests differ!"; exit 1; }
    @diff -u {{out_dir}}/manifest-sampler-manta-landscape.json {{out_dir}}/manifest-sampler-ipad-landscape.json || { echo "ERROR: Manta and iPad landscape sampler manifests differ!"; exit 1; }
    @echo "Landscape sampler manifest parity OK (manta == rmpro == ipad)"
    @python3 scripts/manifest_identity.py {{out_dir}}/manifest-sampler-manta-landscape.json {{out_dir}}/manifest-sampler-manta.json {{out_dir}}/planner-2027-sampler-manta-landscape.pdf
    @python3 scripts/manifest_identity.py {{out_dir}}/manifest-sampler-rmpro-landscape.json {{out_dir}}/manifest-sampler-rmpro.json {{out_dir}}/planner-2027-sampler-rmpro-landscape.pdf
    @python3 scripts/manifest_identity.py {{out_dir}}/manifest-sampler-ipad-landscape.json {{out_dir}}/manifest-sampler-ipad.json {{out_dir}}/planner-2027-sampler-ipad-landscape.pdf
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sampler-manta-landscape.pdf {{out_dir}}/prev-sampler-landscape-manta
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sampler-rmpro-landscape.pdf {{out_dir}}/prev-sampler-landscape-rmpro
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sampler-ipad-landscape.pdf {{out_dir}}/prev-sampler-landscape-ipad
    bun run web/contact-sheet.ts {{out_dir}}/contact-sheet-landscape-manta.png {{out_dir}}/prev-sampler-landscape-manta-*.png
    bun run web/contact-sheet.ts {{out_dir}}/contact-sheet-landscape-rmpro.png {{out_dir}}/prev-sampler-landscape-rmpro-*.png
    bun run web/contact-sheet.ts {{out_dir}}/contact-sheet-landscape-ipad.png {{out_dir}}/prev-sampler-landscape-ipad-*.png
    @ls -lh {{out_dir}}/planner-2027-sampler-*-landscape.pdf {{out_dir}}/contact-sheet-landscape-*.png

# Build Complete Kit (Full Diary + Combined Headerless Templates + Individual Templates ZIPs + Complete Bundle ZIP)
# orientation: both|portrait|landscape for the template exports (the kit diary stays portrait until L5)
build-all config="2027" profiles="manta,rmpro,ipad" orientation="both":
    bun run web/cli.ts build --config {{config}} --profile {{profiles}} --mode all --orientation {{orientation}} --out {{out_dir}}

# Build full 2027 planner for both profiles with strict link checks, manifest parity, geometry/safe-zone verification, and freeze guard
build config="config/2027.yaml":
    @mkdir -p {{out_dir}}
    typst compile {{font_flags}} --input profile=manta --input config={{config}} --input mode=full planner.typ {{out_dir}}/planner-2027-manta.pdf
    typst compile {{font_flags}} --input profile=rmpro --input config={{config}} --input mode=full planner.typ {{out_dir}}/planner-2027-rmpro.pdf
    typst compile {{font_flags}} --input profile=ipad --input config={{config}} --input mode=full planner.typ {{out_dir}}/planner-2027-ipad.pdf
    typst compile {{font_flags}} --input profile=nomad --input config={{config}} --input mode=full planner.typ {{out_dir}}/planner-2027-nomad.pdf
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=manta --input config={{config}} --input mode=full > {{out_dir}}/manifest-manta.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=rmpro --input config={{config}} --input mode=full > {{out_dir}}/manifest-rmpro.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=ipad --input config={{config}} --input mode=full > {{out_dir}}/manifest-ipad.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=nomad --input config={{config}} --input mode=full > {{out_dir}}/manifest-nomad.json
    @diff -u {{out_dir}}/manifest-manta.json {{out_dir}}/manifest-rmpro.json || { echo "ERROR: Manta and Paper Pro manifests differ!"; exit 1; }
    @diff -u {{out_dir}}/manifest-manta.json {{out_dir}}/manifest-ipad.json || { echo "ERROR: Manta and iPad manifests differ!"; exit 1; }
    @diff -u {{out_dir}}/manifest-manta.json {{out_dir}}/manifest-nomad.json || { echo "ERROR: Manta and Nomad manifests differ!"; exit 1; }
    @cp {{out_dir}}/manifest-manta.json {{out_dir}}/manifest.json
    @python3 -c 'import json; m = json.load(open("{{out_dir}}/manifest.json")); n = len(m); assert n > 0, "Empty manifest"; assert [x["page"] for x in m] == list(range(1, n + 1)), "Page numbering gap/overflow detected!"; assert len({x["id"] for x in m}) == n, "Duplicate page label detected!"; print(f"Full manifest OK: {n} unique labels, exact 1..{n} page sequence, manta == rmpro == ipad")'
    @python3 scripts/verify_pdf.py {{out_dir}}
    @if [ "{{config}}" = "config/2027.yaml" ] && [ -f manifest.frozen.json ]; then \
        python3 scripts/freeze_check.py manifest.frozen.json {{out_dir}}/manifest.json; \
    fi
    @ls -lh {{out_dir}}/planner-2027-manta.pdf {{out_dir}}/planner-2027-rmpro.pdf {{out_dir}}/planner-2027-ipad.pdf {{out_dir}}/manifest.json

# Run deep PDF verification on built full PDFs (geometry, link rects, toolbar/corner/bottom-bar safe zones, tap dimensions, parity)
verify:
    python3 scripts/verify_pdf.py {{out_dir}} portrait

# Run deep PDF verification on the landscape full builds (provisional geometry, SETUP.md section 7)
verify-landscape:
    python3 scripts/verify_pdf.py {{out_dir}} landscape

# Build the full 2027 diary in landscape for all profiles (experimental until L5 layout acceptance; SETUP.md section 7)
# Landscape manifests must be ordered-identical to the portrait build; the portrait frozen manifest is untouched.
build-landscape config="config/2027.yaml":
    @mkdir -p {{out_dir}}
    typst compile {{font_flags}} --input profile=manta --input config={{config}} --input mode=full --input orientation=landscape planner.typ {{out_dir}}/planner-2027-manta-landscape.pdf
    typst compile {{font_flags}} --input profile=rmpro --input config={{config}} --input mode=full --input orientation=landscape planner.typ {{out_dir}}/planner-2027-rmpro-landscape.pdf
    typst compile {{font_flags}} --input profile=ipad --input config={{config}} --input mode=full --input orientation=landscape planner.typ {{out_dir}}/planner-2027-ipad-landscape.pdf
    typst compile {{font_flags}} --input profile=nomad --input config={{config}} --input mode=full --input orientation=landscape planner.typ {{out_dir}}/planner-2027-nomad-landscape.pdf
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=manta --input config={{config}} --input mode=full --input orientation=landscape > {{out_dir}}/manifest-manta-landscape.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=rmpro --input config={{config}} --input mode=full --input orientation=landscape > {{out_dir}}/manifest-rmpro-landscape.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=ipad --input config={{config}} --input mode=full --input orientation=landscape > {{out_dir}}/manifest-ipad-landscape.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=nomad --input config={{config}} --input mode=full --input orientation=landscape > {{out_dir}}/manifest-nomad-landscape.json
    @diff -u {{out_dir}}/manifest-manta-landscape.json {{out_dir}}/manifest-rmpro-landscape.json || { echo "ERROR: Manta and Paper Pro landscape manifests differ!"; exit 1; }
    @diff -u {{out_dir}}/manifest-manta-landscape.json {{out_dir}}/manifest-ipad-landscape.json || { echo "ERROR: Manta and iPad landscape manifests differ!"; exit 1; }
    @diff -u {{out_dir}}/manifest-manta-landscape.json {{out_dir}}/manifest-nomad-landscape.json || { echo "ERROR: Manta and Nomad landscape manifests differ!"; exit 1; }
    @echo "Landscape manifest parity OK (manta == rmpro == ipad == nomad)"
    @typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=manta --input config={{config}} --input mode=full > {{out_dir}}/.tmp-manifest-portrait-ref.json
    @python3 scripts/manifest_identity.py {{out_dir}}/manifest-manta-landscape.json {{out_dir}}/.tmp-manifest-portrait-ref.json {{out_dir}}/planner-2027-manta-landscape.pdf
    @rm -f {{out_dir}}/.tmp-manifest-portrait-ref.json
    @if [ -f manifest.frozen.json ] && [ "{{config}}" = "config/2027.yaml" ]; then \
        python3 scripts/manifest_identity.py {{out_dir}}/manifest-manta-landscape.json manifest.frozen.json {{out_dir}}/planner-2027-manta-landscape.pdf; \
    fi
    @python3 scripts/manifest_identity.py {{out_dir}}/manifest-rmpro-landscape.json {{out_dir}}/manifest-manta-landscape.json {{out_dir}}/planner-2027-rmpro-landscape.pdf
    @python3 scripts/manifest_identity.py {{out_dir}}/manifest-ipad-landscape.json {{out_dir}}/manifest-manta-landscape.json {{out_dir}}/planner-2027-ipad-landscape.pdf
    @python3 scripts/manifest_identity.py {{out_dir}}/manifest-nomad-landscape.json {{out_dir}}/manifest-manta-landscape.json {{out_dir}}/planner-2027-nomad-landscape.pdf
    @python3 scripts/verify_pdf.py {{out_dir}} landscape
    @ls -lh {{out_dir}}/planner-2027-*-landscape.pdf {{out_dir}}/manifest-*-landscape.json

# Check out/manifest.json against manifest.frozen.json (fails if any frozen page is removed, inserted, or reordered)
freeze-check:
    python3 scripts/freeze_check.py manifest.frozen.json {{out_dir}}/manifest.json

# Intentionally write/update manifest.frozen.json from a verified full build (Phase 6 freeze)
freeze:
    @rm -f manifest.frozen.json
    just build
    cp {{out_dir}}/manifest.json manifest.frozen.json
    python3 scripts/freeze_check.py manifest.frozen.json {{out_dir}}/manifest.json
    @echo "Frozen manifest written to manifest.frozen.json. Commit and tag v2027.0 when ready."

# Back up final PDFs, frozen manifest, config, profiles, and SHA256 checksums to a timestamped folder
backup dest="$HOME/Backups/diary-2027":
    @ts="$(date +%Y%m%d-%H%M%S)"; \
    target="{{dest}}/$ts"; \
    mkdir -p "$target"; \
    cp {{out_dir}}/planner-2027-manta.pdf {{out_dir}}/planner-2027-rmpro.pdf {{out_dir}}/planner-2027-ipad.pdf {{out_dir}}/manifest.json config/2027.yaml "$target/"; \
    [ -f manifest.frozen.json ] && cp manifest.frozen.json "$target/" || true; \
    cp -R profiles "$target/profiles"; \
    (cd "$target" && shasum -a 256 planner-2027-manta.pdf planner-2027-rmpro.pdf planner-2027-ipad.pdf manifest.json > SHA256SUMS.txt); \
    echo "Backup created at $target"; \
    ls -lh "$target"

# Export enabled templates as standalone headerless PDFs + individual PDFs ZIP + native-resolution PNGs ZIP
# orientation: both|portrait|landscape (default both, SETUP.md section 7)
templates config="2027" profiles="manta,rmpro,ipad" orientation="both":
    bun run web/cli.ts build --config {{config}} --profile {{profiles}} --mode templates --orientation {{orientation}} --out {{out_dir}}

# Export ALL templates as standalone headerless PDFs + individual PDFs ZIP + native-resolution PNGs ZIP, even when disabled in diary
templates-all config="2027" profiles="manta,rmpro,ipad" orientation="both":
    bun run web/cli.ts build --config {{config}} --profile {{profiles}} --mode templates-all --orientation {{orientation}} --out {{out_dir}}

# Render PNG previews for any PDF (usage: just preview out/calibration.pdf out/cal)
preview pdf prefix dpi=preview_dpi:
    pdftoppm -r {{dpi}} -png "{{pdf}}" "{{prefix}}"

# Open a PDF in Skim (auto-reloads on recompile), falling back to macOS open
skim file=(out_dir + "/planner-2027-sampler-rmpro.pdf"):
    @if [ -d "$HOME/Applications/Skim.app" ]; then \
        open -a "$HOME/Applications/Skim.app" "{{file}}"; \
    elif [ -d "/Applications/Skim.app" ]; then \
        open -a "/Applications/Skim.app" "{{file}}"; \
    else \
        open "{{file}}"; \
    fi

# Verify Typst can resolve Poppins and Noto Sans Mono (using bundled assets/fonts)
check-fonts:
    @fonts="$(typst fonts --ignore-system-fonts {{font_flags}})"; \
    grep -qx "Poppins" <<< "$fonts" || { echo "Missing bundled font: Poppins"; exit 1; }; \
    grep -qx "Noto Sans Mono" <<< "$fonts" || { echo "Missing bundled font: Noto Sans Mono"; exit 1; }; \
    echo "Bundled fonts OK: Poppins, Noto Sans Mono"

# Verify docs/*.md contain no em/en dashes or typographic quotes (per AGENTS.md)
check-docs:
    @python3 -c 'import glob, sys; bad = ["\u2014", "\u2013", "\u2018", "\u2019", "\u201c", "\u201d"]; errs = [(p, [c for c in bad if c in open(p).read()]) for p in sorted(glob.glob("docs/*.md"))]; errs = [e for e in errs if e[1]]; print("Docs punctuation OK") if not errs else (print("Forbidden punctuation:", errs), sys.exit(1))'

# Verify internal PDF links in a compiled PDF
check-links file=(out_dir + "/planner-2027-sampler-rmpro.pdf"):
    @python3 -c 'import re, sys; data = open(sys.argv[1], "rb").read(); n = len(re.findall(rb"/Subtype\s*/Link", data)); print(f"Links OK ({n} annotations) in {sys.argv[1]}") if n > 0 else (print(f"No links found in {sys.argv[1]}"), sys.exit(1))' "{{file}}"

# Compile + verify the landscape sampler for all four profiles (identity vs the portrait sampler, links, page counts; no PNGs)
landscape-sampler-verify:
    @mkdir -p {{out_dir}}
    @for prof in manta rmpro ipad nomad; do \
        typst compile {{font_flags}} --input profile=$prof --input mode=sampler --input orientation=landscape planner.typ {{out_dir}}/.tmp-lsv-$prof.pdf || exit 1; \
        typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=$prof --input mode=sampler --input orientation=landscape > {{out_dir}}/.tmp-lsv-$prof.json || exit 1; \
        python3 scripts/manifest_identity.py {{out_dir}}/.tmp-lsv-$prof.json {{out_dir}}/manifest-sampler-$prof.json {{out_dir}}/.tmp-lsv-$prof.pdf || exit 1; \
        just check-links {{out_dir}}/.tmp-lsv-$prof.pdf || exit 1; \
        rm -f {{out_dir}}/.tmp-lsv-$prof.pdf {{out_dir}}/.tmp-lsv-$prof.json; \
    done
    @echo "Landscape sampler verify OK (manta, rmpro, ipad, nomad: identity, links, page counts)"

# Compile all built-in templates in landscape for all four profiles and check 22 pages at 614.4 x 460.8 pt
landscape-templates-check:
    @mkdir -p {{out_dir}}
    @for prof in manta rmpro ipad nomad; do \
        typst compile {{font_flags}} --input profile=$prof --input mode=templates-all --input orientation=landscape planner.typ {{out_dir}}/.tmp-ltc-$prof.pdf || exit 1; \
        pages=$(pdfinfo {{out_dir}}/.tmp-ltc-$prof.pdf | awk '/^Pages:/ {print $2}'); \
        size=$(pdfinfo {{out_dir}}/.tmp-ltc-$prof.pdf | awk '/^Page size:/ {print $3 "x" $5}'); \
        [ "$pages" = "22" ] || { echo "FAIL $prof: landscape templates-all has $pages pages, expected 22"; exit 1; }; \
        [ "$size" = "614.4x460.8" ] || { echo "FAIL $prof: landscape templates-all page size $size (expected 614.4x460.8 pt)"; exit 1; }; \
        rm -f {{out_dir}}/.tmp-ltc-$prof.pdf; \
    done
    @echo "Landscape templates-all check OK (4 profiles: 22 pages, 614.4 x 460.8 pt)"

# Logical pagination parity fixtures (SETUP.md section 7 invariance): portrait == landscape manifests across boundary configs
parity-fixtures:
    bun run scripts/parity-fixtures.ts

# Run all checks, calibration build, all-profile sampler + contact sheets, web tests, landscape matrix and parity fixtures
check: check-fonts check-docs calibration sampler test-web
    @just check-links {{out_dir}}/calibration.pdf
    @just check-links {{out_dir}}/planner-2027-sampler-manta.pdf
    @just check-links {{out_dir}}/planner-2027-sampler-rmpro.pdf
    @just check-links {{out_dir}}/planner-2027-sampler-ipad.pdf
    @just check-links {{out_dir}}/planner-2027-sampler-nomad.pdf
    @just landscape-smoke
    @just landscape-sampler-verify
    @just landscape-templates-check
    @just parity-fixtures

# Fast landscape plumbing smoke test: one profile, sampler mode, manifest identity vs portrait sampler
landscape-smoke profile="rmpro":
    @mkdir -p {{out_dir}}
    typst compile {{font_flags}} --input profile={{profile}} --input mode=sampler --input orientation=landscape planner.typ {{out_dir}}/planner-2027-sampler-{{profile}}-landscape.pdf
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile={{profile}} --input mode=sampler --input orientation=landscape > {{out_dir}}/manifest-sampler-{{profile}}-landscape.json
    @python3 scripts/manifest_identity.py {{out_dir}}/manifest-sampler-{{profile}}-landscape.json {{out_dir}}/manifest-sampler-{{profile}}.json {{out_dir}}/planner-2027-sampler-{{profile}}-landscape.pdf
    @just check-links {{out_dir}}/planner-2027-sampler-{{profile}}-landscape.pdf
    @echo "Landscape smoke OK ({{profile}} sampler: identity, links, page count)"

# Start Diary 2027 Studio web app on http://127.0.0.1:4270 (LLM OFF by default; uses ~/.local/cf-diary)
studio port="4270":
    bun run web/cli.ts studio --port {{port}}

# Start Diary 2027 Studio with bare headless pi LLM enabled via AI Gateway
studio-llm model="" thinking="low" port="4270":
    @if [ -n "{{model}}" ]; then \
        bun run web/cli.ts studio --port {{port}} --enable-llm --llm-mode pi --llm-model "{{model}}" --llm-thinking "{{thinking}}"; \
    else \
        bun run web/cli.ts studio --port {{port}} --enable-llm --llm-mode pi --llm-thinking "{{thinking}}"; \
    fi

# Start Diary 2027 Studio with Direct OpenAI-compatible AI Gateway HTTP runner
studio-gateway model="openai/gpt-5.4" url="https://ai-gateway.us1.ddbuild.io/v1" key_env="OPENAI_API_KEY" port="4270":
    bun run web/cli.ts studio --port {{port}} --enable-llm --llm-mode gateway --llm-gateway "{{url}}" --llm-model "{{model}}" --llm-api-key-env "{{key_env}}"

# Start Diary 2027 Studio in stateless Hosted Multi-User mode locally (no Docker; browser-only storage)
studio-hosted port="4270" concurrency="2":
    bun run web/cli.ts studio --hosted --port {{port}} --build-concurrency {{concurrency}}

# Build the multi-user Hosted Mode Docker image
docker-build tag="cf-diary-hosted:latest":
    docker build -t {{tag}} .

# Run the multi-user Hosted Mode Docker container locally
docker-run port="4270" concurrency="2" tag="cf-diary-hosted:latest":
    docker run --rm -p {{port}}:4270 \
      -e CF_DIARY_BUILD_CONCURRENCY={{concurrency}} \
      -e CF_DIARY_PREVIEW_CONCURRENCY=4 \
      -e CF_DIARY_QUEUE_MAX=50 \
      {{tag}}

# Build and push the Hosted Mode Docker image to GHCR (or custom registry)
docker-push tag="latest" image="ghcr.io/codingfragments/diary":
    docker build -t "{{image}}:{{tag}}" .
    docker push "{{image}}:{{tag}}"

# Run cf-diary doctor check (verifies typst, pdftoppm, fonts, pi, and ~/.local/cf-diary)
doctor:
    bun run web/cli.ts doctor

# Run Diary Studio web server & config validation tests
test-web:
    bun test web/server.test.ts

# Remove generated build artifacts in out/
clean:
    rm -rf {{out_dir}}

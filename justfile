# Diary 2027 build orchestrator
# Run `just` to list available recipes.

set shell := ["bash", "-euo", "pipefail", "-c"]

out_dir := "out"
preview_dpi := "140"

# List all available recipes
default:
    @just --list

# Build the Phase 2 calibration PDF and PNG previews
calibration:
    @mkdir -p {{out_dir}}
    rm -f {{out_dir}}/calibration-prev-*.png
    typst compile calibration.typ {{out_dir}}/calibration.pdf
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/calibration.pdf {{out_dir}}/calibration-prev
    @ls -lh {{out_dir}}/calibration.pdf {{out_dir}}/calibration-prev-*.png

# Watch calibration.typ and recompile on save
watch-calibration:
    @mkdir -p {{out_dir}}
    typst watch calibration.typ {{out_dir}}/calibration.pdf

# Build Phase 3/4 sampler PDFs for both profiles, check manifest parity, and render PNG previews
sample:
    @mkdir -p {{out_dir}}
    rm -f {{out_dir}}/prev-sample-*.png
    typst compile --input profile=manta --input mode=sample planner.typ {{out_dir}}/planner-2027-sample-manta.pdf
    typst compile --input profile=rmpro --input mode=sample planner.typ {{out_dir}}/planner-2027-sample-rmpro.pdf
    typst eval 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=manta --input mode=sample > {{out_dir}}/manifest-sample-manta.json
    typst eval 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=rmpro --input mode=sample > {{out_dir}}/manifest-sample-rmpro.json
    @diff -u {{out_dir}}/manifest-sample-manta.json {{out_dir}}/manifest-sample-rmpro.json || { echo "ERROR: Manta and Paper Pro sample manifests differ!"; exit 1; }
    @echo "Manifest parity OK (manta == rmpro)"
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sample-manta.pdf {{out_dir}}/prev-sample-manta
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sample-rmpro.pdf {{out_dir}}/prev-sample-rmpro
    @ls -lh {{out_dir}}/planner-2027-sample-*.pdf

# Watch planner.typ sample mode for a profile (default: rmpro)
watch-sample profile="rmpro":
    @mkdir -p {{out_dir}}
    typst watch --input profile={{profile}} --input mode=sample planner.typ {{out_dir}}/planner-2027-sample-{{profile}}.pdf

# Render PNG previews for any PDF (usage: just preview out/calibration.pdf out/cal)
preview pdf prefix dpi=preview_dpi:
    pdftoppm -r {{dpi}} -png "{{pdf}}" "{{prefix}}"

# Open a PDF in Skim (auto-reloads on recompile), falling back to macOS open
skim file=(out_dir + "/planner-2027-sample-rmpro.pdf"):
    @if [ -d "$HOME/Applications/Skim.app" ]; then \
        open -a "$HOME/Applications/Skim.app" "{{file}}"; \
    elif [ -d "/Applications/Skim.app" ]; then \
        open -a "/Applications/Skim.app" "{{file}}"; \
    else \
        open "{{file}}"; \
    fi

# Verify Typst can resolve Poppins and Noto Sans Mono
check-fonts:
    @fonts="$(typst fonts)"; \
    grep -qx "Poppins" <<< "$fonts" || { echo "Missing font: Poppins"; exit 1; }; \
    grep -qx "Noto Sans Mono" <<< "$fonts" || { echo "Missing font: Noto Sans Mono"; exit 1; }; \
    echo "Fonts OK: Poppins, Noto Sans Mono"

# Verify docs/*.md contain no em/en dashes or typographic quotes (per AGENTS.md)
check-docs:
    @python3 -c 'import glob, sys; bad = ["\u2014", "\u2013", "\u2018", "\u2019", "\u201c", "\u201d"]; errs = [(p, [c for c in bad if c in open(p).read()]) for p in sorted(glob.glob("docs/*.md"))]; errs = [e for e in errs if e[1]]; print("Docs punctuation OK") if not errs else (print("Forbidden punctuation:", errs), sys.exit(1))'

# Verify internal PDF links in a compiled PDF
check-links file=(out_dir + "/planner-2027-sample-rmpro.pdf"):
    @python3 -c 'import re, sys; data = open(sys.argv[1], "rb").read(); n = len(re.findall(rb"/Subtype\s*/Link", data)); print(f"Links OK ({n} annotations) in {sys.argv[1]}") if n > 0 else (print(f"No links found in {sys.argv[1]}"), sys.exit(1))' "{{file}}"

# Run all current checks, calibration build, and dual-profile sample build
check: check-fonts check-docs calibration sample
    @just check-links {{out_dir}}/calibration.pdf
    @just check-links {{out_dir}}/planner-2027-sample-manta.pdf
    @just check-links {{out_dir}}/planner-2027-sample-rmpro.pdf

# Build full planner for all profiles (available once Phase 4 lands)
build:
    @mkdir -p {{out_dir}}
    typst compile --input profile=manta --input mode=full planner.typ {{out_dir}}/planner-2027-manta.pdf
    typst compile --input profile=rmpro --input mode=full planner.typ {{out_dir}}/planner-2027-rmpro.pdf
    typst eval 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=manta --input mode=full > {{out_dir}}/manifest-manta.json
    typst eval 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=rmpro --input mode=full > {{out_dir}}/manifest-rmpro.json
    @diff -u {{out_dir}}/manifest-manta.json {{out_dir}}/manifest-rmpro.json || { echo "ERROR: Manta and Paper Pro manifests differ!"; exit 1; }
    @cp {{out_dir}}/manifest-manta.json {{out_dir}}/manifest.json
    @echo "Full build + manifest parity OK"

# Remove generated build artifacts in out/
clean:
    rm -rf {{out_dir}}

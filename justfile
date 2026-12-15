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

# Render PNG previews for any PDF (usage: just preview out/calibration.pdf out/cal)
preview pdf prefix dpi=preview_dpi:
    pdftoppm -r {{dpi}} -png "{{pdf}}" "{{prefix}}"

# Open a PDF in Skim (auto-reloads on recompile), falling back to macOS open
skim file=(out_dir + "/calibration.pdf"):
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

# Verify internal PDF links in a compiled PDF (default: out/calibration.pdf)
check-links file=(out_dir + "/calibration.pdf"):
    @python3 -c 'import re, sys; data = open(sys.argv[1], "rb").read(); n = len(re.findall(rb"/Subtype\s*/Link", data)); print(f"Links OK ({n} annotations) in {sys.argv[1]}") if n > 0 else (print(f"No links found in {sys.argv[1]}"), sys.exit(1))' "{{file}}"

# Run all current checks and build calibration output
check: check-fonts check-docs calibration check-links

# Build full planner for all profiles (available once Phase 3 planner.typ lands)
build:
    @if [ ! -f planner.typ ]; then \
        echo "planner.typ not created yet (Phase 3). Run 'just calibration' for Phase 2."; \
        exit 1; \
    fi
    @mkdir -p {{out_dir}}
    typst compile --input profile=manta planner.typ {{out_dir}}/planner-2027-manta.pdf
    typst compile --input profile=rmpro planner.typ {{out_dir}}/planner-2027-rmpro.pdf

# Remove generated build artifacts in out/
clean:
    rm -rf {{out_dir}}

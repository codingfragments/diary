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
    rm -f {{out_dir}}/prev-sampler-*.png {{out_dir}}/contact-sheet-*.png
    typst compile {{font_flags}} --input profile=manta --input mode=sampler planner.typ {{out_dir}}/planner-2027-sampler-manta.pdf
    typst compile {{font_flags}} --input profile=rmpro --input mode=sampler planner.typ {{out_dir}}/planner-2027-sampler-rmpro.pdf
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=manta --input mode=sampler > {{out_dir}}/manifest-sampler-manta.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=rmpro --input mode=sampler > {{out_dir}}/manifest-sampler-rmpro.json
    @diff -u {{out_dir}}/manifest-sampler-manta.json {{out_dir}}/manifest-sampler-rmpro.json || { echo "ERROR: Manta and Paper Pro sampler manifests differ!"; exit 1; }
    @echo "Sampler manifest parity OK (manta == rmpro)"
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sampler-manta.pdf {{out_dir}}/prev-sampler-manta
    pdftoppm -r {{preview_dpi}} -png {{out_dir}}/planner-2027-sampler-rmpro.pdf {{out_dir}}/prev-sampler-rmpro
    bun run web/contact-sheet.ts {{out_dir}}/contact-sheet-manta.png {{out_dir}}/prev-sampler-manta-*.png
    bun run web/contact-sheet.ts {{out_dir}}/contact-sheet-rmpro.png {{out_dir}}/prev-sampler-rmpro-*.png
    @ls -lh {{out_dir}}/planner-2027-sampler-*.pdf {{out_dir}}/contact-sheet-*.png

# Watch planner.typ sampler mode for a profile (default: rmpro)
watch-sampler profile="rmpro":
    @mkdir -p {{out_dir}}
    typst watch {{font_flags}} --input profile={{profile}} --input mode=sampler planner.typ {{out_dir}}/planner-2027-sampler-{{profile}}.pdf

# Build Complete Kit (Full Diary + Combined Headerless Templates + Individual Templates ZIPs + Complete Bundle ZIP)
build-all config="2027" profiles="manta,rmpro":
    bun run web/cli.ts build --config {{config}} --profile {{profiles}} --mode all --out {{out_dir}}

# Build full 2027 planner for both profiles with strict link checks, manifest parity, geometry/safe-zone verification, and freeze guard
build config="config/2027.yaml":
    @mkdir -p {{out_dir}}
    typst compile {{font_flags}} --input profile=manta --input config={{config}} --input mode=full planner.typ {{out_dir}}/planner-2027-manta.pdf
    typst compile {{font_flags}} --input profile=rmpro --input config={{config}} --input mode=full planner.typ {{out_dir}}/planner-2027-rmpro.pdf
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=manta --input config={{config}} --input mode=full > {{out_dir}}/manifest-manta.json
    typst eval {{font_flags}} 'query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))' --in planner.typ --input profile=rmpro --input config={{config}} --input mode=full > {{out_dir}}/manifest-rmpro.json
    @diff -u {{out_dir}}/manifest-manta.json {{out_dir}}/manifest-rmpro.json || { echo "ERROR: Manta and Paper Pro manifests differ!"; exit 1; }
    @cp {{out_dir}}/manifest-manta.json {{out_dir}}/manifest.json
    @python3 -c 'import json; m = json.load(open("{{out_dir}}/manifest.json")); n = len(m); assert n > 0, "Empty manifest"; assert [x["page"] for x in m] == list(range(1, n + 1)), "Page numbering gap/overflow detected!"; assert len({x["id"] for x in m}) == n, "Duplicate page label detected!"; print(f"Full manifest OK: {n} unique labels, exact 1..{n} page sequence, manta == rmpro")'
    @python3 scripts/verify_pdf.py {{out_dir}}
    @if [ "{{config}}" = "config/2027.yaml" ] && [ -f manifest.frozen.json ]; then \
        python3 scripts/freeze_check.py manifest.frozen.json {{out_dir}}/manifest.json; \
    fi
    @ls -lh {{out_dir}}/planner-2027-manta.pdf {{out_dir}}/planner-2027-rmpro.pdf {{out_dir}}/manifest.json

# Run deep PDF verification on built full PDFs (geometry, link rects, toolbar/corner/bottom-bar safe zones, parity)
verify:
    python3 scripts/verify_pdf.py {{out_dir}}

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
    cp {{out_dir}}/planner-2027-manta.pdf {{out_dir}}/planner-2027-rmpro.pdf {{out_dir}}/manifest.json config/2027.yaml "$target/"; \
    [ -f manifest.frozen.json ] && cp manifest.frozen.json "$target/" || true; \
    cp -R profiles "$target/profiles"; \
    (cd "$target" && shasum -a 256 planner-2027-manta.pdf planner-2027-rmpro.pdf manifest.json > SHA256SUMS.txt); \
    echo "Backup created at $target"; \
    ls -lh "$target"

# Export enabled templates as standalone headerless PDFs (combined + ZIP of individual PDFs)
templates config="config/2027.yaml":
    @mkdir -p {{out_dir}}
    typst compile {{font_flags}} --input profile=manta --input config={{config}} --input mode=templates planner.typ {{out_dir}}/templates-2027-manta-no-header.pdf
    typst compile {{font_flags}} --input profile=rmpro --input config={{config}} --input mode=templates planner.typ {{out_dir}}/templates-2027-rmpro-no-header.pdf
    @python3 -c 'import os, subprocess, tempfile, zipfile; \
    slugs = subprocess.check_output(["typst", "eval", "yaml(\"{{config}}\").at(\"options\", default: (:)).at(\"enabled_templates\", default: ())"]).decode(); \
    import json; slugs = json.loads(slugs); \
    [ ( \
      d := tempfile.mkdtemp(), \
      [subprocess.check_call(["typst", "compile", "--font-path", "assets/fonts", "--input", f"profile={p}", "--input", "config={{config}}", "--input", "mode=page", "--input", f"page_type=tpl-bare:{s}", "planner.typ", os.path.join(d, f"{s}-{p}.pdf")]) for s in slugs], \
      (z := zipfile.ZipFile(f"{{out_dir}}/templates-2027-{p}-individual.zip", "w", zipfile.ZIP_DEFLATED)), \
      [z.write(os.path.join(d, f"{s}-{p}.pdf"), arcname=f"{s}-{p}.pdf") for s in slugs], \
      z.close() \
    ) for p in ("manta", "rmpro") ]'
    @ls -lh {{out_dir}}/templates-2027-*-no-header.pdf {{out_dir}}/templates-2027-*-individual.zip

# Export ALL 18 templates as standalone headerless PDFs (combined + ZIP of individual PDFs), even when disabled in diary
templates-all config="config/2027.yaml":
    @mkdir -p {{out_dir}}
    typst compile {{font_flags}} --input profile=manta --input config={{config}} --input mode=templates-all planner.typ {{out_dir}}/templates-2027-all-manta-no-header.pdf
    typst compile {{font_flags}} --input profile=rmpro --input config={{config}} --input mode=templates-all planner.typ {{out_dir}}/templates-2027-all-rmpro-no-header.pdf
    @python3 -c 'import json, os, subprocess, tempfile, zipfile; \
    slugs = json.loads(subprocess.check_output(["typst", "eval", "import \"pages/templates.typ\": TEMPLATE_CATALOG; TEMPLATE_CATALOG.map(t => t.slug)"]).decode()); \
    [ ( \
      d := tempfile.mkdtemp(), \
      [subprocess.check_call(["typst", "compile", "--font-path", "assets/fonts", "--input", f"profile={p}", "--input", "config={{config}}", "--input", "mode=page", "--input", f"page_type=tpl-bare:{s}", "planner.typ", os.path.join(d, f"{s}-{p}.pdf")]) for s in slugs], \
      (z := zipfile.ZipFile(f"{{out_dir}}/templates-2027-all-{p}-individual.zip", "w", zipfile.ZIP_DEFLATED)), \
      [z.write(os.path.join(d, f"{s}-{p}.pdf"), arcname=f"{s}-{p}.pdf") for s in slugs], \
      z.close() \
    ) for p in ("manta", "rmpro") ]'
    @ls -lh {{out_dir}}/templates-2027-all-*-no-header.pdf {{out_dir}}/templates-2027-all-*-individual.zip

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

# Run all checks, calibration build, dual-profile sampler + contact sheets, and web tests
check: check-fonts check-docs calibration sampler test-web
    @just check-links {{out_dir}}/calibration.pdf
    @just check-links {{out_dir}}/planner-2027-sampler-manta.pdf
    @just check-links {{out_dir}}/planner-2027-sampler-rmpro.pdf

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

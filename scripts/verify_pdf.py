#!/usr/bin/env python3
"""Deep PDF verification for Diary 2027.

Geometry, link counts, toolbar/corner/bottom-bar safe zones and minimum tap
dimensions, in BOTH orientations (SETUP.md section 7):

    python3 scripts/verify_pdf.py [out_dir] [portrait|landscape]

Portrait checks the frozen planner build (planner-2027-<profile>.pdf); landscape
checks planner-2027-<profile>-landscape.pdf. Landscape device geometry is
PROVISIONAL (verify markers in SETUP.md section 7): the verifier enforces that
the renderer complies with the currently specified geometry, not that the
geometry has been calibrated on device.

The minimum-dimension audit (every link rect at least 20 x 20 pt) compares
against a measured baseline of the shipped portrait build's known undersized
populations. Portrait fails on unknown shapes or count increases; landscape
fails on unknown shapes, month-tab regressions and any landscape-specific
undersized layout, and reports the inherited shared-chrome debt separately.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

PROFILES = ("manta", "rmpro", "ipad", "nomad")
PAGE_SIZES = {"portrait": (460.8, 614.4), "landscape": (614.4, 460.8)}
SUFFIX = {"portrait": "", "landscape": "-landscape"}
MIN_TAP_PT = 20.0
DIM_EPS_PT = 0.01
SIZE_TOL_PT = 0.2

# Calibrated safe-zone rules from docs/SETUP.md section 4 & profiles/*.yaml.
# PDF coordinates have origin at bottom-left. Landscape uses the same
# clearances against the swapped page bounds (provisional, verify on device).
SAFE_RULES = {
    "manta": {"min_x": 39.5, "min_y_pdf": 29.5, "top_right_corner_pt": 0.0},
    "nomad": {"min_x": 39.5, "min_y_pdf": 29.5, "top_right_corner_pt": 0.0},
    "rmpro": {"min_x": 42.0, "min_y_pdf": 29.5, "top_right_corner_pt": 42.5},
    "ipad": {"min_x": 42.0, "min_y_pdf": 29.5, "top_right_corner_pt": 42.5},
}

LINK_RE = re.compile(rb"/Subtype\s*/Link.*?/Rect\s*\[\s*([0-9.\-]+)\s+([0-9.\-]+)\s+([0-9.\-]+)\s+([0-9.\-]+)\s*\]", re.S)
LINK_DECL_RE = re.compile(rb"/Subtype\s*/Link")

# Measured baseline of undersized link populations (min side < 20 pt) in the
# SHIPPED portrait full build (569 pages, 17,688 rects, 8,153 undersized).
# Widths differ slightly between manta/nomad and rmpro/ipad; matching uses a
# small tolerance. Counts are enforced only for the shipped 569-page config;
# other configs get signature allowlisting with reporting only.
# (w, h, expected count, description)
PORTRAIT_BASELINE = [
    (15.5, 20.0, 6828, "top-nav month tab boxes"),
    (15.1, 12.54, 365, "year mini-month day cells"),
    (9.3, 18.0, 365, "month-habits day headers"),
    (100.0, 11.0, 271, "week mini-month week rows"),
    (44.9, 9.28, 104, "week prev/next text links"),
    (18.0, 12.54, 61, "year mini-month week numbers"),
    (98.0, 10.0, 53, "week mini-month month titles"),
    (18.6, 20.0, 40, "May footer breadcrumbs"),
    (48.9, 9.28, 22, "month prev/next text links"),
    (123.85, 13.0, 12, "year mini-month month headers"),
    (17.96, 20.0, 12, "month quarter-indicator pills"),
    (32.6, 9.28, 8, "quarter + tv-log prev/next text links"),
    (14.4, 20.0, 4, "quarter footer breadcrumbs"),
    (24.5, 9.28, 2, "year header text links"),
    (28.6, 9.28, 2, "goals header text links"),
    (19.4, 20.0, 1, "year TV pill"),
    (61.2, 9.28, 1, "year overview text link"),
    (36.7, 9.28, 1, "reading header text link"),
    (53.0, 9.28, 1, "reading-log header text link"),
]

# Shared chrome populations that also persist in landscape (522 rects in the
# shipped build). Reported as inherited debt in landscape; they are NOT covered
# by the documented landscape interaction exceptions (those concern spacing
# and Year-index link granularity, not target dimensions).
SHARED_CHROME = PORTRAIT_BASELINE[3:] + PORTRAIT_BASELINE[11:12]  # rows after month tabs/year/habits
SHARED_CHROME = [
    (100.0, 11.0, 271, "week mini-month week rows"),
    (44.9, 9.28, 104, "week prev/next text links"),
    (18.6, 20.0, 40, "May footer breadcrumbs"),
    (48.9, 9.28, 22, "month prev/next text links"),
    (17.96, 20.0, 12, "month quarter-indicator pills"),
    (32.6, 9.28, 8, "quarter + tv-log prev/next text links"),
    (14.4, 20.0, 4, "quarter footer breadcrumbs"),
    (24.5, 9.28, 2, "year header text links"),
    (28.6, 9.28, 2, "goals header text links"),
    (98.0, 10.0, 53, "week mini-month month titles"),
    (19.4, 20.0, 1, "year TV pill"),
    (61.2, 9.28, 1, "year overview text link"),
    (36.7, 9.28, 1, "reading header text link"),
    (53.0, 9.28, 1, "reading-log header text link"),
]
assert sum(c for _, _, c, _ in SHARED_CHROME) == 522

MATCH_TOL_W = 0.45  # covers profile width deltas (e.g. year month headers 124.27 manta vs 123.43 rmpro)
MATCH_TOL_H = 0.12


def match_family(w: float, h: float, table) -> tuple[str, int] | None:
    for ew, eh, count, desc in table:
        if abs(w - ew) <= MATCH_TOL_W and abs(h - eh) <= MATCH_TOL_H:
            return desc, count
    return None


def check_pdf(pdf_path: Path, profile: str, manifest_path: Path, orientation: str) -> list[str]:
    errors: list[str] = []
    if not pdf_path.exists():
        return [f"Missing PDF: {pdf_path}"]
    if not manifest_path.exists():
        return [f"Missing manifest: {manifest_path}"]

    page_w, page_h = PAGE_SIZES[orientation]

    info = subprocess.check_output(["pdfinfo", str(pdf_path)], text=True)
    m_pages = re.search(r"Pages:\s+(\d+)", info)
    m_size = re.search(r"Page size:\s+([0-9.]+)\s+x\s+([0-9.]+)\s+pts", info)
    pages = int(m_pages.group(1)) if m_pages else 0
    w_pt = float(m_size.group(1)) if m_size else 0.0
    h_pt = float(m_size.group(2)) if m_size else 0.0

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    shipped_config = len(manifest) == 569
    if pages != len(manifest):
        errors.append(f"{pdf_path.name}: PDF pages ({pages}) != manifest length ({len(manifest)})")
    if abs(w_pt - page_w) > SIZE_TOL_PT or abs(h_pt - page_h) > SIZE_TOL_PT:
        errors.append(f"{pdf_path.name}: unexpected page size {w_pt}x{h_pt} pt (expected {page_w}x{page_h})")

    data = pdf_path.read_bytes()
    rules = SAFE_RULES[profile]
    link_count = 0
    decl_count = len(LINK_DECL_RE.findall(data))
    left_violations = bottom_violations = corner_violations = oob_violations = 0
    samples: list[str] = []
    undersized: Counter = Counter()
    undersized_unmatched: Counter = Counter()

    for m in LINK_RE.finditer(data):
        link_count += 1
        x1, y1, x2, y2 = (float(m.group(i)) for i in range(1, 5))
        w, h = x2 - x1, y2 - y1
        if x1 < 0 or y1 < 0 or x2 > page_w + 0.5 or y2 > page_h + 0.5:
            oob_violations += 1
            if len(samples) < 5:
                samples.append(f"OOB rect [{x1:.1f}, {y1:.1f}, {x2:.1f}, {y2:.1f}]")
        if x1 < rules["min_x"]:
            left_violations += 1
            if len(samples) < 5:
                samples.append(f"Left-toolbar intrusion x1={x1:.1f} < {rules['min_x']} rect=[{x1:.1f},{y1:.1f},{x2:.1f},{y2:.1f}]")
        if y1 < rules["min_y_pdf"]:
            bottom_violations += 1
            if len(samples) < 5:
                samples.append(f"Bottom-bar intrusion y1={y1:.1f} < {rules['min_y_pdf']} rect=[{x1:.1f},{y1:.1f},{x2:.1f},{y2:.1f}]")
        tr_pt = rules.get("top_right_corner_pt", 0.0)
        if tr_pt > 0 and x2 > page_w - tr_pt and y2 > page_h - tr_pt:
            corner_violations += 1
            if len(samples) < 5:
                samples.append(f"Top-right corner intrusion rect=[{x1:.1f},{y1:.1f},{x2:.1f},{y2:.1f}]")

        if w <= 0 or h <= 0:
            errors.append(f"{pdf_path.name}: nonpositive link rect [{x1:.1f},{y1:.1f},{x2:.1f},{y2:.1f}]")
            continue
        if w < MIN_TAP_PT - DIM_EPS_PT or h < MIN_TAP_PT - DIM_EPS_PT:
            key = (round(w, 2), round(h, 2))
            undersized[key] += 1
            if orientation == "portrait":
                if match_family(w, h, PORTRAIT_BASELINE) is None:
                    undersized_unmatched[key] += 1
            else:
                if match_family(w, h, SHARED_CHROME) is None:
                    undersized_unmatched[key] += 1

    if link_count == 0:
        errors.append(f"{pdf_path.name}: 0 link annotations found")
    if decl_count != link_count:
        errors.append(f"{pdf_path.name}: {decl_count} /Subtype /Link declarations but {link_count} rects extracted (extractor miss)")

    if oob_violations:
        errors.append(f"{pdf_path.name}: {oob_violations} out-of-bounds link rects")
    if left_violations:
        errors.append(f"{pdf_path.name}: {left_violations} link rects intrude into left toolbar zone (x < {rules['min_x']} pt)")
    if bottom_violations:
        errors.append(f"{pdf_path.name}: {bottom_violations} link rects intrude into bottom bar zone (y < {rules['min_y_pdf']} pt)")
    if corner_violations:
        errors.append(f"{pdf_path.name}: {corner_violations} link rects intrude into top-right 15x15 mm corner")
    if samples:
        errors.append("  Sample violations: " + "; ".join(samples))

    # ---- Minimum tap dimension audit ----
    total_undersized = sum(undersized.values())
    if orientation == "portrait":
        if undersized_unmatched:
            errors.append(f"{pdf_path.name}: {sum(undersized_unmatched.values())} undersized rects do NOT match any known portrait baseline family:")
            for (w, h), c in undersized_unmatched.most_common(8):
                errors.append(f"    {c} x {w}x{h} pt")
        if shipped_config:
            for ew, eh, count, desc in PORTRAIT_BASELINE:
                actual = sum(c for (w, h), c in undersized.items() if abs(w - ew) <= MATCH_TOL_W and abs(h - eh) <= MATCH_TOL_H)
                if actual > count:
                    errors.append(f"{pdf_path.name}: baseline family '{desc}' grew: {actual} > {count}")
        debt = ", ".join(f"{c} {d}" for _, _, c, d in PORTRAIT_BASELINE if c)
    else:
        if undersized_unmatched:
            errors.append(f"{pdf_path.name}: {sum(undersized_unmatched.values())} undersized rects beyond the known shared-chrome debt:")
            for (w, h), c in undersized_unmatched.most_common(8):
                errors.append(f"    {c} x {w}x{h} pt")
        # Month-tab regression guard: L5 widened tabs to 22.5 pt; any 15.5x20 population is a regression.
        tab_regs = sum(c for (w, h), c in undersized.items() if abs(w - 15.5) <= 0.35 and abs(h - 20.0) <= 0.12)
        if tab_regs:
            errors.append(f"{pdf_path.name}: {tab_regs} month-tab rects at ~15.5x20 pt (landscape tabs must stay >= 20 pt)")
        debt = ", ".join(f"{c} {d}" for _, _, c, d in SHARED_CHROME)

    size_mb = pdf_path.stat().st_size / (1024 * 1024)
    geo_note = " (provisional landscape geometry, verify on device)" if orientation == "landscape" else ""
    print(
        f"Verified {pdf_path.name}: {pages} pages ({w_pt:.1f}x{h_pt:.1f} pt), {size_mb:.2f} MB, "
        f"{link_count} link rects audited{geo_note}"
    )
    if total_undersized:
        print(f"  undersized (<{MIN_TAP_PT} pt): {total_undersized} rects; inherited known populations: {debt}")
    else:
        print(f"  undersized (<{MIN_TAP_PT} pt): 0 rects")
    return errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("out_dir", nargs="?", default="out")
    ap.add_argument("orientation", nargs="?", default="portrait", choices=["portrait", "landscape"])
    args = ap.parse_args()
    out_dir = Path(args.out_dir)
    orientation = args.orientation
    suffix = SUFFIX[orientation]

    all_errors: list[str] = []
    manifests = {}
    for prof in PROFILES:
        pdf = out_dir / f"planner-2027-{prof}{suffix}.pdf"
        man = out_dir / f"manifest-{prof}{suffix}.json"
        if not pdf.exists() and not man.exists():
            print(f"Skipped {prof}: no {pdf.name} / {man.name} in {out_dir} (build them first)")
            continue
        all_errors.extend(check_pdf(pdf, prof, man, orientation))
        if man.exists():
            manifests[prof] = json.loads(man.read_text(encoding="utf-8"))

    ref = manifests.get("manta")
    if ref is not None:
        for prof, m in manifests.items():
            if prof != "manta" and m != ref:
                all_errors.append(f"Manifest mismatch between manta and {prof} ({orientation})!")

    if all_errors:
        print(f"PDF VERIFICATION FAILED ({orientation}):", file=sys.stderr)
        for e in all_errors:
            print(f"  - {e}", file=sys.stderr)
        return 1
    print(f"All geometry, toolbar/corner/bottom-bar safe zones, link rects, tap dimensions, and profile parity checks PASSED ({orientation})!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

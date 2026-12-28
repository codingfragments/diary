#!/usr/bin/env python3
"""Deep PDF verification for Diary 2027 (geometry, link counts, toolbar/corner/bottom-bar safe zones)."""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

PAGE_W = 460.8
PAGE_H = 614.4

# Calibrated safe-zone rules from docs/SETUP.md section 4 & profiles/*.yaml
# PDF coordinates have origin at bottom-left (y=0 at bottom edge, y=614.4 at top edge).
SAFE_RULES = {
    "manta": {
        "min_x": 39.5,        # left toolbar clearance (40.0 pt margin, 0.5 pt tolerance)
        "max_x": PAGE_W - 20.0,
        "min_y_pdf": 29.5,    # Manta bottom bar clearance (30.0 pt bottom margin)
        "top_right_corner_mm": 0.0,  # Manta has no top-right close button
    },
    "rmpro": {
        "min_x": 42.0,        # Paper Pro 12 mm left toolbar + buffer (42.5 pt margin)
        "max_x": PAGE_W - 20.0,
        "min_y_pdf": 29.5,    # Unified 30 pt bottom clearance
        "top_right_corner_pt": 42.5,  # Paper Pro top-right 15x15 mm close (x) button
    },
    "ipad": {
        # Mirrors rmpro: same margins/zones; GoodNotes tool rail is a translucent
        # overlay that hides in full-screen mode, so rmpro clearances are safe.
        "min_x": 42.0,
        "max_x": PAGE_W - 20.0,
        "min_y_pdf": 29.5,
        "top_right_corner_pt": 42.5,
    },
}

LINK_RE = re.compile(rb"/Subtype\s*/Link.*?/Rect\s*\[\s*([0-9.\-]+)\s+([0-9.\-]+)\s+([0-9.\-]+)\s+([0-9.\-]+)\s*\]", re.S)


def check_pdf(pdf_path: Path, profile: str, manifest_path: Path) -> list[str]:
    errors: list[str] = []
    if not pdf_path.exists():
        return [f"Missing PDF: {pdf_path}"]

    # 1. Verify page count and page size via pdfinfo
    info = subprocess.check_output(["pdfinfo", str(pdf_path)], text=True)
    m_pages = re.search(r"Pages:\s+(\d+)", info)
    m_size = re.search(r"Page size:\s+([0-9.]+)\s+x\s+([0-9.]+)\s+pts", info)
    pages = int(m_pages.group(1)) if m_pages else 0
    w_pt = float(m_size.group(1)) if m_size else 0.0
    h_pt = float(m_size.group(2)) if m_size else 0.0

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if pages != len(manifest):
        errors.append(f"{pdf_path.name}: PDF pages ({pages}) != manifest length ({len(manifest)})")
    if abs(w_pt - PAGE_W) > 0.2 or abs(h_pt - PAGE_H) > 0.2:
        errors.append(f"{pdf_path.name}: unexpected page size {w_pt}x{h_pt} pt (expected {PAGE_W}x{PAGE_H})")

    # 2. Audit every single /Link annotation Rect against calibrated toolbar/corner/bottom-bar zones
    data = pdf_path.read_bytes()
    rules = SAFE_RULES[profile]
    link_count = 0
    left_violations = 0
    bottom_violations = 0
    corner_violations = 0
    oob_violations = 0
    samples: list[str] = []

    for m in LINK_RE.finditer(data):
        link_count += 1
        x1, y1, x2, y2 = (float(m.group(i)) for i in range(1, 5))
        if x1 < 0 or y1 < 0 or x2 > PAGE_W + 0.5 or y2 > PAGE_H + 0.5:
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
        if tr_pt > 0 and x2 > PAGE_W - tr_pt and y2 > PAGE_H - tr_pt:
            corner_violations += 1
            if len(samples) < 5:
                samples.append(f"Top-right corner intrusion rect=[{x1:.1f},{y1:.1f},{x2:.1f},{y2:.1f}]")

    if link_count == 0:
        errors.append(f"{pdf_path.name}: 0 link annotations found")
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

    size_mb = pdf_path.stat().st_size / (1024 * 1024)
    print(f"Verified {pdf_path.name}: {pages} pages ({w_pt:.1f}x{h_pt:.1f} pt), {size_mb:.2f} MB, {link_count} link rects audited")
    return errors


def main() -> int:
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("out")
    all_errors: list[str] = []
    for prof in ("manta", "rmpro", "ipad"):
        pdf = out_dir / f"planner-2027-{prof}.pdf"
        man = out_dir / f"manifest-{prof}.json"
        all_errors.extend(check_pdf(pdf, prof, man))

    # Cross-profile manifest parity
    manifests = {
        prof: json.loads((out_dir / f"manifest-{prof}.json").read_text(encoding="utf-8"))
        for prof in ("manta", "rmpro", "ipad")
    }
    if manifests["manta"] != manifests["rmpro"]:
        all_errors.append("Manifest mismatch between manta and rmpro!")
    if manifests["manta"] != manifests["ipad"]:
        all_errors.append("Manifest mismatch between manta and ipad!")

    if all_errors:
        print("PDF VERIFICATION FAILED:", file=sys.stderr)
        for e in all_errors:
            print(f"  - {e}", file=sys.stderr)
        return 1
    print("All geometry, toolbar/corner/bottom-bar safe zones, link rects, and profile parity checks PASSED!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

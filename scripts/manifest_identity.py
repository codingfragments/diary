#!/usr/bin/env python3
"""Ordered manifest identity check (SETUP.md section 7).

Landscape manifests must equal their portrait counterpart as an ordered list of
(id, page) records: same pages, same order, same numbering. This is stricter
than freeze_check.py, which deliberately permits pages appended after the
frozen range. Also verifies ids are unique, pages run exactly 1..N, and
(optionally, when given a PDF) that the physical PDF page count equals N.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path


def load(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))


def check_identity(a_path: Path, b_path: Path) -> int:
    a = load(a_path)
    b = load(b_path)
    label = f"{a_path} vs {b_path}"
    if a == b:
        n = len(a)
        assert n > 0, f"Manifest is empty: {a_path}"
        if [x["page"] for x in a] != list(range(1, n + 1)):
            print(f"IDENTITY FAILED: page numbering is not exactly 1..{n} in {a_path}", file=sys.stderr)
            return 1
        if len({x["id"] for x in a}) != n:
            print(f"IDENTITY FAILED: duplicate page ids in {a_path}", file=sys.stderr)
            return 1
        print(f"Manifest identity OK: {n} ordered pages, {label}")
        return 0
    print(f"IDENTITY FAILED: {label}", file=sys.stderr)
    for i, (x, y) in enumerate(zip(b, a)):
        if x != y:
            print(f"  first difference at record {i}: {x} -> {y}", file=sys.stderr)
            break
    if len(a) != len(b):
        print(f"  length differs: {len(b)} -> {len(a)} records", file=sys.stderr)
    return 1


def check_pdf_pages(pdf_path: Path, manifest_path: Path) -> int:
    m = load(manifest_path)
    n = len(m)
    info = subprocess.check_output(["pdfinfo", str(pdf_path)], text=True)
    match = re.search(r"Pages:\s+(\d+)", info)
    pages = int(match.group(1)) if match else -1
    if pages != n:
        print(f"PAGE COUNT FAILED: {pdf_path} has {pages} pages, manifest lists {n}", file=sys.stderr)
        return 1
    print(f"PDF page count OK: {pages} pages matches {manifest_path}")
    return 0


if __name__ == "__main__":
    if len(sys.argv) < 3 or len(sys.argv) > 4:
        print("Usage: manifest_identity.py <a.json> <b.json> [<pdf>]", file=sys.stderr)
        raise SystemExit(2)
    rc = check_identity(Path(sys.argv[1]), Path(sys.argv[2]))
    if rc == 0 and len(sys.argv) == 4:
        rc = check_pdf_pages(Path(sys.argv[3]), Path(sys.argv[1]))
    raise SystemExit(rc)

#!/usr/bin/env python3
"""Phase 6 Freeze Guard: fails if a new build removes, reorders, or shifts any frozen page."""

from __future__ import annotations

import json
import sys
from pathlib import Path


def check_freeze(frozen_path: Path, current_path: Path) -> int:
    if not frozen_path.exists():
        print(f"No frozen manifest at {frozen_path} (pre-freeze mode). Skipping freeze check.")
        return 0
    if not current_path.exists():
        print(f"ERROR: current manifest not found: {current_path}", file=sys.stderr)
        return 1

    frozen = json.loads(frozen_path.read_text(encoding="utf-8"))
    current = json.loads(current_path.read_text(encoding="utf-8"))

    frozen_map = {item["id"]: item["page"] for item in frozen}
    current_map = {item["id"]: item["page"] for item in current}

    removed: list[tuple[str, int]] = []
    moved: list[tuple[str, int, int]] = []

    for lbl, f_page in frozen_map.items():
        if lbl not in current_map:
            removed.append((lbl, f_page))
        elif current_map[lbl] != f_page:
            moved.append((lbl, f_page, current_map[lbl]))

    max_frozen_page = max((item["page"] for item in frozen), default=0)
    inserted_inside = [
        (item["id"], item["page"])
        for item in current
        if item["id"] not in frozen_map and item["page"] <= max_frozen_page
    ]
    appended_end = [
        (item["id"], item["page"])
        for item in current
        if item["id"] not in frozen_map and item["page"] > max_frozen_page
    ]

    if removed or moved or inserted_inside:
        print("FREEZE CHECK FAILED: page order drift detected against frozen manifest!", file=sys.stderr)
        if removed:
            print(f"  Removed frozen pages ({len(removed)}): {removed[:10]}", file=sys.stderr)
        if moved:
            print(f"  Shifted/reordered frozen pages ({len(moved)}): {moved[:10]}", file=sys.stderr)
        if inserted_inside:
            print(f"  Pages inserted inside frozen range 1..{max_frozen_page} ({len(inserted_inside)}): {inserted_inside[:10]}", file=sys.stderr)
        return 1

    if appended_end:
        print(f"Freeze check OK: all {len(frozen)} frozen pages match 1:1 (note: {len(appended_end)} new page(s) appended after page {max_frozen_page}).")
    else:
        print(f"Freeze check OK: exact 1:1 match across all {len(frozen)} frozen pages.")
    return 0


if __name__ == "__main__":
    frozen_p = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("manifest.frozen.json")
    current_p = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("out/manifest.json")
    raise SystemExit(check_freeze(frozen_p, current_p))

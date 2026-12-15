# Diary 2027

My own planner and diary for 2027, made for e-paper tablets: the Supernote Manta and the reMarkable Paper Pro.

It is one long PDF with tappable navigation. From any page you can jump to the year, a month, a week or a day, and to project and area pages. You write on it with the pen like on any PDF.

The pages are generated from code and a few settings files, so the layout can be tuned per device without drawing anything by hand.

## Status

Early. There is a prototype of the day page and week page for 15 January 2027 in two versions:

- `samples/planner-2027-sample-manta.pdf`: black and white, for the Supernote Manta
- `samples/planner-2027-sample-rmpro.pdf`: with a blue accent, for the reMarkable Paper Pro

The PNG files next to them are previews.

## Try the sample on a device

- Supernote: copy the PDF into the `Document` folder (USB or Supernote Partner app), open it from Documents.
- reMarkable: drag the PDF into the reMarkable desktop app or use the USB web interface, then open it.

Tap the week strip on the day page or the Friday card on the week page to test the links.

## Regenerate the sample

Needs Python 3 with ReportLab and the Poppins and Noto Sans Mono fonts.

```
python3 prototype/planner_sample.py samples
```

Font paths in the script point to a Linux sandbox. On a Mac, change them to where the fonts are installed (for example `~/Library/Fonts`).

## Where things are

| Path | What |
|---|---|
| `docs/SUMMARY.md` | What was discussed and decided |
| `docs/PLAN.md` | Steps and dates to a finished planner before 1 January |
| `docs/SETUP.md` | Page layout, page types, toolbar areas to avoid, navigation |
| `AGENTS.md` | Instructions for coding agents working on this |
| `prototype/` | The sample generator |
| `samples/` | Sample PDFs and previews |

## Next steps

See `docs/PLAN.md`. The next things are: decide what goes on each page, measure the toolbar areas on both devices with a calibration page, then move the generator to Typst.

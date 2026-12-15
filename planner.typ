// Diary 2027 Typst entry point.
// Compile:
//   typst compile --input profile=manta --input mode=sample planner.typ out/planner-2027-sample-manta.pdf
//   typst compile --input profile=rmpro --input mode=sample planner.typ out/planner-2027-sample-rmpro.pdf

#import "lib/calendar.typ": iso-week-info, holidays-map
#import "lib/nav.typ": lbl-week, lbl-day
#import "pages/day.typ": day-page
#import "pages/week.typ": week-page

#let profile-name = sys.inputs.at("profile", default: "rmpro")
#let build-mode = sys.inputs.at("mode", default: "sample")

#let cfg = yaml("config/2027.yaml")
#let prof = yaml("profiles/" + profile-name + ".yaml")
#let hols = holidays-map(cfg)

#set document(
  title: "Diary " + str(cfg.year) + " (" + prof.device + ")",
)
#set page(
  width: prof.page.width_pt * 1pt,
  height: prof.page.height_pt * 1pt,
  margin: 0pt,
  fill: rgb(prof.colors.base),
)
#set text(font: prof.fonts.sans, size: 8pt, fill: rgb(prof.colors.ink))

// Phase 3 sample build: 4 cross-linked pages demonstrating all Phase 3 templates
// (Week 02 + Fri 15 Jan weekday + Sat 16 Jan weekend + Mon 18 Jan holiday weekday).
#if build-mode == "sample" {
  let d-fri = datetime(year: 2027, month: 1, day: 15)
  let d-sat = datetime(year: 2027, month: 1, day: 16)
  let d-mon = datetime(year: 2027, month: 1, day: 18)
  let w02 = iso-week-info(d-fri)
  let w03 = iso-week-info(d-mon)

  let avail = (
    lbl-week(w02.iso_year, w02.iso_week),
    lbl-day(d-fri),
    lbl-day(d-sat),
    lbl-day(d-mon),
  )

  week-page(prof, cfg, w02, prev-week-lbl: none, next-week-lbl: none, holidays-by-date: hols, available: avail)
  pagebreak()
  day-page(prof, cfg, d-fri, holidays-by-date: hols, available: avail)
  pagebreak()
  day-page(prof, cfg, d-sat, holidays-by-date: hols, available: avail)
  pagebreak()
  day-page(prof, cfg, d-mon, holidays-by-date: hols, available: avail)
} else {
  panic("Full-year build mode ('" + build-mode + "') lands in Phase 4 once all 10 page templates exist. Use mode=sample for Phase 3.")
}

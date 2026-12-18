// Stable label scheme, safe internal link helper, and manifest page tagging.
// Matches docs/SETUP.md section 5 exactly. Never link by page number.

#import "calendar.typ": pad2, iso-date

#let lbl-year(year) = "year-" + str(year)
#let lbl-month(year, month) = "month-" + str(year) + "-" + pad2(month)
#let lbl-week(iso-year, iso-week) = "week-" + str(iso-year) + "-W" + pad2(iso-week)
#let lbl-day(d) = "day-" + iso-date(d)
#let lbl-day-notes(d) = "notes-day-" + iso-date(d)
#let lbl-custom(slug) = "custom-" + slug

#let lbl-projects() = "projects"
#let lbl-project(slug) = "project-" + slug
#let lbl-project-note(slug, n) = "notes-project-" + slug + "-" + pad2(n)

#let lbl-areas() = "areas"
#let lbl-area(slug) = "area-" + slug
#let lbl-area-note(slug, n) = "notes-area-" + slug + "-" + pad2(n)

#let lbl-notes-index() = "notes-index"
#let lbl-notes-pool(n) = "notes-pool-" + pad2(n)

#let lbl-year-goals(year) = "year-goals-" + str(year)
#let lbl-reading-log(year) = "reading-log-" + str(year)
#let lbl-tv-log(year) = "tv-log-" + str(year)
#let lbl-quarter(year, q) = "quarter-" + str(year) + "-Q" + str(q)
#let lbl-month-habits(year, month) = "month-habits-" + str(year) + "-" + pad2(month)
#let lbl-month-fitness(year, month) = "month-fitness-" + str(year) + "-" + pad2(month)
#let lbl-month-gratitude(year, month) = "month-gratitude-" + str(year) + "-" + pad2(month)
#let lbl-month-review(year, month) = "month-review-" + str(year) + "-" + pad2(month)

#let lbl-templates-index() = "templates"
#let lbl-templates-index-page(n) = if n <= 1 { "templates" } else { "templates-" + str(n) }
#let lbl-template(slug) = "template-" + slug

#let lbl-hub() = "hub"
#let lbl-crafted-page(slug) = "crafted-" + slug
#let lbl-crafted-quarter(slug, year, q) = "crafted-" + slug + "-" + str(year) + "-Q" + str(q)
#let lbl-crafted-month(slug, year, month) = "crafted-" + slug + "-" + str(year) + "-" + pad2(month)
#let lbl-crafted-week(slug, iso-year, iso-week) = "crafted-" + slug + "-" + str(iso-year) + "-W" + pad2(iso-week)

// Stamp a page's semantic label and emit a queryable manifest marker.
// Extract manifest with: typst query planner.typ "<planner-page>"
#let page-anchor(id) = {
  place(top + left, {
    [#metadata(id)#label(id)]
    [#metadata((id: id))<planner-page>]
  })
}

// Link to `dest` label.
// - When `available == none` (full build): always emits a strict link so Typst fails
//   at compile time if any label is missing.
// - When `available` is an array of labels (partial/sample build): emits a real link
//   if `dest in available`, otherwise renders `body` unlinked.
#let safe-link(dest, available, body) = {
  if dest == none {
    body
  } else if available == none or dest in available {
    link(label(dest), body)
  } else {
    body
  }
}

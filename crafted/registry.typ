// Crafted pages & layout alternatives registry stub.
// When Diary Studio compiles via withTypstOverlay(), this file is replaced
// dynamically with static imports for user-crafted items in ~/.local/cf-diary/crafted/.
// In the built-in repo, this empty stub adds zero pages and zero overhead.

#let CRAFTED_ALTERNATIVES = (
  week: (),
  month: (),
  notes: (),
  workday: (),
  weekend: (),
  toc: (),
)

#let CRAFTED_TEMPLATES = ()

#let CRAFTED_PAGES = ()

#let crafted-alt-meta(slot, id) = {
  for item in CRAFTED_ALTERNATIVES.at(slot, default: ()) {
    if item.id == id { return item }
  }
  none
}

#let crafted-page-meta(slug) = {
  for item in CRAFTED_PAGES {
    if item.slug == slug { return item }
  }
  none
}

#let crafted-pages-enabled(cfg, category: none, cadence: none) = {
  let opts = cfg.at("options", default: (:))
  let enabled = opts.at("enabled_crafted_pages", default: ())
  CRAFTED_PAGES.filter(it =>
    (it.slug in enabled) and
    (category == none or it.category == category) and
    (cadence == none or it.cadence == cadence)
  )
}

#let render-crafted-alternative(slot, id, prof, cfg, ctx) = none

#let render-crafted-template(slug, prof, f) = none

#let render-crafted-page(slug, prof, cfg, ctx) = none

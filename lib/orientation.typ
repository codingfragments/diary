// Orientation resolution (SETUP.md section 7).
// Landscape swaps the profile's page dimensions and translates the bottom
// anchored zones so the bottom clearance and footer tap targets survive the
// shorter page. A profile may carry a `landscape:` override block; each nested
// dictionary (margins_pt, nav_inset_pt, zones_pt) merges field by field over the
// resolved defaults, so a partial block never erases sibling fields.
// Pure helper: no page rendering, no dependency on components.typ.

// Field by field merge of `override` into `base`, recursing into nested dicts.
#let deep-merge(base, override) = {
  let out = base
  for (k, v) in override {
    let bv = base.at(k, default: none)
    if type(bv) == dictionary and type(v) == dictionary {
      out.insert(k, deep-merge(bv, v))
    } else {
      out.insert(k, v)
    }
  }
  out
}

// Resolve the landscape profile for a portrait profile:
// - page dimensions swap (landscape width = portrait height)
// - top zones keep their positions, bottom zones translate by the height change
// - `landscape:` overrides deep merge over margins, nav insets and translated zones
#let prof-landscape(prof) = {
  let pw = prof.page.width_pt
  let ph = prof.page.height_pt
  let dh = pw - ph  // landscape page height minus portrait page height (negative for 3:4 portrait)
  let z = prof.zones_pt
  let ls = prof.at("landscape", default: (:))

  let zones-landscape = (
    nav_top: z.nav_top,
    nav_bottom: z.nav_bottom,
    header_top: z.header_top,
    header_bottom: z.header_bottom,
    body_top: z.body_top,
    body_bottom: z.body_bottom + dh,
    footer_top: z.footer_top + dh,
    footer_bottom: z.footer_bottom + dh,
  )

  let zones-ls = ls.at("zones_pt", default: none)
  let margins-ls = ls.at("margins_pt", default: none)
  let nav-ls = ls.at("nav_inset_pt", default: none)

  let out = prof + (page: (width_pt: ph, height_pt: pw))
  if zones-ls != none {
    out = out + (zones_pt: deep-merge(zones-landscape, zones-ls))
  } else {
    out = out + (zones_pt: zones-landscape)
  }
  if margins-ls != none {
    out = out + (margins_pt: deep-merge(prof.margins_pt, margins-ls))
  }
  if nav-ls != none {
    out = out + (nav_inset_pt: deep-merge(prof.nav_inset_pt, nav-ls))
  }
  out
}

// Structural assertions for a resolved landscape profile (SETUP.md section 7).
// Raw `just build` bypasses Studio validation, so Typst asserts these too.
#let assert-landscape(prof) = {
  let z = prof.zones_pt
  let pw = prof.page.width_pt
  let ph = prof.page.height_pt
  assert(pw > 0 and ph > 0, message: "landscape page dimensions must be positive")
  assert(z.nav_bottom - z.nav_top >= 20, message: "landscape nav zone must be at least 20 pt tall")
  assert(
    z.nav_top < z.nav_bottom and z.nav_bottom <= z.header_top and z.header_top < z.header_bottom
      and z.header_bottom <= z.body_top and z.body_top < z.body_bottom
      and z.body_bottom < z.footer_top and z.footer_top < z.footer_bottom,
    message: "landscape zones_pt must stay ordered nav < header < body < footer",
  )
  assert(ph - z.footer_bottom >= 20, message: "landscape footer must keep at least 20 pt bottom clearance")
  assert(z.body_bottom - z.body_top > 100, message: "landscape body zone must stay usable (more than 100 pt)")
}

// Resolve the effective profile for an orientation ("portrait" or "landscape").
// Portrait returns the profile unchanged.
#let resolve-profile(prof, orientation) = {
  assert(
    orientation in ("portrait", "landscape"),
    message: "orientation must be 'portrait' or 'landscape' (got '" + str(orientation) + "')",
  )
  if orientation == "landscape" {
    let out = prof-landscape(prof)
    assert-landscape(out)
    out
  } else {
    prof
  }
}

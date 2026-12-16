// Native Typst Contact Sheet (replaces ImageMagick `montage`, zero extra binary dependency).
// Compile:
//   typst compile --root / --input images='["/abs/p1.png","/abs/p2.png"]' --input cols=4 pages/contact-sheet.typ out.pdf

#let images = json(bytes(sys.inputs.at("images", default: "[]")))
#let cols = int(sys.inputs.at("cols", default: "4"))
#let cell-w = 180pt
#let cell-h = 240pt
#let gap = 10pt
#let pad-outer = 14pt

#let n = calc.max(1, images.len())
#let actual-cols = calc.min(cols, n)
#let rows = calc.ceil(n / actual-cols)
#let page-w = pad-outer * 2 + actual-cols * cell-w + (actual-cols - 1) * gap
#let page-h = pad-outer * 2 + rows * cell-h + (rows - 1) * gap

#set page(width: page-w, height: page-h, margin: pad-outer, fill: rgb("#f5f6f8"))

#grid(
  columns: (cell-w,) * actual-cols,
  rows: (cell-h,) * rows,
  column-gutter: gap,
  row-gutter: gap,
  ..images.map(p =>
    box(
      width: cell-w,
      height: cell-h,
      fill: white,
      stroke: 0.7pt + rgb("#cccccc"),
      clip: true,
      image(p, width: cell-w, height: cell-h, fit: "contain"),
    )
  )
)

// Standalone calibration PDF build for Phase 2 device measurement.
// Compile: typst compile calibration.typ out/calibration.pdf

#import "pages/calibration.typ": PAGE_W, PAGE_H, calibration-sheet, calibration-notes-page

#set page(width: PAGE_W, height: PAGE_H, margin: 0pt)
#set text(font: "Poppins", size: 8pt)

#calibration-sheet(link-target: <cal-link-test>)
#pagebreak()
#calibration-notes-page(back-target: <cal-page-1>)

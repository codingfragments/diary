"""Sample day + week pages for a 2027 e-paper planner (Jan 15 2027, ISO week 02).

Renders two profiles with identical geometry (both devices are 3:4):
  manta  - Supernote Manta, mono
  rmpro  - reMarkable Paper Pro, one color accent
Page size 460.8 x 614.4 pt = 162.6 x 216.8 mm, so 1 pt on the page is 1 pt on the device.
"""
import calendar
import datetime as dt
import sys
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor

GF = "/usr/share/fonts/truetype/google-fonts/"
pdfmetrics.registerFont(TTFont("Light", GF + "Poppins-Light.ttf"))
pdfmetrics.registerFont(TTFont("Reg", GF + "Poppins-Regular.ttf"))
pdfmetrics.registerFont(TTFont("Med", GF + "Poppins-Medium.ttf"))
pdfmetrics.registerFont(TTFont("Mono", "/usr/share/fonts/truetype/noto/NotoSansMono-Regular.ttf"))
pdfmetrics.registerFont(TTFont("MonoB", "/usr/share/fonts/truetype/noto/NotoSansMono-Bold.ttf"))

W, H = 460.8, 614.4
M = 24
PROFILES = {
    "manta": dict(ink="#111111", mid="#6b6b6b", line="#9a9a9a", faint="#c8c8c8", accent="#111111"),
    "rmpro": dict(ink="#1f2330", mid="#6c6f85", line="#9ca0b0", faint="#ccd0da", accent="#1e66f5"),
}

DAY = dt.date(2027, 1, 15)
ISO_Y, ISO_W, _ = DAY.isocalendar()
WEEK_START = DAY - dt.timedelta(days=DAY.weekday())
WEEK = [WEEK_START + dt.timedelta(days=i) for i in range(7)]
DOY = DAY.timetuple().tm_yday
DAYS_IN_YEAR = 366 if calendar.isleap(DAY.year) else 365

DAY_ID = f"day-{DAY.isoformat()}"
WEEK_ID = f"week-{ISO_Y}-W{ISO_W:02d}"


class Page:
    def __init__(self, c, p):
        self.c, self.p = c, p

    def col(self, k):
        return HexColor(self.p[k])

    def y(self, top):
        return H - top

    def text(self, x, top, s, font, size, color="ink", anchor="l", spacing=0):
        c = self.c
        c.setFillColor(self.col(color))
        t = c.beginText()
        t.setFont(font, size)
        t.setCharSpace(spacing)
        w = pdfmetrics.stringWidth(s, font, size) + spacing * max(len(s) - 1, 0)
        if anchor == "r":
            x -= w
        elif anchor == "c":
            x -= w / 2
        t.setTextOrigin(x, self.y(top))
        t.textOut(s)
        c.drawText(t)
        return w

    def label(self, x, top, s, color="mid"):
        return self.text(x, top, s.upper(), "MonoB", 6.5, color, spacing=1.4)

    def hline(self, x1, x2, top, color="line", width=0.4, dash=None):
        c = self.c
        c.setStrokeColor(self.col(color))
        c.setLineWidth(width)
        c.setDash(*(dash or ([], 0)))
        c.line(x1, self.y(top), x2, self.y(top))
        c.setDash([], 0)

    def rrect(self, x, top, w, h, r=4, fill=None, stroke=None, width=0.5):
        c = self.c
        if fill:
            c.setFillColor(self.col(fill))
        if stroke:
            c.setStrokeColor(self.col(stroke))
            c.setLineWidth(width)
        c.roundRect(x, self.y(top + h), w, h, r, stroke=1 if stroke else 0, fill=1 if fill else 0)

    def link(self, x, top, w, h, dest):
        self.c.linkRect("", dest, (x, self.y(top + h), x + w, self.y(top)), relative=0, thickness=0)

    def dots(self, x1, top, x2, bottom, step=14.17, color="faint", r=0.55):
        c = self.c
        c.setFillColor(self.col(color))
        cols = int((x2 - x1) // step)
        rows = int((bottom - top) // step)
        ox = x1 + ((x2 - x1) - cols * step) / 2
        for i in range(rows + 1):
            for j in range(cols + 1):
                c.circle(ox + j * step, self.y(top + i * step), r, stroke=0, fill=1)

    # ---------- shared chrome ----------
    def nav(self, active):
        """Top tab bar. active in {'month', 'week'}. 20 pt tall = 7 mm tap target."""
        top, h = 14, 20
        items = [("2027", 34, None, False)]
        for i, m in enumerate("JFMAMJJASOND"):
            items.append((m, 18, None, i == 0 and active == "day"))
        items.append(("gap", 10, None, False))
        items.append((f"W{ISO_W:02d}", 36, WEEK_ID, active == "week"))
        items.append(("gap", 10, None, False))
        items.append(("Projects", 58, None, False))
        items.append(("Areas", 46, None, False))
        x = M
        for name, w, dest, on in items:
            if name == "gap":
                x += w
                continue
            if on:
                self.rrect(x, top, w - 2, h, r=5, fill="accent")
                self.text(x + (w - 2) / 2, top + 13.5, name, "MonoB", 7.5, "base", anchor="c")
            else:
                self.text(x + (w - 2) / 2, top + 13.5, name, "Mono", 7.5, "mid", anchor="c")
            if dest:
                self.link(x, top, w - 2, h, dest)
            x += w
        # January marker on week page: underline
        if active == "week":
            self.hline(M + 34 + 4, M + 34 + 14, top + 17, color="ink", width=1)
        self.hline(M, W - M, top + h + 6, color="faint", width=0.5)

    def footer(self, crumbs, right):
        top = 598
        x = M
        for i, (s, dest) in enumerate(crumbs):
            last = i == len(crumbs) - 1
            w = self.text(x, top, s, "MonoB" if last else "Mono", 7, "ink" if last else "mid")
            if dest:
                self.link(x - 2, top - 9, w + 4, 13, dest)
            x += w
            if not last:
                x += self.text(x, top, "  /  ", "Mono", 7, "faint")
        self.text(W - M, top, right, "Mono", 7, "mid", anchor="r")


def base_color(p):
    p = dict(p)
    p["base"] = "#ffffff"
    return p


# ---------- DAY PAGE ----------
def day_page(pg):
    c = pg.c
    c.bookmarkPage(DAY_ID)
    pg.nav("day")

    # header
    pg.text(M - 3, 112, f"{DAY.day:02d}", "Light", 66)
    hx = M + 92
    pg.text(hx, 80, DAY.strftime("%A"), "Med", 20)
    pg.text(hx, 97, DAY.strftime("%B %Y"), "Light", 12, "mid")
    pg.text(hx, 112, f"W{ISO_W:02d}  ·  DAY {DOY:03d}  ·  {DAYS_IN_YEAR - DOY} TO GO", "Mono", 7, "mid", spacing=0.4)

    # week strip (taps go to each day; only the 15th exists in this sample)
    cw, chh = 22, 36
    sx = W - M - 7 * cw
    stop = 66
    for i, d in enumerate(WEEK):
        x = sx + i * cw
        on = d == DAY
        if on:
            pg.rrect(x + 1, stop, cw - 2, chh, r=6, fill="accent")
        col = "base" if on else ("mid" if d.weekday() < 5 else "line")
        pg.text(x + cw / 2, stop + 12, "MTWTFSS"[i], "MonoB" if on else "Mono", 6.5, col, anchor="c")
        pg.text(x + cw / 2, stop + 28, str(d.day), "Med" if on else "Reg", 11, "base" if on else "ink", anchor="c")
        pg.link(x, stop, cw, chh, DAY_ID if on else WEEK_ID)
    pg.text(sx + 7 * cw, stop - 6, f"WEEK {ISO_W:02d} ›", "Mono", 6.5, "mid", anchor="r")
    pg.link(sx + 7 * cw - 50, stop - 15, 50, 12, WEEK_ID)

    pg.hline(M, W - M, 130, color="ink", width=0.8)

    # left column: timeline 07-21
    lx1, lx2 = M, M + 172
    pg.label(lx1, 150, "Schedule")
    t0, slot = 162, 29.5
    hours = range(7, 22)
    for i, h in enumerate(hours):
        ty = t0 + i * slot
        pg.text(lx1, ty + 2.6, f"{h:02d}", "Mono", 7.5, "mid")
        pg.hline(lx1 + 18, lx2, ty, color="line", width=0.45)
        if h != hours[-1]:
            pg.hline(lx1 + 30, lx2, ty + slot / 2, color="faint", width=0.4, dash=([1.2, 2.2], 0))
    # vertical spine
    c.setStrokeColor(pg.col("faint"))
    c.setLineWidth(0.4)
    c.line(lx1 + 24, pg.y(t0), lx1 + 24, pg.y(t0 + slot * 14))

    # right column
    rx1, rx2 = M + 190, W - M
    # focus
    pg.label(rx1, 150, "Top 3")
    for i in range(3):
        ty = 172 + i * 26
        pg.text(rx1, ty, f"{i + 1:02d}", "Light", 13, "line")
        pg.hline(rx1 + 22, rx2, ty + 2, color="line")
    # tasks
    pg.label(rx1, 262, "Tasks")
    for i in range(7):
        ty = 270 + i * 20
        pg.rrect(rx1 + 1, ty + 4, 8.5, 8.5, r=2, stroke="line", width=0.6)
        pg.hline(rx1 + 16, rx2, ty + 14, color="faint")
    # notes
    pg.label(rx1, 428, "Notes")
    pg.dots(rx1, 440, rx2, 576)

    pg.footer(
        [("2027", None), ("January", None), (f"Week {ISO_W:02d}", WEEK_ID), (DAY.strftime("%a %d"), DAY_ID)],
        f"{DOY:03d} / {DAYS_IN_YEAR}",
    )


# ---------- WEEK PAGE ----------
def week_page(pg):
    c = pg.c
    c.bookmarkPage(WEEK_ID)
    pg.nav("week")

    pg.label(M, 58, "Week")
    pg.text(M - 3, 112, f"{ISO_W:02d}", "Light", 66)
    hx = M + 92
    a, b = WEEK[0], WEEK[-1]
    pg.text(hx, 86, f"{a.day} – {b.day} {b.strftime('%B')}", "Med", 18)
    q = (b.month - 1) // 3 + 1
    pg.text(hx, 104, f"{b.year}  ·  Q{q}", "Light", 12, "mid")

    # mini month (January), ISO week starts Monday
    cal = calendar.Calendar(firstweekday=0).monthdatescalendar(2027, 1)
    cw, rh = 14, 10.5
    mx = W - M - 7 * cw
    mtop = 50
    pg.text(mx, mtop, "JANUARY", "MonoB", 6, "mid", spacing=1)
    for i, ch in enumerate("MTWTFSS"):
        pg.text(mx + i * cw + cw / 2, mtop + 11, ch, "Mono", 5.5, "line", anchor="c")
    for r, row in enumerate(cal):
        rt = mtop + 15 + r * rh
        this = WEEK[0] in row
        if this:
            pg.rrect(mx - 1, rt - 1, 7 * cw + 2, rh, r=4, fill="accent")
        for i, d in enumerate(row):
            if d.month != 1:
                continue
            col = "base" if this else "ink"
            pg.text(mx + i * cw + cw / 2, rt + 6.8, str(d.day), "Med" if this else "Reg", 6, col, anchor="c")
        if this:
            pg.link(mx - 1, rt - 1, 7 * cw + 2, rh, WEEK_ID)

    pg.hline(M, W - M, 130, color="ink", width=0.8)

    # intentions + habits
    pg.label(M, 150, "Intentions")
    for i in range(3):
        pg.hline(M, M + 236, 170 + i * 20, color="line")
    hx1 = M + 256
    pg.label(hx1, 150, "Habits")
    for i, ch in enumerate("MTWTFSS"):
        pg.text(W - M - (6 - i) * 13 - 4, 150, ch, "Mono", 5.5, "line", anchor="c")
    for r in range(4):
        rt = 158 + r * 14
        pg.hline(hx1, W - M - 7 * 13 - 6, rt + 9, color="faint")
        for i in range(7):
            cx = W - M - (6 - i) * 13 - 4
            c.setStrokeColor(pg.col("line"))
            c.setLineWidth(0.6)
            c.circle(cx, pg.y(rt + 5), 3.6, stroke=1, fill=0)

    # day grid 2 x 4
    gtop, gbot, gap = 232, 582, 10
    cwid = (W - 2 * M - gap) / 2
    ch = (gbot - gtop - 3 * gap) / 4
    for k in range(8):
        r, col = divmod(k, 2)
        x = M + col * (cwid + gap)
        top = gtop + r * (ch + gap)
        pg.rrect(x, top, cwid, ch, r=7, stroke="faint", width=0.6)
        if k < 7:
            d = WEEK[k]
            on = d == DAY
            if on:
                pg.rrect(x + 6, top + 6, 54, 17, r=5, fill="accent")
            col_t = "base" if on else ("ink" if d.weekday() < 5 else "mid")
            pg.text(x + 11, top + 18, d.strftime("%a").upper(), "MonoB", 6.5, col_t, spacing=1)
            pg.text(x + 54, top + 18.5, str(d.day), "Med", 10, col_t, anchor="r")
            pg.text(x + cwid - 10, top + 18, "›", "Reg", 11, "line", anchor="r")
            pg.link(x, top, cwid, 26, DAY_ID if on else WEEK_ID)
            ly = top + 42
            while ly < top + ch - 6:
                pg.hline(x + 10, x + cwid - 10, ly, color="faint")
                ly += 15
        else:
            pg.text(x + 11, top + 18, "NEXT WEEK", "MonoB", 6.5, "mid", spacing=1)
            pg.dots(x + 10, top + 32, x + cwid - 10, top + ch - 8, step=12)

    pg.footer(
        [("2027", None), ("January", None), (f"Week {ISO_W:02d}", WEEK_ID)],
        f"{WEEK[0].strftime('%d %b')} – {WEEK[-1].strftime('%d %b')}",
    )


def build(profile, out):
    p = base_color(PROFILES[profile])
    c = canvas.Canvas(out, pagesize=(W, H))
    c.setTitle(f"Planner 2027 sample ({profile})")
    pg = Page(c, p)
    week_page(pg)
    c.showPage()
    day_page(pg)
    c.showPage()
    c.save()


if __name__ == "__main__":
    outdir = sys.argv[1] if len(sys.argv) > 1 else "."
    for prof in PROFILES:
        build(prof, f"{outdir}/planner-2027-sample-{prof}.pdf")

// Pure date, ISO week, and holiday helpers for Diary 2027.

#let MONTH_NAMES = (
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
)

#let MONTH_SHORT = (
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
)

#let MONTH_LETTERS = ("J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D")

#let WEEKDAY_NAMES = (
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
)

#let WEEKDAY_SHORT = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
#let WEEKDAY_LETTERS = ("M", "T", "W", "T", "F", "S", "S")

#let pad2(n) = {
  let s = str(n)
  if s.len() == 1 { "0" + s } else { s }
}

#let pad3(n) = {
  let s = str(n)
  if s.len() == 1 { "00" + s } else if s.len() == 2 { "0" + s } else { s }
}

#let is-leap-year(year) = {
  (calc.rem(year, 4) == 0 and calc.rem(year, 100) != 0) or calc.rem(year, 400) == 0
}

#let days-in-year(year) = if is-leap-year(year) { 366 } else { 365 }

#let days-in-month(year, month) = {
  if month in (1, 3, 5, 7, 8, 10, 12) { 31 }
  else if month in (4, 6, 9, 11) { 30 }
  else if is-leap-year(year) { 29 }
  else { 28 }
}

#let iso-date(d) = {
  str(d.year()) + "-" + pad2(d.month()) + "-" + pad2(d.day())
}

// Compute ISO week info for any datetime(year, month, day):
// Returns (iso_year, iso_week, monday, sunday, days)
#let iso-week-info(d) = {
  let wd = d.weekday() // 1=Mon .. 7=Sun
  let monday = d - duration(days: wd - 1)
  let thursday = monday + duration(days: 3)
  let sunday = monday + duration(days: 6)
  let iso_year = thursday.year()
  // Jan 4 is always in ISO week 1 of iso_year
  let jan4 = datetime(year: iso_year, month: 1, day: 4)
  let w1_monday = jan4 - duration(days: jan4.weekday() - 1)
  let diff_days = int((monday - w1_monday).days())
  let iso_week = calc.quo(diff_days, 7) + 1
  let days = range(7).map(i => monday + duration(days: i))
  (
    iso_year: iso_year,
    iso_week: iso_week,
    monday: monday,
    sunday: sunday,
    days: days,
  )
}

// Month calendar matrix: array of week rows (each row is 7 datetimes, Mon..Sun).
#let month-calendar-rows(year, month) = {
  let first = datetime(year: year, month: month, day: 1)
  let last = datetime(year: year, month: month, day: days-in-month(year, month))
  let start = first - duration(days: first.weekday() - 1)
  let rows = ()
  let cur = start
  while cur <= last {
    rows.push(range(7).map(i => cur + duration(days: i)))
    cur = cur + duration(days: 7)
  }
  rows
}

// Build ordered list of all ISO weeks covering `year`.
// Each entry: (iso_year, iso_week, monday, sunday, days, in_year_days, owner_month)
#let year-weeks(year) = {
  let jan1 = datetime(year: year, month: 1, day: 1)
  let dec31 = datetime(year: year, month: 12, day: 31)
  let first_mon = jan1 - duration(days: jan1.weekday() - 1)
  let weeks = ()
  let cur = first_mon
  while cur <= dec31 {
    let info = iso-week-info(cur)
    let in_year = info.days.filter(d => d.year() == year)
    // Weeks belong to the month of their Monday; partial W53 from prev year belongs to Jan
    let owner_month = if info.monday.year() < year { 1 } else { info.monday.month() }
    weeks.push((
      iso_year: info.iso_year,
      iso_week: info.iso_week,
      monday: info.monday,
      sunday: info.sunday,
      days: info.days,
      in_year_days: in_year,
      owner_month: owner_month,
    ))
    cur = cur + duration(days: 7)
  }
  weeks
}

// Filter holidays from cfg respecting options.holiday_regions (e.g. ["DE-NRW", "US"]).
#let enabled-holidays(cfg) = {
  let opts = cfg.at("options", default: (:))
  let regions = opts.at("holiday_regions", default: ("DE-NRW", "US"))
  let out = ()
  for h in cfg.at("holidays", default: ()) {
    let parts = h.region.split("/")
    let matched = parts.filter(p => p in regions)
    if matched.len() > 0 {
      out.push((
        date: h.date,
        name: h.name,
        short: h.at("short", default: h.name),
        region: matched.join("/"),
      ))
    }
  }
  out
}

// Build a dictionary mapping "YYYY-MM-DD" -> array of holiday/fixed-date items.
#let holidays-map(cfg) = {
  let m = (:)
  for h in enabled-holidays(cfg) {
    let k = h.date
    let prev = m.at(k, default: ())
    prev.push(h)
    m.insert(k, prev)
  }
  for f in cfg.at("fixed_dates", default: ()) {
    let k = f.date
    let prev = m.at(k, default: ())
    prev.push((date: k, name: f.name, short: f.at("short", default: f.name), region: "FIXED"))
    m.insert(k, prev)
  }
  m
}

// Quarter 1..4 for a month 1..12
#let quarter-of(month) = calc.quo(month - 1, 3) + 1

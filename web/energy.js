// Turns AlphaESS daily totals (kWh) into where the power came from and went.

export function parseCsv(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const names = header.split(",");
  return lines.map((line) => Object.fromEntries(line.split(",").map((v, i) => [names[i], v])));
}

export function dailyFlows(row) {
  const n = (name) => Number(row[name]) || 0;
  const positive = (value) => Math.max(value, 0);
  const gridToBattery = Math.min(n("e_grid_charge"), n("e_input"));
  const solarToBattery = positive(n("e_charge") - gridToBattery);
  const solarToGrid = n("e_output");
  const solar = positive(n("epv") - solarToGrid - solarToBattery);
  const battery = n("e_discharge");
  const grid = positive(n("e_input") - gridToBattery);
  return {
    date: row.the_date,
    solar,
    battery,
    grid,
    house: solar + battery + grid,
    sent: solarToGrid,
    drawn: n("e_input"),
    gridToBattery,
    solarToBattery,
  };
}

const AMOUNTS = [
  "solar", "battery", "grid", "house", "sent", "drawn", "gridToBattery", "solarToBattery",
];

// The row with every amount as a percentage of `base(row)`, counting what is still
// expected in that base, so a finished bar and an estimated one both reach 100.
export function share(row, base) {
  const more = row.more ?? {};
  const whole = base(row) + (row.more ? base(more) : 0);
  const scaled = (amounts) => Object.fromEntries(
    AMOUNTS.filter((key) => key in amounts).map((key) => [key, whole ? (amounts[key] * 100) / whole : 0]),
  );
  return { ...row, ...scaled(row), more: row.more && scaled(more) };
}

// What the house used; grid traffic both ways; and all power coming in.
export const bases = {
  house: (row) => row.house ?? 0,
  traffic: (row) => (row.drawn ?? 0) + (row.sent ?? 0),
  supply: (row) =>
    (row.solar ?? 0) + (row.sent ?? 0) + (row.solarToBattery ?? 0) +
    (row.grid ?? 0) + (row.gridToBattery ?? 0),
};

// What the rest of the newest day is expected to add, if that day is still today.
export function expectedMore(day, estimate, today) {
  if (day.date !== today || estimate.date !== today) return null;
  const { solar, battery, grid, sent, charge } = estimate.remaining;
  const house = solar + battery + grid;
  return { solar, battery, grid, sent, house, drawn: grid, solarToBattery: charge };
}

// The first day of the calendar period a date falls in. Weeks start on Monday.
export function periodStart(date, grain) {
  if (grain === "monthly") return `${date.slice(0, 7)}-01`;
  if (grain === "yearly") return `${date.slice(0, 4)}-01-01`;
  if (grain !== "weekly") return date;
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

// Sums days (newest first) into one row per period, also newest first. A row runs
// `from` its first day with data `to` its last, and carries what is still expected
// of any day in it.
export function group(days, grain) {
  const rows = new Map();
  for (const day of days) {
    const start = periodStart(day.date, grain);
    const row = rows.get(start);
    if (!row) {
      rows.set(start, { ...day, date: start, from: day.date, to: day.date, days: 1 });
      continue;
    }
    for (const [key, value] of Object.entries(day)) {
      if (typeof value === "number") row[key] += value;
    }
    row.from = day.date;
    row.days += 1;
  }
  return [...rows.values()];
}

// Newest first. A day AlphaESS has no history for comes back as all zeros.
export function toDays(csv) {
  return parseCsv(csv)
    .map(dailyFlows)
    .filter((day) => day.house + day.sent + day.drawn > 0)
    .sort((a, b) => b.date.localeCompare(a.date));
}

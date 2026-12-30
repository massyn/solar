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

// What the rest of the newest day is expected to add, if that day is still today.
export function expectedMore(day, estimate, today) {
  if (day.date !== today || estimate.date !== today) return null;
  const { solar, battery, grid, sent, charge } = estimate.remaining;
  const house = solar + battery + grid;
  return { solar, battery, grid, sent, house, drawn: grid, solarToBattery: charge };
}

// Sums the days (newest first) within `length` calendar days of the newest one.
export function totals(days, length = Infinity) {
  const newest = Date.parse(days[0].date);
  const chosen = days.filter((day) => newest - Date.parse(day.date) < length * 86_400_000);
  const sum = { from: chosen.at(-1).date, to: chosen[0].date };
  for (const key of Object.keys(days[0])) {
    if (typeof days[0][key] === "number") {
      sum[key] = chosen.reduce((total, day) => total + day[key], 0);
    }
  }
  return sum;
}

// Newest first. A day AlphaESS has no history for comes back as all zeros.
export function toDays(csv) {
  return parseCsv(csv)
    .map(dailyFlows)
    .filter((day) => day.house + day.sent + day.drawn > 0)
    .sort((a, b) => b.date.localeCompare(a.date));
}

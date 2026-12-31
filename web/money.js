// The Money tab: what was paid, what solar saved, and what it would have cost
// without solar (cost.json). Without solar is everything the house used, bought at
// the rate for the time it was used; saved is that less what was paid.

import { amountText, timeline } from "./charts.js";
import { group } from "./energy.js";
import { card, element, heading, legend, table, tipTitle } from "./ui.js";

const money = (value) => amountText(value, "$");
const energy = (value) => `${value.toFixed(1)} kWh`;

function derive(row) {
  const without = row.solarCost + row.batteryCost + row.gridCost;
  return {
    ...row,
    without,
    saved: without - row.net,
    credit: -row.feedIn,
    // What the grid charged the battery with is paid for, and saves nothing.
    charging: row.gridKwh - row.drawn,
    chargingCost: row.gridCost - (row.net - row.feedIn),
    houseKwh: row.solarKwh + row.batteryKwh + row.gridKwh,
    notBought: row.solarKwh + row.batteryKwh,
    // A bar cannot be shorter than nothing, so a period in credit has none.
    paidBar: Math.max(row.net, 0),
  };
}

// The three figures for the newest period.
function headline(row, grain) {
  const [outer, body] = card(heading(row, grain));
  const tiles = element("div", "row row-cols-3 g-2 text-center px-1");
  for (const [label, value, className] of [
    [row.net < 0 ? "In credit" : "You paid", Math.abs(row.net), "text-grid-power"],
    ["You saved", row.saved, "text-battery"],
    ["Without solar", row.without, ""],
  ]) {
    const tile = element("div", "col");
    tile.append(element("div", "x-small", label), element("div", `figure ${className}`, money(value)));
    tiles.append(tile);
  }
  body.append(
    tiles,
    element("p", "x-small px-1 mb-0 mt-2", "An estimate from the meter readings, with no daily supply charge."),
  );
  return outer;
}

// A card of [label, kWh, rate, dollars] lines, the last one the total.
function working(title, columns, lines) {
  const [outer, body] = card(title);
  const grid = element("table", "table table-sm x-small mb-0");
  const head = grid.createTHead().insertRow();
  for (const label of ["", ...columns]) head.append(element("th", "text-end", label));
  const rows = grid.createTBody();
  lines.forEach(([label, ...cells], i) => {
    const line = rows.insertRow();
    if (i === lines.length - 1) line.className = "fw-bold";
    line.insertCell().textContent = label;
    for (const text of cells) {
      const cell = line.insertCell();
      cell.className = "text-end";
      cell.textContent = text;
    }
  });
  outer.classList.add("h-100");
  body.append(grid);
  const column = element("div", "col");
  column.append(outer);
  return column;
}

function details(row, bands, feedInRate) {
  const kwh = (value) => value.toFixed(1);
  const rate = (value) => `${value < 0 ? "-" : ""}$${Math.abs(value)}`;
  const pair = element("div", "row row-cols-1 row-cols-lg-2 g-3 mb-3");
  pair.append(
    working("What you paid", ["kWh", "$/kWh", "$"], [
      ...bands.map((band, i) => [band.name, kwh(row[`kwh${i}`]), rate(band.rate), money(row[`cost${i}`])]),
      ["To grid", kwh(row.sent), rate(feedInRate), money(row.feedIn)],
      ["Paid", "", "", money(row.net)],
    ]),
    working("What you saved", ["kWh", "$"], [
      ["Solar", kwh(row.solarKwh), money(row.solarCost)],
      ["Battery", kwh(row.batteryKwh), money(row.batteryCost)],
      ["Feed-in credit", kwh(row.sent), money(row.credit)],
      ["Less charging the battery from the grid", kwh(row.charging), money(row.chargingCost)],
      ["Saved", "", money(row.saved)],
    ]),
  );
  return pair;
}

// `unit` is "$" or "kWh", for the bars and their table.
function history(rows, bands, grain, width, unit) {
  const inMoney = unit === "$";
  const left = { key: inMoney ? "paidBar" : "gridKwh", colour: "grid-power" };
  const right = { key: inMoney ? "saved" : "notBought", colour: "battery" };
  const names = inMoney ? ["You paid", "You saved"] : ["Bought for the house", "From solar and battery"];
  const columns = inMoney
    ? [
      ...bands.map((band, i) => [band.name, `cost${i}`]),
      ["Feed-in", "feedIn"], ["Paid", "net"], ["Saved", "saved"], ["Without solar", "without"],
    ]
    : [
      ...bands.map((band, i) => [band.name, `kwh${i}`]),
      ["To grid", "sent"], ["Solar", "solarKwh"], ["Battery", "batteryKwh"], ["House", "houseKwh"],
    ];

  const [outer, body] = card(`${inMoney ? "Paid and saved" : "Bought and not bought"}, ${grain.step}`);
  body.append(
    legend([["grid-power", `${names[0]} (left)`], ["battery", `${names[1]} (right)`]]),
    timeline({
      width,
      days: rows,
      unit,
      left: [left],
      right: [right],
      label: grain.label,
      // A period in credit shows as such, though it has no bar.
      figure: inMoney ? (row, [side]) => money(side.key === left.key ? row.net : row.saved) : undefined,
      tip: (row) => [
        tipTitle(row, grain),
        ...(inMoney
          ? [`Paid: ${money(row.net)}`, `Saved: ${money(row.saved)}`, `Without solar: ${money(row.without)}`]
          : [`Bought: ${energy(row.gridKwh)}`, `Solar and battery: ${energy(row.notBought)}`]),
      ].join("\n"),
    }),
    table(columns, rows, grain, unit),
  );
  return outer;
}

export function moneyReport({ bands, feedInRate, days }, grain, width, unit) {
  if (!days.length) return [element("p", "", "No readings to price yet.")];
  const rows = group(days, grain.key).map(derive);
  return [
    headline(rows[0], grain),
    history(rows, bands, grain, width, unit),
    details(rows[0], bands, feedInRate),
  ];
}

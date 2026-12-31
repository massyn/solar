// The Savings tab: what solar and the battery saved against buying everything the
// house used from the grid (cost.json). The battery counts as delayed solar.

import { amountText, sankey, timeline } from "./charts.js";
import { group } from "./energy.js";
import { card, element, heading, legend, table, tipTitle } from "./ui.js";

const money = (value) => amountText(value, "$");
const energy = (value) => `${value.toFixed(1)} kWh`;

const SOURCES = [
  { name: "Solar", key: "solar", colour: "solar" },
  { name: "Battery", key: "battery", colour: "battery" },
  { name: "Grid", key: "grid", colour: "grid-power" },
];

// The sum behind the headline for the newest period.
function working(row) {
  const grid = element("table", "table table-sm x-small mt-2 mb-1");
  const head = grid.createTHead().insertRow();
  for (const label of ["", "kWh", "$"]) head.append(element("th", "text-end", label));
  const body = grid.createTBody();
  for (const [label, kwh, cost, className = ""] of [
    ["Without solar", row.houseKwh, row.without, "fw-bold"],
    ["Bought from the grid for the house", row.gridKwh, row.gridCost],
    ["Supplied by solar", row.solarKwh, row.solarCost],
    ["Supplied by the battery", row.batteryKwh, row.batteryCost],
    ["Feed-in credit", row.sent, -row.feedIn],
    ["Saved", null, row.saved, "fw-bold"],
  ]) {
    const line = body.insertRow();
    line.className = className;
    line.insertCell().textContent = label;
    for (const text of [kwh === null ? "" : kwh.toFixed(1), money(cost)]) {
      const cell = line.insertCell();
      cell.className = "text-end";
      cell.textContent = text;
    }
  }
  return grid;
}

// `unit` is "$" or "kWh". Feed-in is money back, not power the house used, so it
// only appears in dollars.
export function savingsReport({ days }, grain, width, unit) {
  if (!days.length) return [element("p", "", "No readings to price yet.")];
  const inMoney = unit === "$";
  const rows = group(days, grain.key).map((row) => ({
    ...row,
    without: row.solarCost + row.batteryCost + row.gridCost,
    saved: row.solarCost + row.batteryCost - row.feedIn,
    houseKwh: row.solarKwh + row.batteryKwh + row.gridKwh,
    notBought: row.solarKwh + row.batteryKwh,
    credit: Math.max(-row.feedIn, 0),
  }));
  const newest = rows[0];
  const series = SOURCES.map((s) => ({ ...s, key: `${s.key}${inMoney ? "Cost" : "Kwh"}` }));
  const [solar, battery, grid] = series;
  const text = inMoney ? money : energy;

  const [top, topBody] = card(`${heading(newest, grain)}: saved ${money(newest.saved)}`);
  topBody.append(
    sankey({
      width,
      unit,
      columns: [
        [
          solar,
          battery,
          ...(inMoney ? [{ key: "credit", label: "Feed-in", colour: "feed-in" }] : []),
          grid,
        ].map((node) => ({ ...node, label: node.label ?? node.name })),
        [
          { key: "saved", label: inMoney ? "Saved" : "Not bought", colour: "house" },
          { key: "paid", label: "Bought", colour: "grid-power" },
        ],
      ],
      links: [
        { from: solar.key, to: "saved", value: newest[solar.key], colour: solar.colour },
        { from: battery.key, to: "saved", value: newest[battery.key], colour: battery.colour },
        ...(inMoney ? [{ from: "credit", to: "saved", value: newest.credit, colour: "feed-in" }] : []),
        { from: grid.key, to: "paid", value: newest[grid.key], colour: grid.colour },
      ],
    }),
    working(newest),
    element("p", "x-small px-1 mb-0", "An estimate: all the house used, priced at the time it used it, with no daily supply charge."),
  );

  // The bars stack to what was saved, so the figure at the end is the saving. In
  // kWh that is the energy that did not have to be bought.
  const saved = [solar, battery, ...(inMoney ? [{ name: "Feed-in credit", key: "credit", colour: "feed-in" }] : [])];
  const totals = inMoney
    ? [["Saved", "saved"], ["Without solar", "without"]]
    : [["Not bought", "notBought"], ["House", "houseKwh"]];
  const [history, historyBody] = card(
    `${inMoney ? "What you saved" : "Energy you did not have to buy"}, ${grain.step}`,
  );
  historyBody.append(
    legend(saved.map((s) => [s.colour, s.name])),
    timeline({
      width,
      days: rows,
      unit,
      right: saved,
      label: grain.label,
      tip: (row) => [
        tipTitle(row, grain),
        ...saved.map((s) => `${s.name}: ${text(row[s.key])}`),
        ...totals.map(([label, key]) => `${label}: ${text(row[key])}`),
      ].join("\n"),
    }),
    table([...saved.map((s) => [s.name, s.key]), ...totals], rows, grain, unit),
  );
  return [top, history];
}

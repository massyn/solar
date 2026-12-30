// The Cost tab: grid traffic by tariff band, in dollars or kWh (cost.json).

import { amountText, sankey, timeline } from "./charts.js";
import { group } from "./energy.js";
import { card, element, heading, legend, table, tipTitle } from "./ui.js";

const money = (value) => amountText(value, "$");
const energy = (value) => `${value.toFixed(1)} kWh`;

// What the newest period comes to, a line per band.
function bill(row, bands, feedInRate) {
  const grid = element("table", "table table-sm x-small mt-2 mb-1");
  const head = grid.createTHead().insertRow();
  for (const label of ["", "kWh", "$/kWh", "Cost"]) head.append(element("th", "text-end", label));
  const body = grid.createTBody();
  const line = (label, kwh, rate, cost, className = "") => {
    const cells = body.insertRow();
    cells.className = className;
    const name = cells.insertCell();
    name.textContent = label;
    for (const text of [kwh, rate, cost]) {
      const cell = cells.insertCell();
      cell.className = "text-end";
      cell.textContent = text;
    }
  };
  const rate = (value) => `${value < 0 ? "-" : ""}$${Math.abs(value)}`;
  bands.forEach((band, i) => line(band.name, row[`kwh${i}`].toFixed(1), rate(band.rate), money(row[`cost${i}`])));
  line("To grid", row.sent.toFixed(1), rate(feedInRate), money(row.feedIn));
  line("Total", "", "", money(row.net), "fw-bold");
  return grid;
}

// What the drawing and the bars show for each choice of the top bar's switch.
function view(unit, feedInRate) {
  if (unit === "kWh") {
    return {
      prefix: "kwh",
      title: "Grid energy",
      leftKey: "sent",
      leftName: "To grid",
      text: energy,
      totals: [["Drawn", "drawn"], ["To grid", "sent"]],
    };
  }
  return {
    prefix: "cost",
    title: "Cost",
    // The feed-in bar is drawn by its size, whichever way the money goes.
    leftKey: "feedInSize",
    leftName: feedInRate > 0 ? "Feed-in charge" : "Feed-in credit",
    text: money,
    totals: [["Feed-in", "feedIn"], ["Total", "net"]],
  };
}

// `unit` is "$" or "kWh".
export function costReport({ bands, feedInRate, days }, grain, width, unit) {
  if (!days.length) return [element("p", "", "No readings to price yet.")];
  const rows = group(days, grain.key).map((row) => ({ ...row, feedInSize: Math.abs(row.feedIn) }));
  const newest = rows[0];
  const { prefix, title, leftKey, leftName, text, totals } = view(unit, feedInRate);
  const series = bands.map((band, i) => ({ name: band.name, key: `${prefix}${i}`, colour: `band${i}` }));

  const [top, topBody] = card(`${heading(newest, grain)}: ${newest.net < 0
    ? `${money(-newest.net)} in credit`
    : `${money(newest.net)} to pay`}`);
  topBody.append(
    sankey({
      width,
      unit,
      columns: [
        [
          { key: "solar", label: "Solar", colour: "solar" },
          { key: "drawn", label: "From grid", colour: "grid-power" },
        ],
        [
          { key: "sent", label: "To grid", colour: "solar" },
          ...series.map((s) => ({ key: s.key, label: s.name, colour: s.colour })),
        ],
      ],
      links: [
        { from: "solar", to: "sent", value: newest[leftKey], colour: "solar" },
        ...series.map((s) => ({ from: "drawn", to: s.key, value: newest[s.key], colour: s.colour })),
      ],
    }),
    bill(newest, bands, feedInRate),
    element("p", "x-small px-1 mb-0", "An estimate from the meter readings: energy used and fed in only, with no daily supply charge."),
  );

  const [history, historyBody] = card(`${title}, ${grain.step}`);
  historyBody.append(
    legend([["solar", `${leftName} (left)`], ...series.map((s) => [s.colour, s.name])]),
    timeline({
      width,
      days: rows,
      unit,
      left: [{ key: leftKey, colour: "solar" }],
      right: series,
      label: grain.label,
      tip: (row) => [
        tipTitle(row, grain),
        ...series.map((s) => `${s.name}: ${text(row[s.key])}`),
        ...totals.map(([label, key]) => `${label}: ${text(row[key])}`),
      ].join("\n"),
    }),
    table([...series.map((s) => [s.name, s.key]), ...totals], rows, grain, unit),
  );
  return [top, history];
}

import { toDays } from "./energy.js";
import { sankey, timeline } from "./charts.js";

const kwh = (value) => `${value.toFixed(1)} kWh`;
const dateText = (date, options) =>
  new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", options);
const shortDate = (date) => dateText(date, { weekday: "short", day: "numeric", month: "short" });
const todayInBrisbane = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date());

function heading(day) {
  const title = day.date === todayInBrisbane() ? "Today so far" : "Latest day";
  return `${title}, ${shortDate(day.date)}`;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function card(title) {
  const outer = element("div", "card mb-3");
  const body = element("div", "card-body px-2");
  body.append(element("h2", "h6 px-1", title));
  outer.append(body);
  return [outer, body];
}

function legend(items) {
  const line = element("div", "x-small px-1 mb-2 d-flex gap-3 flex-wrap");
  for (const [className, label] of items) {
    const item = element("span");
    item.append(element("span", `key ${className}`), label);
    line.append(item);
  }
  return line;
}

function table(columns, days) {
  const details = element("details", "px-1 mt-2");
  details.append(element("summary", "x-small", "Show as a table (kWh)"));
  const grid = element("table", "table table-sm x-small mt-2");
  const head = grid.createTHead().insertRow();
  for (const [label] of [["Date"], ...columns]) head.append(element("th", "", label));
  const body = grid.createTBody();
  for (const day of days) {
    const row = body.insertRow();
    row.insertCell().textContent = day.date;
    for (const [, key] of columns) row.insertCell().textContent = day[key].toFixed(1);
  }
  details.append(grid);
  return details;
}

function consumption(days, width) {
  const today = days[0];
  const sources = [
    { key: "solar", label: "Solar", className: "solar" },
    { key: "battery", label: "Battery", className: "battery" },
    { key: "grid", label: "Grid", className: "grid-power" },
  ];
  const [top, topBody] = card(`${heading(today)}: the house used ${kwh(today.house)}`);
  topBody.append(sankey({
    width,
    left: sources.map((s) => ({ ...s, value: today[s.key] })),
    right: [{ key: "house", label: "House", className: "house", value: today.house }],
    links: sources.map((s) => ({ from: s.key, to: "house", value: today[s.key], className: s.className })),
  }));

  const [history, historyBody] = card("Where the house got its power, day by day");
  historyBody.append(
    legend(sources.map((s) => [s.className, s.label])),
    timeline({
      width,
      days,
      right: sources,
      label: (day) => shortDate(day.date),
      tip: (day) => [
        shortDate(day.date),
        ...sources.map((s) => `${s.label}: ${kwh(day[s.key])}`),
        `House: ${kwh(day.house)}`,
      ].join("\n"),
    }),
    table([["Solar", "solar"], ["Battery", "battery"], ["Grid", "grid"], ["House", "house"]], days),
  );
  return [top, history];
}

function gridReport(days, width) {
  const today = days[0];
  const [top, topBody] = card(`${heading(today)}: sent ${kwh(today.sent)}, drew ${kwh(today.drawn)}`);
  topBody.append(sankey({
    width,
    left: [
      { key: "solar", label: "Solar", className: "solar", value: today.sent },
      { key: "drawn", label: "From grid", className: "grid-power", value: today.drawn },
    ],
    right: [
      { key: "sent", label: "To grid", className: "solar", value: today.sent },
      { key: "house", label: "House", className: "house", value: today.grid },
      { key: "battery", label: "Battery", className: "battery", value: today.gridToBattery },
    ],
    links: [
      { from: "solar", to: "sent", value: today.sent, className: "solar" },
      { from: "drawn", to: "house", value: today.grid, className: "grid-power" },
      { from: "drawn", to: "battery", value: today.gridToBattery, className: "grid-power" },
    ],
  }));

  const [history, historyBody] = card("Out of and into the grid, day by day");
  historyBody.append(
    legend([["grid-power", "Drawn from the grid (left)"], ["solar", "Sent to the grid (right)"]]),
    timeline({
      width,
      days,
      left: [{ key: "drawn", className: "grid-power" }],
      right: [{ key: "sent", className: "solar" }],
      label: (day) => shortDate(day.date),
      tip: (day) => `${shortDate(day.date)}\nDrawn: ${kwh(day.drawn)}\nSent: ${kwh(day.sent)}`,
    }),
    table([["Drawn", "drawn"], ["Sent", "sent"]], days),
  );
  return [top, history];
}

async function load(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.text();
}

async function main() {
  const status = document.getElementById("status");
  try {
    const [csv, updated] = await Promise.all([load("daily_energy.csv"), load("updated.txt")]);
    const days = toDays(csv);
    if (!days.length) {
      status.textContent = "No data yet.";
      return;
    }
    const stamp = updated.trim();
    if (stamp) {
      document.getElementById("updated").textContent =
        `Readings to ${shortDate(stamp.slice(0, 10))}, ${stamp.slice(11, 16)}`;
    }
    let drawnWidth = 0;
    const draw = () => {
      // Card padding is taken off the column the charts sit in.
      const width = Math.round(document.querySelector(".tab-content").clientWidth - 16);
      if (width === drawnWidth) return;
      drawnWidth = width;
      document.getElementById("consumption").replaceChildren(...consumption(days, width));
      document.getElementById("grid").replaceChildren(...gridReport(days, width));
    };
    status.hidden = true;
    draw();
    window.addEventListener("resize", draw);
  } catch (error) {
    console.error(error);
    status.textContent = "Could not load the data. Reload the page to try again.";
  }
}

main();

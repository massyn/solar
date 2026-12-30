import { expectedMore, toDays, totals } from "./energy.js";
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

// "8.6 kWh", or for the day in progress "8.6 kWh so far, ~21.8 expected".
function soFar(day, key) {
  if (!day.more) return kwh(day[key]);
  return `${kwh(day[key])} so far, ~${(day[key] + day.more[key]).toFixed(1)} expected`;
}

function card(title) {
  const outer = element("div", "card mb-3");
  const body = element("div", "card-body px-2");
  body.append(element("h2", "h6 px-1", title));
  outer.append(body);
  return [outer, body];
}

function legend(items, estimating) {
  const line = element("div", "x-small px-1 mb-2 d-flex gap-3 flex-wrap");
  for (const [className, label] of items) {
    const item = element("span");
    item.append(element("span", `key ${className}`), label);
    line.append(item);
  }
  if (estimating) {
    const item = element("span");
    item.append(element("span", "key striped"), "Striped: still expected today");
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
    row.insertCell().textContent = day.more ? `${day.date} (so far)` : day.date;
    for (const [, key] of columns) row.insertCell().textContent = day[key].toFixed(1);
  }
  details.append(grid);
  return details;
}

const PERIODS = [
  { label: "Today" },
  { label: "Last week", length: 7 },
  { label: "Last month", length: 30 },
  { label: "All time", length: Infinity },
];
// Kept outside the drawing, which is redone when the window changes width.
let period = PERIODS[0];

// Where the power went: solar and grid in, the battery between, house and export out.
function flows(day, width) {
  const more = day.more ?? {};
  const link = (from, to, key, colour) => ({ from, to, value: day[key], more: more[key], colour });
  return sankey({
    width,
    columns: [
      [
        { key: "solar", label: "Solar", colour: "solar" },
        { key: "grid", label: "Grid", colour: "grid-power" },
      ],
      [{ key: "battery", label: "Battery", colour: "battery" }],
      [
        { key: "sent", label: "To grid", colour: "solar" },
        { key: "house", label: "House", colour: "house" },
      ],
    ],
    links: [
      link("solar", "sent", "sent", "solar"),
      link("solar", "battery", "solarToBattery", "solar"),
      link("solar", "house", "solar", "solar"),
      link("battery", "house", "battery", "battery"),
      link("grid", "battery", "gridToBattery", "grid-power"),
      link("grid", "house", "grid", "grid-power"),
    ],
  });
}

function overview(days, width) {
  const [outer, body] = card("");
  const title = body.querySelector("h2");
  const buttons = element("div", "btn-group w-100 mb-2");
  buttons.setAttribute("role", "group");
  buttons.setAttribute("aria-label", "Period");
  const drawing = element("div");
  const show = () => {
    const day = period.length ? totals(days, period.length) : days[0];
    const name = period.length
      ? `${period.label}, ${shortDate(day.from)} to ${shortDate(day.to)}`
      : heading(day);
    title.textContent = `${name}: the house used ${soFar(day, "house")}`;
    drawing.replaceChildren(flows(day, width));
    for (const button of buttons.children) {
      button.setAttribute("aria-pressed", String(button.textContent === period.label));
      button.classList.toggle("active", button.textContent === period.label);
    }
  };
  for (const choice of PERIODS) {
    const button = element("button", "btn btn-outline-secondary period", choice.label);
    button.type = "button";
    button.addEventListener("click", () => {
      period = choice;
      show();
    });
    buttons.append(button);
  }
  body.prepend(buttons);
  body.append(drawing);
  show();
  return outer;
}

function consumption(days, width) {
  const sources = [
    { key: "solar", label: "Solar", colour: "solar" },
    { key: "battery", label: "Battery", colour: "battery" },
    { key: "grid", label: "Grid", colour: "grid-power" },
  ];

  const [history, historyBody] = card("Where the house got its power, day by day");
  historyBody.append(
    legend(sources.map((s) => [s.colour, s.label]), days[0].more),
    timeline({
      width,
      days,
      right: sources,
      label: (day) => shortDate(day.date),
      tip: (day) => [
        shortDate(day.date),
        ...sources.map((s) => `${s.label}: ${soFar(day, s.key)}`),
        `House: ${soFar(day, "house")}`,
      ].join("\n"),
    }),
    table([["Solar", "solar"], ["Battery", "battery"], ["Grid", "grid"], ["House", "house"]], days),
  );
  return [overview(days, width), history];
}

function gridReport(days, width) {
  const today = days[0];
  const more = today.more ?? {};
  // Short, as the figures so far are on the drawing below.
  const [top, topBody] = card(today.more
    ? `${heading(today)}: expect ~${(today.sent + more.sent).toFixed(1)} kWh sent, ~${(today.drawn + more.drawn).toFixed(1)} kWh drawn`
    : `${heading(today)}: sent ${kwh(today.sent)}, drew ${kwh(today.drawn)}`);
  topBody.append(sankey({
    width,
    columns: [[
      { key: "solar", label: "Solar", colour: "solar" },
      { key: "drawn", label: "From grid", colour: "grid-power" },
    ], [
      { key: "sent", label: "To grid", colour: "solar" },
      { key: "house", label: "House", colour: "house" },
      { key: "battery", label: "Battery", colour: "battery" },
    ]],
    links: [
      { from: "solar", to: "sent", value: today.sent, more: more.sent, colour: "solar" },
      { from: "drawn", to: "house", value: today.grid, more: more.grid, colour: "grid-power" },
      { from: "drawn", to: "battery", value: today.gridToBattery, colour: "grid-power" },
    ],
  }));

  const [history, historyBody] = card("Out of and into the grid, day by day");
  historyBody.append(
    legend([["grid-power", "Drawn from the grid (left)"], ["solar", "Sent to the grid (right)"]], today.more),
    timeline({
      width,
      days,
      left: [{ key: "drawn", colour: "grid-power" }],
      right: [{ key: "sent", colour: "solar" }],
      label: (day) => shortDate(day.date),
      tip: (day) => `${shortDate(day.date)}\nDrawn: ${soFar(day, "drawn")}\nSent: ${soFar(day, "sent")}`,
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
    const [csv, updated, estimate] = await Promise.all(
      ["daily_energy.csv", "updated.txt", "estimate.json"].map(load),
    );
    const days = toDays(csv);
    if (!days.length) {
      status.textContent = "No data yet.";
      return;
    }
    days[0].more = expectedMore(days[0], JSON.parse(estimate), todayInBrisbane());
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

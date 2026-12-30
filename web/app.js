import { bases, expectedMore, group, share, toDays } from "./energy.js";
import { amountText, sankey, timeline } from "./charts.js";

const kwh = (value) => `${value.toFixed(1)} kWh`;
const dateText = (date, options) =>
  new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", options);
const shortDate = (date) => dateText(date, { weekday: "short", day: "numeric", month: "short" });
const dayMonth = (date) => dateText(date, { day: "numeric", month: "short" });
const todayInBrisbane = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date());

// How each grain names a row, its current period and an older newest one.
const GRAINS = {
  daily: {
    name: "Daily", step: "day by day", current: "Today so far", latest: "Latest day",
    label: (row) => shortDate(row.date),
  },
  weekly: {
    name: "Weekly", step: "week by week", current: "This week so far", latest: "Latest week",
    label: (row) => `w/c ${dayMonth(row.date)}`,
  },
  monthly: {
    name: "Monthly", step: "month by month", current: "This month so far", latest: "Latest month",
    label: (row) => dateText(row.date, { month: "short", year: "numeric" }),
  },
  yearly: {
    name: "Yearly", step: "year by year", current: "This year so far", latest: "Latest year",
    label: (row) => row.date.slice(0, 4),
  },
};

// The newest period, with the days it covers.
function heading(row, grain) {
  const title = row.to === todayInBrisbane() ? grain.current : grain.latest;
  if (grain === GRAINS.daily) return `${title}, ${shortDate(row.date)}`;
  const range = row.from === row.to ? dayMonth(row.to) : `${dayMonth(row.from)} to ${dayMonth(row.to)}`;
  return `${title}, ${range}`;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// "8.6 kWh", or for the day in progress "8.6 kWh so far, ~21.8 expected". A
// percentage is of the finished day, so it is only the one figure.
function soFar(day, key, unit) {
  if (unit === "%") {
    const whole = day[key] + (day.more?.[key] ?? 0);
    return `${day.more ? "~" : ""}${amountText(whole, unit)}`;
  }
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

function table(columns, rows, grain, unit) {
  const details = element("details", "px-1 mt-2");
  details.append(element("summary", "x-small", `Show as a table (${unit})`));
  const grid = element("table", "table table-sm x-small mt-2");
  const head = grid.createTHead().insertRow();
  for (const [label] of [["Date"], ...columns]) head.append(element("th", "", label));
  const body = grid.createTBody();
  for (const data of rows) {
    const row = body.insertRow();
    const percent = unit === "%";
    const state = percent ? "expected" : "so far";
    row.insertCell().textContent = data.more ? `${grain.label(data)} (${state})` : grain.label(data);
    for (const [, key] of columns) {
      const value = percent ? data[key] + (data.more?.[key] ?? 0) : data[key];
      row.insertCell().textContent = amountText(value, unit);
    }
  }
  details.append(grid);
  return details;
}

// Where the power went: solar and grid in, the battery between, house and export out.
function flows(day, width, unit) {
  const more = day.more ?? {};
  const link = (from, to, key, colour) => ({ from, to, value: day[key], more: more[key], colour });
  return sankey({
    width,
    unit,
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

// A hover or tap on a row: its dates, then the figures.
function tipTitle(row, grain) {
  if (grain === GRAINS.daily) return grain.label(row);
  return `${grain.label(row)} (${row.days} ${row.days === 1 ? "day" : "days"} of data)`;
}

function consumption(rows, grain, width, unit) {
  const sources = [
    { key: "solar", label: "Solar", colour: "solar" },
    { key: "battery", label: "Battery", colour: "battery" },
    { key: "grid", label: "Grid", colour: "grid-power" },
  ];
  const percent = unit === "%";
  // The bars are shares of what the house used; the drawing above them of all power in.
  const bars = percent ? rows.map((row) => share(row, bases.house)) : rows;
  const newest = percent ? share(rows[0], bases.supply) : rows[0];
  const used = percent
    ? `the house ran on ${sources.map((s) => `${soFar(bars[0], s.key, unit)} ${s.label.toLowerCase()}`).join(", ")}`
    : `the house used ${soFar(rows[0], "house", unit)}`;

  const [top, topBody] = card(`${heading(rows[0], grain)}: ${used}`);
  topBody.append(flows(newest, width, unit));
  if (percent) {
    topBody.append(element("p", "x-small px-1 mb-0", "Shares of all power coming in: solar produced plus grid drawn."));
  }

  const [history, historyBody] = card(`Where the house got its power, ${grain.step}`);
  historyBody.append(
    legend(sources.map((s) => [s.colour, s.label]), newest.more),
    timeline({
      width,
      days: bars,
      unit,
      right: sources,
      label: grain.label,
      tip: (row) => [
        tipTitle(row, grain),
        ...sources.map((s) => `${s.label}: ${soFar(row, s.key, unit)}`),
        ...(percent ? [] : [`House: ${soFar(row, "house", unit)}`]),
      ].join("\n"),
    }),
    table([["Solar", "solar"], ["Battery", "battery"], ["Grid", "grid"], ["House", "house"]], bars, grain, unit),
  );
  return [top, history];
}

function gridReport(rows, grain, width, unit) {
  const percent = unit === "%";
  const series = [
    { key: "drawn", colour: "grid-power" },
    { key: "sent", colour: "solar" },
  ];
  // As shares, drawn and sent make up one full-width bar.
  const bars = percent ? rows.map((row) => share(row, bases.traffic)) : rows;
  const newest = bars[0];
  const more = newest.more ?? {};
  const suffix = percent ? "" : " kWh";
  const whole = (key) => `${amountText(newest[key] + (more[key] ?? 0), unit)}${suffix}`;
  // Short, as the figures so far are on the drawing below.
  const [top, topBody] = card(newest.more
    ? `${heading(newest, grain)}: expect ~${whole("sent")} sent, ~${whole("drawn")} drawn`
    : `${heading(newest, grain)}: sent ${whole("sent")}, drew ${whole("drawn")}`);
  topBody.append(sankey({
    width,
    unit,
    columns: [[
      { key: "solar", label: "Solar", colour: "solar" },
      { key: "drawn", label: "From grid", colour: "grid-power" },
    ], [
      { key: "sent", label: "To grid", colour: "solar" },
      { key: "house", label: "House", colour: "house" },
      { key: "battery", label: "Battery", colour: "battery" },
    ]],
    links: [
      { from: "solar", to: "sent", value: newest.sent, more: more.sent, colour: "solar" },
      { from: "drawn", to: "house", value: newest.grid, more: more.grid, colour: "grid-power" },
      { from: "drawn", to: "battery", value: newest.gridToBattery, colour: "grid-power" },
    ],
  }));

  const [history, historyBody] = card(`Out of and into the grid, ${grain.step}`);
  historyBody.append(
    legend([["grid-power", "Drawn from the grid (left)"], ["solar", "Sent to the grid (right)"]], newest.more),
    timeline({
      width,
      days: bars,
      unit,
      left: percent ? [] : [series[0]],
      right: percent ? series : [series[1]],
      label: grain.label,
      tip: (row) => `${tipTitle(row, grain)}\nDrawn: ${soFar(row, "drawn", unit)}\nSent: ${soFar(row, "sent", unit)}`,
    }),
    table([["Drawn", "drawn"], ["Sent", "sent"]], bars, grain, unit),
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
    const expected = expectedMore(days[0], JSON.parse(estimate), todayInBrisbane());
    const stamp = updated.trim();
    if (stamp) {
      document.getElementById("updated").textContent =
        `Readings to ${shortDate(stamp.slice(0, 10))}, ${stamp.slice(11, 16)}`;
    }
    let grain = GRAINS.daily;
    let unit = "kWh";
    let estimating = false;
    const toggle = document.getElementById("estimate");
    const units = document.getElementById("unit");
    let drawnWidth = 0;
    const picker = document.getElementById("grain");
    const draw = () => {
      // Card padding is taken off the column the charts sit in.
      drawnWidth = Math.round(document.querySelector(".tab-content").clientWidth - 16);
      const key = Object.keys(GRAINS).find((name) => GRAINS[name] === grain);
      days[0].more = estimating ? expected : null;
      const rows = group(days, key);
      document.getElementById("consumption").replaceChildren(...consumption(rows, grain, drawnWidth, unit));
      document.getElementById("grid").replaceChildren(...gridReport(rows, grain, drawnWidth, unit));
      for (const button of picker.children) {
        button.setAttribute("aria-pressed", String(button.textContent === grain.name));
        button.classList.toggle("active", button.textContent === grain.name);
      }
      toggle.setAttribute("aria-pressed", String(estimating));
      toggle.classList.toggle("active", estimating);
      toggle.textContent = `Estimate ${estimating ? "on" : "off"}`;
      for (const button of units.children) {
        button.setAttribute("aria-pressed", String(button.textContent === unit));
        button.classList.toggle("active", button.textContent === unit);
      }
    };
    for (const choice of Object.values(GRAINS)) {
      const button = element("button", "btn btn-outline-secondary grain", choice.name);
      button.type = "button";
      button.addEventListener("click", () => {
        grain = choice;
        draw();
      });
      picker.append(button);
    }
    for (const choice of ["kWh", "%"]) {
      const button = element("button", "btn btn-outline-light unit", choice);
      button.type = "button";
      button.addEventListener("click", () => {
        unit = choice;
        draw();
      });
      units.append(button);
    }
    // There is nothing to estimate unless the newest day is still today.
    toggle.disabled = !expected;
    toggle.addEventListener("click", () => {
      estimating = !estimating;
      draw();
    });
    status.hidden = true;
    toggle.hidden = false;
    picker.hidden = false;
    units.hidden = false;
    draw();
    window.addEventListener("resize", () => {
      const width = Math.round(document.querySelector(".tab-content").clientWidth - 16);
      if (width !== drawnWidth) draw();
    });
  } catch (error) {
    console.error(error);
    status.textContent = "Could not load the data. Reload the page to try again.";
  }
}

main();

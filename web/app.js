import { bases, expectedMore, group, share, toDays } from "./energy.js";
import { amountText, sankey, timeline } from "./charts.js";
import { costReport } from "./cost.js";
import { savingsReport } from "./savings.js";
import {
  card, element, GRAINS, heading, legend, shortDate, table, tipTitle, todayInBrisbane,
} from "./ui.js";

const kwh = (value) => `${value.toFixed(1)} kWh`;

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
    const [csv, updated, estimate, priced] = await Promise.all(
      ["daily_energy.csv", "updated.txt", "estimate.json", "cost.json"].map(load),
    );
    const days = toDays(csv);
    if (!days.length) {
      status.textContent = "No data yet.";
      return;
    }
    const tariff = JSON.parse(priced);
    const expected = expectedMore(days[0], JSON.parse(estimate), todayInBrisbane());
    const stamp = updated.trim();
    if (stamp) {
      document.getElementById("updated").textContent =
        `Readings to ${shortDate(stamp.slice(0, 10))}, ${stamp.slice(11, 16)}`;
    }
    let grain = GRAINS.daily;
    let unit = "kWh";
    // The Cost and Savings tabs share a choice between energy and money.
    let moneyUnit = "$";
    let estimating = false;
    const toggle = document.getElementById("estimate");
    const units = document.getElementById("unit");
    let drawnWidth = 0;
    const picker = document.getElementById("grain");
    // The top bar's switches are those of the tab on show. The money tabs are from
    // actual readings, so they have no estimate.
    const switches = () => {
      const onMoney = document.querySelector("#cost.active, #savings.active") !== null;
      const chosen = onMoney ? moneyUnit : unit;
      toggle.hidden = onMoney;
      units.replaceChildren(...["kWh", onMoney ? "$" : "%"].map((choice) => {
        const button = element("button", "btn btn-outline-light unit", choice);
        button.type = "button";
        button.classList.toggle("active", choice === chosen);
        button.setAttribute("aria-pressed", String(choice === chosen));
        button.addEventListener("click", () => {
          if (onMoney) moneyUnit = choice;
          else unit = choice;
          draw();
        });
        return button;
      }));
    };
    const draw = () => {
      switches();
      // Card padding is taken off the column the charts sit in.
      drawnWidth = Math.round(document.querySelector(".tab-content").clientWidth - 16);
      days[0].more = estimating ? expected : null;
      const rows = group(days, grain.key);
      document.getElementById("consumption").replaceChildren(...consumption(rows, grain, drawnWidth, unit));
      document.getElementById("grid").replaceChildren(...gridReport(rows, grain, drawnWidth, unit));
      document.getElementById("cost").replaceChildren(...costReport(tariff, grain, drawnWidth, moneyUnit));
      document.getElementById("savings").replaceChildren(...savingsReport(tariff, grain, drawnWidth, moneyUnit));
      for (const button of picker.children) {
        button.setAttribute("aria-pressed", String(button.textContent === grain.name));
        button.classList.toggle("active", button.textContent === grain.name);
      }
      toggle.setAttribute("aria-pressed", String(estimating));
      toggle.classList.toggle("active", estimating);
      toggle.textContent = `Estimate ${estimating ? "on" : "off"}`;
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
    // There is nothing to estimate unless the newest day is still today.
    toggle.disabled = !expected;
    toggle.addEventListener("click", () => {
      estimating = !estimating;
      draw();
    });
    document.addEventListener("shown.bs.tab", switches);
    status.hidden = true;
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

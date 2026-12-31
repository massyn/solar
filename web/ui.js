// What the tabs share: the grains, their headings, and the cards around the drawings.

import { amountText } from "./charts.js";

const dateText = (date, options) =>
  new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", options);
export const shortDate = (date) => dateText(date, { weekday: "short", day: "numeric", month: "short" });
const dayMonth = (date) => dateText(date, { day: "numeric", month: "short" });
export const todayInBrisbane = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date());

// How each grain names a row, its current period and an older newest one.
export const GRAINS = {
  daily: {
    key: "daily", name: "Daily", step: "day by day", current: "Today so far", latest: "Latest day",
    label: (row) => shortDate(row.date),
  },
  weekly: {
    key: "weekly", name: "Weekly", step: "week by week", current: "This week so far", latest: "Latest week",
    label: (row) => `w/c ${dayMonth(row.date)}`,
  },
  monthly: {
    key: "monthly", name: "Monthly", step: "month by month", current: "This month so far", latest: "Latest month",
    label: (row) => dateText(row.date, { month: "short", year: "numeric" }),
  },
  yearly: {
    key: "yearly", name: "Yearly", step: "year by year", current: "This year so far", latest: "Latest year",
    label: (row) => row.date.slice(0, 4),
  },
};

// The newest period, with the days it covers.
export function heading(row, grain) {
  const title = row.to === todayInBrisbane() ? grain.current : grain.latest;
  if (grain === GRAINS.daily) return `${title}, ${shortDate(row.date)}`;
  const range = row.from === row.to ? dayMonth(row.to) : `${dayMonth(row.from)} to ${dayMonth(row.to)}`;
  return `${title}, ${range}`;
}

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function card(title) {
  const outer = element("div", "card mb-3");
  const body = element("div", "card-body px-2");
  body.append(element("h2", "h6 px-1", title));
  outer.append(body);
  return [outer, body];
}

export function legend(items, estimating) {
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

// Each column is [label, key], with its own unit where it differs from the rest.
export function table(columns, rows, grain, unit) {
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
  const scroller = element("div", "table-responsive");
  scroller.append(grid);
  details.append(scroller);
  return details;
}

// A hover or tap on a row: its dates, then the figures.
export function tipTitle(row, grain) {
  if (grain === GRAINS.daily) return grain.label(row);
  return `${grain.label(row)} (${row.days} ${row.days === 1 ? "day" : "days"} of data)`;
}

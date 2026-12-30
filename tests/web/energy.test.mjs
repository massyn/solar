import assert from "node:assert/strict";
import { test } from "node:test";

import { bases, expectedMore, group, periodStart, share, toDays } from "../../web/energy.js";

const header = "the_date,epv,e_input,e_output,e_charge,e_discharge,e_grid_charge";

test("splits a day into sources, counting grid charging once", () => {
  const [day] = toDays(`${header}\n2026-01-01,30,10,5,12,8,2`);
  // Solar 30: 5 to the grid, 10 to the battery, 15 straight to the house.
  assert.deepEqual([day.solar, day.battery, day.grid, day.house], [15, 8, 8, 31]);
  assert.deepEqual([day.sent, day.drawn, day.gridToBattery], [5, 10, 2]);
});

test("newest first, without the all-zero days", () => {
  const days = toDays(`${header}\n2026-01-01,1,0,0,0,0,0\n2026-01-02,2,0,0,0,0,0\n2025-12-31,0,0,0,0,0,0`);
  assert.deepEqual(days.map((day) => day.date), ["2026-01-02", "2026-01-01"]);
});

test("an estimate applies only to today's own figures", () => {
  const estimate = { date: "2026-01-02", remaining: { solar: 1, battery: 2, grid: 3, sent: 4, charge: 5 } };
  const day = { date: "2026-01-02" };
  const more = expectedMore(day, estimate, "2026-01-02");
  assert.deepEqual([more.house, more.drawn, more.sent, more.solarToBattery], [6, 3, 4, 5]);
  assert.equal(expectedMore(day, estimate, "2026-01-03"), null);
  assert.equal(expectedMore({ date: "2026-01-01" }, estimate, "2026-01-02"), null);
});

test("weeks start on Monday, months and years on the first", () => {
  assert.equal(periodStart("2026-12-28", "weekly"), "2026-12-28"); // a Monday
  assert.equal(periodStart("2027-01-03", "weekly"), "2026-12-28"); // that Sunday
  assert.equal(periodStart("2026-12-30", "monthly"), "2026-12-01");
  assert.equal(periodStart("2026-12-30", "yearly"), "2026-01-01");
});

test("groups days into periods, keeping what is still expected of the newest", () => {
  const days = toDays(`${header}\n2026-11-30,1,0,0,0,0,0\n2026-12-01,2,0,0,0,0,0\n2026-12-02,4,0,0,0,0,0`);
  days[0].more = { solar: 3 };
  const months = group(days, "monthly");
  assert.deepEqual(months.map((m) => [m.date, m.solar, m.days]), [["2026-12-01", 6, 2], ["2026-11-01", 1, 1]]);
  assert.deepEqual([months[0].from, months[0].to, months[0].more], ["2026-12-01", "2026-12-02", { solar: 3 }]);
  assert.equal(group(days, "weekly").length, 1);
});

test("shares of the house add to 100, estimate included", () => {
  const row = { days: 3, solar: 1, battery: 1, grid: 2, house: 4, more: { solar: 4, house: 4 } };
  const pct = share(row, bases.house);
  assert.deepEqual([pct.solar, pct.more.solar, pct.grid, pct.house + pct.more.house], [12.5, 50, 25, 100]);
  assert.equal(pct.days, 3);
});

test("a period with nothing in it is 0%, not a division by zero", () => {
  assert.equal(share({ drawn: 0, sent: 0 }, bases.traffic).drawn, 0);
});

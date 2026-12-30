import assert from "node:assert/strict";
import { test } from "node:test";

import { expectedMore, toDays, totals } from "../../web/energy.js";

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

test("totals cover calendar days, so a missing day is not made up from older ones", () => {
  const days = toDays(`${header}\n2026-01-01,1,0,0,0,0,0\n2026-01-03,2,0,0,0,0,0\n2026-01-09,4,0,0,0,0,0`);
  const week = totals(days, 7);
  assert.deepEqual([week.solar, week.from, week.to], [6, "2026-01-03", "2026-01-09"]);
  assert.equal(totals(days).solar, 7);
});

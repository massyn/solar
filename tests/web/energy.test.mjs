import assert from "node:assert/strict";
import { test } from "node:test";

import { toDays } from "../../web/energy.js";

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

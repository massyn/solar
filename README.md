# solar

Collects AlphaESS solar and battery data with [posture](https://pypi.org/project/posture/)
and keeps it as CSV.

## Data

| File | Contents |
| --- | --- |
| `data/power/<year>/<date>.csv` | A reading about every 5 minutes: watts, and battery charge in percent (`cbat`). A negative `pbat` is the battery charging. |
| `data/daily_energy/<year>.csv` | One row per day, in kWh. |

Times are local to the system, with the UTC offset. A date with no history comes back
from AlphaESS as zeros in `daily_energy` and has no power file.

## Website

<https://solar.massyn.net> shows where the house's power came from and what went to and
from the grid, built from `data/daily_energy`. The `Collect` workflow publishes it to
GitHub Pages after each run.

- Solar to the house = generated, less exported and less solar put into the battery.
- Battery = discharged. Grid = imported, less what went into the battery.

The Cost tab estimates the bill: power drawn from the grid priced by time of day, less the
feed-in credit. On it the top bar switches between $ (the default) and kWh. Rates and hours are in [tariff.yaml](tariff.yaml), and
apply to all history. The 5-minute readings say when power moved; each day is adjusted to the
metered totals in `daily_energy`. There is no daily supply charge in the figure.

The Savings tab compares that with having no solar: everything the house used, bought at
the rate for the time it was used. What solar and the battery supplied is saved, and so is the
feed-in credit. The battery counts as delayed solar, including the little it takes from the grid.

Every graph on every tab follows one choice of daily, weekly (from Monday), monthly or
yearly: the drawing shows the newest period and the bars below it show each one.

The kWh / % switch in the top bar turns the Consumption and Grid graphs into shares. Consumption bars are
shares of what the house used, grid bars of the traffic both ways, and the consumption
drawing of all power coming in (solar produced plus grid drawn).
Solar flows to the house, the battery and the grid; the battery then flows to the house.
What goes into it and what comes out differ, through losses and what is left for later.

Today's estimate (not on the Cost or Savings tabs) is off until switched on in the top bar. While a day is in progress, the striped part is an estimate of what is left of it: the
average of the same hours over the last 7 complete days of 5-minute readings.

To preview it: `python build_site.py`, then `python -m http.server -d .cache/site`.

## Schedule

The `Collect` workflow runs hourly, and on each push to `main` that changes anything
outside `data/`. It commits to `main`, and
fetches from the day before the latest power file up to today, overwriting those days,
so missed runs are caught up by the next one.

To backfill, run the workflow by hand with a start date. Each day takes about 20 seconds.

## Run it locally

Copy `.env.example` to `.env`, fill it in, then:

```bash
./run.sh
./run.sh --start 2026-01-01
```

Tests: `pip install pytest`, then `pytest`, and `node --test tests/web/*.mjs`.

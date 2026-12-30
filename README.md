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

Tests: `pip install pytest`, then `pytest`.

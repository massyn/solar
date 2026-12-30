"""Collect AlphaESS power and energy readings into CSV files under data/.

python collect.py                      # catch up from the latest day held
python collect.py --start 2026-01-01   # backfill from a given day
"""

from __future__ import annotations

import argparse
import logging
import os
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
from dotenv import load_dotenv
from posture import CCM

logger = logging.getLogger("collect")

# How far back the first run goes, today included.
FIRST_RUN_DAYS = 31
# Left out of the files: the data is for one system, and the serial identifies it.
# _collected_at would change every row on every run.
DROPPED_COLUMNS = ["sys_sn", "_collected_at"]


def latest_day(data_dir: Path) -> date | None:
    """The most recent day that has a power file."""
    names = [path.stem for path in data_dir.glob("power/*/*.csv")]
    return date.fromisoformat(max(names)) if names else None


def days_to_collect(latest: date | None, today: date, start: date | None) -> list[date]:
    """Days to fetch, oldest first, so an interrupted run leaves no gap.

    Without ``start``, resume from the day before the latest one held: that
    day and the latest may have been saved before they were over.
    """
    if start is None:
        if latest is None:
            start = today - timedelta(days=FIRST_RUN_DAYS - 1)
        else:
            start = min(latest, today) - timedelta(days=1)
    return [start + timedelta(days=n) for n in range((today - start).days + 1)]


def write_csv(df: pd.DataFrame, path: Path) -> None:
    """Replace ``path`` in one step, so a killed run cannot truncate it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    df.to_csv(temporary, index=False, lineterminator="\n")
    temporary.replace(path)


def save_power(df: pd.DataFrame, data_dir: Path, day: date, zone: ZoneInfo) -> None:
    """Overwrite the day's file. An empty response leaves any file as it is."""
    if df.empty:
        logger.info("%s: no power readings", day)
        return
    out = df.drop(columns=DROPPED_COLUMNS, errors="ignore").sort_values("upload_time")
    out["upload_time"] = (
        out["upload_time"].dt.tz_convert(zone).map(lambda stamp: stamp.isoformat())
    )
    write_csv(out, data_dir / "power" / str(day.year) / f"{day.isoformat()}.csv")
    logger.info("%s: %d power readings", day, len(out))


def save_daily_energy(df: pd.DataFrame, data_dir: Path) -> None:
    """Add or replace rows, by date, in the year's file."""
    if df.empty:
        return
    new = df.drop(columns=DROPPED_COLUMNS, errors="ignore")
    new["the_date"] = new["the_date"].dt.strftime("%Y-%m-%d")
    for year, rows in new.groupby(new["the_date"].str[:4]):
        path = data_dir / "daily_energy" / f"{year}.csv"
        if path.exists():
            held = pd.read_csv(path)
            rows = pd.concat([held[~held["the_date"].isin(rows["the_date"])], rows])
        write_csv(rows.sort_values("the_date"), path)


def mask_serials(ccm: CCM) -> None:
    """Keep the serial number out of the GitHub Actions log, which is public
    for a public repository. Also checks there is exactly one system."""
    serials = list(ccm.collect("systems")["sys_sn"])
    if os.getenv("GITHUB_ACTIONS") == "true":
        for serial in serials:
            print(f"::add-mask::{serial}", flush=True)
    if len(serials) != 1:
        raise RuntimeError(
            f"Expected one system on the AlphaESS account, found {len(serials)}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--start",
        type=date.fromisoformat,
        help="first day to fetch (YYYY-MM-DD); default is to catch up",
    )
    args = parser.parse_args()

    load_dotenv()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    data_dir = Path(os.getenv("DATA_DIR", "data"))
    zone = ZoneInfo(os.environ["ALPHAESS_TIMEZONE"])
    today = datetime.now(zone).date()
    days = days_to_collect(latest_day(data_dir), today, args.start)
    if not days:
        parser.error(f"--start is after today ({today})")

    ccm = CCM("alphaess")
    mask_serials(ccm)
    logger.info("Collecting %s to %s", days[0], days[-1])
    # A day at a time, saving as it goes, so a failure keeps what was fetched.
    # daily_energy goes first: the power file is what marks a day as held.
    for day in days:
        span = {"start_date": day.isoformat(), "end_date": day.isoformat()}
        save_daily_energy(ccm.collect("daily_energy", **span), data_dir)
        save_power(ccm.collect("power", **span), data_dir, day, zone)


if __name__ == "__main__":
    main()

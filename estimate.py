"""What the rest of an unfinished day usually adds, from the 5-minute readings."""

from __future__ import annotations

import csv
from datetime import datetime
from pathlib import Path

HISTORY_DAYS = 7
# A day has 288 five-minute readings; one with big holes would drag the average down.
COMPLETE_DAY_READINGS = 270
READINGS_PER_HOUR = 12


def house_split(row: dict[str, str]) -> tuple[float, float, float]:
    """Where the house's power came from in one reading: solar, battery and grid
    watts."""
    load, ppv, pbat = (float(row.get(name) or 0) for name in ("load", "ppv", "pbat"))
    solar = min(ppv, load)
    battery = min(max(pbat, 0.0), load - solar)
    return solar, battery, load - solar - battery


def _remaining(rows: list[dict[str, str]], after: str) -> dict[str, float]:
    """kWh in the readings later in the day than ``after`` (HH:MM:SS)."""
    totals = dict.fromkeys(("solar", "battery", "grid", "sent", "charge"), 0.0)
    for row in rows:
        if datetime.fromisoformat(row["upload_time"]).strftime("%H:%M:%S") <= after:
            continue
        ppv, pbat, feed_in = (
            float(row[name] or 0) for name in ("ppv", "pbat", "feed_in")
        )
        solar, battery, grid = house_split(row)
        for key, watts in (
            ("solar", solar),
            ("battery", battery),
            ("grid", grid),
            ("sent", feed_in),
            # Spare solar going into the battery; charging from the grid is left out.
            ("charge", min(max(-pbat, 0.0), max(ppv - solar, 0.0))),
        ):
            totals[key] += watts / READINGS_PER_HOUR / 1000
    return totals


def estimate(data_dir: Path) -> dict:
    """The newest day's date and what is still expected of it, taken as the
    average of the same hours over the last complete days. Empty without history."""
    files = sorted(data_dir.glob("power/*/*.csv"), key=lambda path: path.name)
    if not files:
        return {}

    def read(path: Path) -> list[dict[str, str]]:
        with path.open(encoding="utf-8", newline="") as handle:
            return list(csv.DictReader(handle))

    latest = files[-1]
    last = datetime.fromisoformat(read(latest)[-1]["upload_time"])
    history: list[list[dict[str, str]]] = []
    for path in reversed(files[:-1]):
        rows = read(path)
        if len(rows) >= COMPLETE_DAY_READINGS:
            history.append(rows)
        if len(history) == HISTORY_DAYS:
            break
    if not history:
        return {}

    days = [_remaining(rows, last.strftime("%H:%M:%S")) for rows in history]
    return {
        "date": latest.stem,
        "remaining": {
            key: round(sum(day[key] for day in days) / len(days), 2) for key in days[0]
        },
    }

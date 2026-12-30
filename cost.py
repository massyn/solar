"""Price each day's grid traffic by the time of day it happened, from tariff.yaml.

The 5-minute readings say when power was drawn and sent; the daily totals are
what was metered. Each day's readings are adjusted to add up to its total.
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from pathlib import Path

import yaml

READINGS_PER_HOUR = 12


@dataclass(frozen=True)
class Band:
    name: str
    rate: float
    start: time | None = None
    end: time | None = None

    def covers(self, moment: time) -> bool:
        if self.start is None or self.end is None:
            return False
        if self.start < self.end:
            return self.start <= moment < self.end
        return moment >= self.start or moment < self.end


@dataclass(frozen=True)
class Tariff:
    zone: timezone
    bands: tuple[Band, ...]
    feed_in_rate: float

    def band_at(self, moment: datetime) -> int:
        """The index of the band a reading falls in."""
        local = moment.astimezone(self.zone).time()
        for index, band in enumerate(self.bands):
            if band.covers(local):
                return index
        return next(i for i, band in enumerate(self.bands) if band.start is None)


def _clock(value: object) -> time:
    # Unquoted, YAML reads 16:00 as the number 960.
    if not isinstance(value, str):
        raise TypeError(f'Tariff times must be quoted, like "16:00": got {value!r}')
    return time.fromisoformat(value)


def load_tariff(path: Path) -> Tariff:
    config = yaml.safe_load(path.read_text(encoding="utf-8"))
    bands = []
    for entry in config["bands"]:
        if ("from" in entry) != ("to" in entry):
            raise ValueError(f"Band {entry['name']} needs both from and to, or neither")
        times = (_clock(entry["from"]), _clock(entry["to"])) if "from" in entry else ()
        bands.append(Band(entry["name"], float(entry["rate"]), *times))
    if sum(band.start is None for band in bands) != 1:
        raise ValueError("The tariff needs exactly one band without times")
    return Tariff(
        timezone(timedelta(hours=config["utc_offset"])),
        tuple(bands),
        float(config["feed_in"]["rate"]),
    )


def _metered(amounts: list[float], total: str | None) -> list[float]:
    """The readings' kWh adjusted to add up to the day's metered total. What the
    readings miss is mostly a small steady draw, so it is spread evenly over them;
    any excess is scaled off."""
    if not total:
        return amounts
    read, metered = sum(amounts), float(total)
    if metered >= read:
        return [amount + (metered - read) / len(amounts) for amount in amounts]
    return [amount * metered / read for amount in amounts]


def _day(path: Path, totals: dict[str, str], tariff: Tariff) -> dict | None:
    with path.open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    if not rows:
        return None

    def kwh(column: str, total: str) -> list[float]:
        amounts = [float(r[column] or 0) / READINGS_PER_HOUR / 1000 for r in rows]
        return _metered(amounts, totals.get(total))

    # AlphaESS calls the power drawn from the grid grid_charge.
    drawn = [0.0] * len(tariff.bands)
    for row, amount in zip(rows, kwh("grid_charge", "e_input")):
        drawn[tariff.band_at(datetime.fromisoformat(row["upload_time"]))] += amount
    sent = sum(kwh("feed_in", "e_output"))

    day: dict = {"date": path.stem}
    for index, band in enumerate(tariff.bands):
        day[f"kwh{index}"] = round(drawn[index], 4)
        day[f"cost{index}"] = round(drawn[index] * band.rate, 4)
    day["drawn"] = round(sum(drawn), 4)
    day["sent"] = round(sent, 4)
    day["feedIn"] = round(sent * tariff.feed_in_rate, 4)
    day["net"] = round(
        sum(day[f"cost{i}"] for i in range(len(tariff.bands))) + day["feedIn"], 4
    )
    return day


def costs(data_dir: Path, tariff: Tariff) -> dict:
    """The tariff's rates and every day with readings, newest first."""
    totals: dict[str, dict[str, str]] = {}
    for path in data_dir.glob("daily_energy/*.csv"):
        with path.open(encoding="utf-8", newline="") as handle:
            totals.update({row["the_date"]: row for row in csv.DictReader(handle)})

    files = sorted(
        data_dir.glob("power/*/*.csv"), key=lambda path: path.name, reverse=True
    )
    days = [_day(path, totals.get(path.stem, {}), tariff) for path in files]
    return {
        "bands": [{"name": band.name, "rate": band.rate} for band in tariff.bands],
        "feedInRate": tariff.feed_in_rate,
        "days": [day for day in days if day],
    }

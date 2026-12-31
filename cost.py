"""Price each day's power by the time of day it moved, from tariff.yaml: the grid
traffic, and what the house used from each source.

The 5-minute readings say when power was drawn and sent; the daily totals are
what was metered. Each day's readings are adjusted to add up to its total.
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from pathlib import Path

import yaml

from estimate import house_split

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


def _scaled(amounts: list[float], total: float | None) -> list[float]:
    """The readings' kWh in the same proportions, adding up to the metered total.
    Unlike the grid's, a shortfall in solar is not spread into the night."""
    if total is None:
        return amounts
    read = sum(amounts)
    if not read:
        return [total / len(amounts)] * len(amounts)
    return [amount * total / read for amount in amounts]


def _house_totals(totals: dict[str, str]) -> tuple[float, float, float] | None:
    """What the house used from solar, battery and grid by the day's meters,
    worked out as web/energy.js does for the Consumption tab."""
    names = (
        "epv",
        "e_input",
        "e_output",
        "e_charge",
        "e_discharge",
        "e_grid_charge",
    )
    if not all(totals.get(name) for name in names):
        return None
    epv, drawn, sent, charge, discharge, grid_charge = (
        float(totals[name]) for name in names
    )
    grid_to_battery = min(grid_charge, drawn)
    solar_to_battery = max(charge - grid_to_battery, 0.0)
    return (
        max(epv - sent - solar_to_battery, 0.0),
        discharge,
        max(drawn - grid_to_battery, 0.0),
    )


def _house(
    rows: list[dict[str, str]],
    bands: list[int],
    totals: dict[str, str],
    tariff: Tariff,
) -> dict[str, float]:
    """kWh and dollars at the tariff for each source the house used."""

    def watts(row: dict[str, str]) -> tuple[float, float, float]:
        solar, battery, _ = house_split(row)
        # The house's grid use is what was drawn, as the Cost tab prices it, less
        # what charged the battery: the charging that spare solar did not cover.
        ppv, pbat, drawn = (float(row[n] or 0) for n in ("ppv", "pbat", "grid_charge"))
        from_grid = max(-pbat - max(ppv - solar, 0.0), 0.0)
        return solar, battery, max(drawn - from_grid, 0.0)

    solar, battery, grid = (
        [value / READINGS_PER_HOUR / 1000 for value in source]
        for source in zip(*(watts(row) for row in rows))
    )
    metered = _house_totals(totals)
    if metered:
        solar = _scaled(solar, metered[0])
        battery = _scaled(battery, metered[1])
        grid = _metered(grid, str(metered[2]))

    out = {}
    for name, amounts in (("solar", solar), ("battery", battery), ("grid", grid)):
        cost = sum(a * tariff.bands[b].rate for a, b in zip(amounts, bands))
        out[f"{name}Kwh"] = round(sum(amounts), 4)
        out[f"{name}Cost"] = round(cost, 4)
    return out


def _day(path: Path, totals: dict[str, str], tariff: Tariff) -> dict | None:
    with path.open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    if not rows:
        return None

    def kwh(column: str, total: str) -> list[float]:
        amounts = [float(r[column] or 0) / READINGS_PER_HOUR / 1000 for r in rows]
        return _metered(amounts, totals.get(total))

    # AlphaESS calls the power drawn from the grid grid_charge.
    bands = [tariff.band_at(datetime.fromisoformat(row["upload_time"])) for row in rows]
    drawn = [0.0] * len(tariff.bands)
    for band, amount in zip(bands, kwh("grid_charge", "e_input")):
        drawn[band] += amount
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
    return day | _house(rows, bands, totals, tariff)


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

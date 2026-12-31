from datetime import datetime
from pathlib import Path

import pytest

from cost import costs, load_tariff

TARIFF = load_tariff(Path(__file__).parent.parent / "tariff.yaml")


@pytest.mark.parametrize(
    ("clock", "name"),
    [
        ("00:00", "Shoulder"),
        ("10:59", "Shoulder"),
        ("11:00", "Off-peak"),
        ("15:59", "Off-peak"),
        ("16:00", "Peak"),
        ("20:59", "Peak"),
        ("21:00", "Shoulder"),
    ],
)
def test_bands_start_on_time_and_shoulder_runs_overnight(clock, name):
    moment = datetime.fromisoformat(f"2026-01-01T{clock}:00+10:00")
    assert TARIFF.bands[TARIFF.band_at(moment)].name == name


def test_times_are_converted_to_the_tariffs_zone():
    # 17:00 where clocks are an hour ahead is 16:00 AEST.
    moment = datetime.fromisoformat("2026-01-01T17:00:00+11:00")
    assert TARIFF.bands[TARIFF.band_at(moment)].name == "Peak"


def write_day(data: Path, date: str, totals: str, *readings: str) -> None:
    (data / "power" / "2026").mkdir(parents=True, exist_ok=True)
    (data / "daily_energy").mkdir(exist_ok=True)
    (data / "daily_energy" / "2026.csv").write_text(
        f"the_date,e_input,e_output\n{date},{totals}\n"
    )
    lines = [f"{date}T{reading}" for reading in readings]
    (data / "power" / "2026" / f"{date}.csv").write_text(
        "\n".join(["upload_time,grid_charge,feed_in,ppv,load,pbat", *lines]) + "\n"
    )


def test_prices_each_band_and_credits_the_feed_in(tmp_path):
    # 12 kW for five minutes is 1 kWh.
    write_day(
        tmp_path,
        "2026-01-01",
        "2,1",
        "12:00:00+10:00,12000,12000",
        "17:00:00+10:00,12000,0",
    )
    (day,) = costs(tmp_path, TARIFF)["days"]
    assert (day["kwh0"], day["kwh1"], day["kwh2"], day["sent"]) == (1, 0, 1, 1)
    assert day["feedIn"] == -0.03
    assert day["net"] == pytest.approx(0.473077 + 0.069146 - 0.03, abs=1e-3)


@pytest.mark.parametrize(("metered", "each"), [(3, 1.5), (1, 0.5)])
def test_readings_are_adjusted_to_the_metered_total(tmp_path, metered, each):
    write_day(
        tmp_path,
        "2026-01-01",
        f"{metered},0",
        "12:00:00+10:00,12000,0",
        "17:00:00+10:00,12000,0",
    )
    (day,) = costs(tmp_path, TARIFF)["days"]
    assert (day["kwh0"], day["kwh2"]) == (each, each)


def test_prices_what_the_house_used_from_each_source(tmp_path):
    # Noon is off-peak and all solar; 5pm is peak, half battery and half grid.
    write_day(
        tmp_path,
        "2026-01-01",
        "1,0",
        "12:00:00+10:00,0,0,12000,12000,0",
        "17:00:00+10:00,12000,0,0,24000,12000",
    )
    (day,) = costs(tmp_path, TARIFF)["days"]
    assert day["gridCost"] == day["cost0"]
    assert (day["solarKwh"], day["batteryKwh"], day["gridKwh"]) == (1, 1, 1)
    assert day["solarCost"] == pytest.approx(0.069146, abs=1e-4)
    assert day["batteryCost"] == pytest.approx(0.473077, abs=1e-4)
    assert day["gridCost"] == pytest.approx(0.473077, abs=1e-4)


def test_the_house_adds_up_to_the_days_meters(tmp_path):
    write_day(tmp_path, "2026-01-01", "0,0", "12:00:00+10:00,0,0,12000,12000,0")
    (tmp_path / "daily_energy" / "2026.csv").write_text(
        "the_date,epv,e_input,e_output,e_charge,e_discharge,e_grid_charge\n"
        "2026-01-01,10,4,3,2,5,1\n"
    )
    (day,) = costs(tmp_path, TARIFF)["days"]
    # Solar 10 less 3 sent and 1 into the battery; grid 4 less 1 into it.
    assert (day["solarKwh"], day["batteryKwh"], day["gridKwh"]) == (6, 5, 3)


def test_unquoted_times_are_refused(tmp_path):
    path = tmp_path / "tariff.yaml"
    path.write_text(
        "utc_offset: 10\nfeed_in: {rate: 0}\n"
        "bands:\n  - {name: Peak, rate: 1, from: 16:00, to: 21:00}\n"
    )
    with pytest.raises(TypeError, match="quoted"):
        load_tariff(path)

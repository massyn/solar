import json
import sys
import time
from datetime import date, datetime
from zoneinfo import ZoneInfo

import pandas as pd
import requests

import collect
from collect import days_to_collect, latest_day, save_daily_energy, save_power

ZONE = ZoneInfo("Australia/Brisbane")
TODAY = date(2026, 12, 30)


def power(*stamps: str, ppv: float = 1.0) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "sys_sn": "SERIAL",
            "upload_time": pd.to_datetime(list(stamps), utc=True),
            "ppv": ppv,
            "_collected_at": pd.Timestamp.now(tz="UTC"),
        }
    )


def energy(day: str, epv: float) -> pd.DataFrame:
    return pd.DataFrame(
        {"sys_sn": "SERIAL", "the_date": pd.to_datetime([day], utc=True), "epv": epv}
    )


def test_first_run_takes_31_days():
    days = days_to_collect(None, TODAY, None)
    assert (days[0], days[-1], len(days)) == (date(2026, 11, 30), TODAY, 31)


def test_catches_up_from_the_day_before_the_latest_held():
    days = days_to_collect(date(2026, 12, 25), TODAY, None)
    assert days == [date(2026, 12, d) for d in range(24, 31)]


def test_today_and_yesterday_are_fetched_again():
    assert days_to_collect(TODAY, TODAY, None) == [date(2026, 12, 29), TODAY]


def test_start_overrides_what_is_held():
    assert days_to_collect(TODAY, TODAY, date(2026, 12, 28))[0] == date(2026, 12, 28)


def test_latest_day_spans_years(tmp_path):
    assert latest_day(tmp_path) is None
    save_power(power("2026-12-31T00:00Z"), tmp_path, date(2026, 12, 31), ZONE)
    save_power(power("2027-01-01T00:00Z"), tmp_path, date(2027, 1, 1), ZONE)
    assert latest_day(tmp_path) == date(2027, 1, 1)


def test_power_file_is_overwritten_in_local_time_without_serial(tmp_path):
    save_power(power("2026-12-29T14:05Z"), tmp_path, TODAY, ZONE)
    save_power(
        power("2026-12-29T14:10Z", "2026-12-29T14:05Z", ppv=2.0), tmp_path, TODAY, ZONE
    )
    save_power(power(), tmp_path, TODAY, ZONE)  # empty response keeps the file

    lines = (tmp_path / "power/2026/2026-12-30.csv").read_text().splitlines()
    assert lines == [
        "upload_time,ppv",
        "2026-12-30T00:05:00+10:00,2.0",
        "2026-12-30T00:10:00+10:00,2.0",
    ]


def test_daily_energy_replaces_a_day_and_keeps_the_others(tmp_path):
    save_daily_energy(energy("2026-12-29", 5.0), tmp_path)
    save_daily_energy(energy("2026-12-30", 1.0), tmp_path)
    save_daily_energy(energy("2026-12-30", 9.0), tmp_path)

    lines = (tmp_path / "daily_energy/2026.csv").read_text().splitlines()
    assert lines == ["the_date,epv", "2026-12-29,5.0", "2026-12-30,9.0"]


def test_main_runs_through_posture_and_hides_the_serial(tmp_path, monkeypatch, capsys):
    """The real collector, with only the HTTP call and the pacing replaced."""

    def get(self, url, params=None, **kwargs):
        day = (params or {}).get("queryDate")
        if url.endswith("/getEssList"):
            data = [{"sysSn": "SERIAL"}]
        elif url.endswith("/getOneDateEnergyBySn"):
            data = {"sysSn": "SERIAL", "theDate": day, "epv": 3.5}
        else:  # no power readings for the first day
            data = (
                []
                if day == "2026-01-01"
                else [{"sysSn": "SERIAL", "uploadTime": f"{day} 00:05:00", "ppv": 7}]
            )
        response = requests.Response()
        response.status_code = 200
        response._content = json.dumps({"code": 200, "data": data}).encode()
        return response

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 1, 2, 12, tzinfo=tz)

    monkeypatch.setattr(requests.Session, "get", get)
    monkeypatch.setattr(time, "sleep", lambda seconds: None)
    monkeypatch.setattr(collect, "datetime", Clock)
    monkeypatch.setattr(sys, "argv", ["collect.py", "--start", "2026-01-01"])
    for name, value in {
        "ALPHAESS_APP_ID": "id",
        "ALPHAESS_APP_SECRET": "secret",
        "ALPHAESS_TIMEZONE": "Australia/Brisbane",
        "DATA_DIR": str(tmp_path),
        "GITHUB_ACTIONS": "true",
    }.items():
        monkeypatch.setenv(name, value)

    collect.main()

    assert "::add-mask::SERIAL" in capsys.readouterr().out
    assert [p.name for p in tmp_path.glob("power/*/*.csv")] == ["2026-01-02.csv"]
    written = "".join(p.read_text() for p in tmp_path.rglob("*.csv"))
    assert "SERIAL" not in written
    assert "2026-01-02T00:05:00+10:00" in written
    assert "2026-01-01" in (tmp_path / "daily_energy/2026.csv").read_text()

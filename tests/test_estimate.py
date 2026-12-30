from estimate import estimate

HEADER = "upload_time,ppv,load,pbat,feed_in\n"


def write(data, day: str, rows: list[str]) -> None:
    folder = data / "power" / day[:4]
    folder.mkdir(parents=True, exist_ok=True)
    lines = "".join(f"{day}T{row}\n" for row in rows)
    (folder / f"{day}.csv").write_text(HEADER + lines)


def complete_day(data, day: str, watts: int) -> None:
    # 270 readings: each draws `watts` from solar, battery and grid and exports it.
    rows = [
        f"{h:02}:{m:02}:00+10:00,{watts},{watts * 3},{watts},{watts}"
        for h in range(24)
        for m in range(0, 60, 5)
    ]
    write(data, day, rows[-270:])


def test_averages_what_followed_the_latest_reading_on_complete_days(tmp_path):
    complete_day(tmp_path, "2026-01-01", 1000)
    complete_day(tmp_path, "2026-01-02", 3000)
    write(tmp_path, "2026-01-03", ["23:00:00+10:00,9,9,9,9"])  # too few to count
    write(tmp_path, "2026-01-04", ["21:55:00+10:00,0,0,0,0"])

    result = estimate(tmp_path)

    # Two hours left (24 readings) at an average of 2000 W each.
    assert result["date"] == "2026-01-04"
    assert result["remaining"] == {
        "solar": 4.0,
        "battery": 4.0,
        "grid": 4.0,
        "sent": 4.0,
        "charge": 0.0,
    }


def test_charge_is_the_spare_solar_going_into_the_battery(tmp_path):
    # 3000 W from the panels, 1000 W used, the battery taking 1500 W.
    rows = ["23:55:00+10:00,3000,1000,-1500,500"] * 270
    write(tmp_path, "2026-01-01", rows)
    write(tmp_path, "2026-01-02", ["23:50:00+10:00,0,0,0,0"])

    assert estimate(tmp_path)["remaining"]["charge"] == 33.75


def test_no_history_means_no_estimate(tmp_path):
    write(tmp_path, "2026-01-01", ["10:00:00+10:00,1,1,1,1"])
    assert estimate(tmp_path) == {}

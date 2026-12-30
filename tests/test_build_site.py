from build_site import build


def test_joins_years_and_notes_the_newest_reading(tmp_path):
    data = tmp_path / "data"
    for year in ("2026", "2027"):
        (data / "daily_energy").mkdir(parents=True, exist_ok=True)
        (data / "daily_energy" / f"{year}.csv").write_text(f"the_date\n{year}-01-01\n")
        (data / "power" / year).mkdir(parents=True)
        (data / "power" / year / f"{year}-01-01.csv").write_text(
            f"upload_time,ppv,load,pbat,feed_in,grid_charge\n"
            f"{year}-01-01T00:05:00+10:00,0,0,0,0,0\n"
        )

    build(data, tmp_path / "site")

    site = tmp_path / "site"
    assert (site / "daily_energy.csv").read_text().split() == [
        "the_date",
        "2026-01-01",
        "2027-01-01",
    ]
    assert (site / "updated.txt").read_text().strip() == "2027-01-01T00:05:00+10:00"
    assert (site / "index.html").exists()
    assert (site / "cost.json").exists()
    assert not (site / "power").exists()

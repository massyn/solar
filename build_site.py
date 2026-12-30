"""Assemble the website from web/ and the collected data.

python build_site.py      # into .cache/site, or SITE_DIR
"""

from __future__ import annotations

import json
import logging
import os
import shutil
from pathlib import Path

from dotenv import load_dotenv

from cost import costs, load_tariff
from estimate import estimate

logger = logging.getLogger("build_site")

WEB_DIR = Path(__file__).parent / "web"
TARIFF_FILE = Path(__file__).parent / "tariff.yaml"


def build(data_dir: Path, site_dir: Path, tariff_file: Path = TARIFF_FILE) -> None:
    """Copy the pages, join the yearly totals into one file, note the time of the
    newest reading and what its day is still expected to add, and price each day.
    The 5-minute readings themselves are not published."""
    shutil.copytree(WEB_DIR, site_dir, dirs_exist_ok=True)

    years = sorted(data_dir.glob("daily_energy/*.csv"))
    if not years:
        raise FileNotFoundError(f"No daily totals under {data_dir / 'daily_energy'}")
    lines = years[0].read_text(encoding="utf-8").splitlines()
    for path in years[1:]:
        lines += path.read_text(encoding="utf-8").splitlines()[1:]
    (site_dir / "daily_energy.csv").write_text(
        "\n".join(lines) + "\n", encoding="utf-8", newline="\n"
    )

    readings = sorted(data_dir.glob("power/*/*.csv"), key=lambda path: path.name)
    newest = ""
    if readings:
        newest = readings[-1].read_text(encoding="utf-8").splitlines()[-1].split(",")[0]
    (site_dir / "updated.txt").write_text(newest + "\n", encoding="utf-8")
    (site_dir / "estimate.json").write_text(
        json.dumps(estimate(data_dir)), encoding="utf-8"
    )
    (site_dir / "cost.json").write_text(
        json.dumps(costs(data_dir, load_tariff(tariff_file))), encoding="utf-8"
    )


def main() -> None:
    load_dotenv()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    site_dir = Path(os.getenv("SITE_DIR", ".cache/site"))
    build(
        Path(os.getenv("DATA_DIR", "data")),
        site_dir,
        Path(os.getenv("TARIFF_FILE", TARIFF_FILE)),
    )
    logger.info("Site written to %s", site_dir)


if __name__ == "__main__":
    main()

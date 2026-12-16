"""Сверка текста и ссылок PDF с карточкой события и четырьмя сценами."""

import csv
import json
import re
from datetime import date
from pathlib import Path

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data/case24"


def day(iso):
    return date.fromisoformat(iso).strftime("%d.%m.%Y")


def number(value, digits):
    return f"{float(value):.{digits}f}".replace(".", ",")


def check():
    event = json.loads((DATA / "event.json").read_text(encoding="utf-8"))
    with (DATA / "ndvi/scenes.csv").open(encoding="utf-8-sig", newline="") as stream:
        scenes = list(csv.DictReader(stream))

    pdf = PdfReader(ROOT / "output/pdf/okoneshnikovo-2026.pdf")
    text = " ".join(" ".join(page.extract_text().split()) for page in pdf.pages)
    links = {
        ref.get_object().get("/A", {}).get("/URI")
        for page in pdf.pages for ref in page.get("/Annots", [])
    }
    for field in ("district", "region", "hazard", "assessment"):
        assert event[field].casefold() in text.casefold(), f"PDF: проверьте {field}"
    for field in ("hazard_start_district", "emergency_order_date", "cancellation_order_date"):
        assert day(event[field]) in text, f"PDF: неверная дата {field}"
    for source in event["evidence"]:
        assert source["url"] in links, f"В PDF нет ссылки на {source['url']}"

    # Сверяем значения в подписи к соответствующей дате, а не в тексте всего отчёта.
    captions = re.findall(
        r"(\d{2}\.\d{2}\.\d{4}) (S2[A-Z]) NDVI ([\d,]+).*?"
        r"Облачность участка ([\d,]+) ?% Весь тайл ([\d,]+) ?%", text
    )
    assert len(scenes) == len(captions) == 4, "Нужны четыре сцены и четыре подписи в PDF"
    dates = {scene["date"] for scene in scenes}
    assert len(dates) == 4 and dates == set(event["representative_dates"]), "Расходятся даты съёмки"
    for scene in scenes:
        expected = (
            day(scene["date"]), scene["platform"], number(scene["ndvi_median"], 3),
            number(scene["cloud_aoi_pct"], 2).rstrip("0").rstrip(","),
            number(scene["cloud_tile_pct"], 2),
        )
        assert expected in captions, f"PDF: проверьте подпись {expected}"
        assert scene["copernicus"] in links, f"PDF: проверьте ссылку на {scene['product']}"
    print(f"PDF проверен: {event['district']}, {len(scenes)} сцены, {event['assessment']}")


if __name__ == "__main__":
    check()

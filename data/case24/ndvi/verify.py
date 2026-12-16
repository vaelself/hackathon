"""Локальная проверка NDVI по извлечённым пикселям Sentinel-2. Нужен NumPy."""
import csv
from pathlib import Path

import numpy as np

base = Path(__file__).resolve().parent


def table(name):
    with (base / name).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def check():
    records = table("season.csv")
    selected = [row for row in table("selection.csv") if row["selected"] == "True"]
    assert [s["product"] for s in selected] == [r["product"] for r in records]
    key_dates = {s["date"] for s in table("scenes.csv")}
    assert len(key_dates) == 4
    with np.load(base / "sentinel2.npz", allow_pickle=False) as source:
        assert [r["date"] for r in records] == source["date"].tolist()
        red = source["B04"].astype(float)
        nir = source["B08"].astype(float)
        scl = source["SCL"]
    assert red.shape == nir.shape == (len(records), 72, 108)
    assert all(row["offset_applied"] == "True" for row in records)
    valid = np.isin(scl, [4, 5]).repeat(2, axis=1).repeat(2, axis=2)
    valid &= (red > 0) & (nir > 0)
    ndvi = np.divide(nir - red, nir + red, out=np.zeros_like(red), where=valid)
    for n, row in enumerate(records):
        good = valid[n]
        assert good.mean() >= 0.95 and good.sum() == int(row["valid_pixels"])
        clouds = np.isin(scl[n], [8, 9, 10]).mean() * 100
        assert abs(clouds - float(row["cloud_aoi_pct"])) < 0.000051
        for p, col in [(10, "ndvi_p10"), (50, "ndvi_median"), (90, "ndvi_p90")]:
            value = np.percentile(ndvi[n][good], p)
            assert abs(value - float(row[col])) < 0.000000051, (row["date"], col)
        if row["date"] in key_dates:
            assert good.all() and clouds == 0
            print(row["date"], "NDVI", row["ndvi_median"], "n =", int(good.sum()))
    print("Проверены все даты:", len(records))


if __name__ == "__main__":
    check()

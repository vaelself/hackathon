"""Локальная проверка NDVI по извлечённым пикселям Sentinel-2. Нужен NumPy."""
import csv
import json
from pathlib import Path

import numpy as np

base = Path(__file__).resolve().parent


def table(name):
    with (base / name).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def check_export(key_scenes, red, nir, scl, dates):
    export = base.parent.parent / "sentinel"
    # Отдельный архив карточки не содержит проекта и выгрузки для демо.
    if not export.exists() and not (export.parent.parent / "package.json").exists():
        return
    info = json.loads((export / "scenes.json").read_text(encoding="utf-8"))
    area = json.loads((base / "area.geojson").read_text(encoding="utf-8"))["properties"]
    assert info["crs"] == f"EPSG:{area['epsg']}" and info["bbox"] == area["bbox_utm"]
    assert info["centerLatLon"] == [round(v, 6) for v in reversed(area["center_lon_lat"])]
    assert [s["date"] for s in info["scenes"]] == sorted(key_scenes)
    assert {p.stem for p in export.glob("*.csv")} == set(key_scenes)
    row, col = np.indices(red.shape[1:])
    for scene in info["scenes"]:
        day = scene["date"]
        ref = key_scenes[day]
        assert scene["product"] == ref["product"] + ".SAFE" and scene["acquired"][:10] == day, day
        assert scene["stac"] == ref["earth_search"] and scene["id"] == ref["earth_search"].split("/")[-1], day
        assert scene["bands"] == {b: ref[b] for b in ("B04", "B08", "SCL")}, day
        assert scene["boaOffsetApplied"] is True and scene["ndviMedian"] == float(ref["ndvi_median"]), day
        assert scene["sceneCloudPercent"] == float(ref["cloud_tile_pct"]), day
        assert scene["windowCloudPercent"] == float(ref["cloud_aoi_pct"]), day
        i = dates.index(day)
        expected = np.stack((row, col, red[i], nir[i], scl[i]), axis=-1).reshape(-1, 5)
        with (export / f"{day}.csv").open(encoding="utf-8-sig") as stream:
            assert next(stream).strip() == "row,col,B04,B08,SCL", day
            np.testing.assert_array_equal(np.loadtxt(stream, delimiter=","), expected, err_msg=day)
    print("Проверены пиксели четырёх сцен:", 4 * row.size)


def check():
    records = table("season.csv")
    selected = [row for row in table("selection.csv") if row["selected"] == "True"]
    assert [s["product"] for s in selected] == [r["product"] for r in records]
    scenes = table("scenes.csv")
    key_scenes = {s["date"]: s for s in scenes}
    dates = [r["date"] for r in records]
    assert len(scenes) == len(key_scenes) == 4 and key_scenes.keys() <= set(dates)
    with np.load(base / "sentinel2.npz", allow_pickle=False) as source:
        assert dates == source["date"].tolist()
        red = source["B04"].astype(float)
        nir = source["B08"].astype(float)
        scl = source["SCL"]
    assert red.shape == nir.shape == (len(records), 72, 108)
    assert all(row["offset_applied"] == "True" for row in records)
    scl = scl.repeat(2, axis=1).repeat(2, axis=2)
    valid = np.isin(scl, [4, 5])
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
        if row["date"] in key_scenes:
            assert row.items() <= key_scenes[row["date"]].items(), row["date"]
            assert good.all() and clouds == 0
            print(row["date"], "NDVI", row["ndvi_median"], "n =", int(good.sum()))
    print("Проверены все даты:", len(records))
    check_export(key_scenes, red, nir, scl, dates)


if __name__ == "__main__":
    check()

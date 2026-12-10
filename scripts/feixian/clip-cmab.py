# 从 CMAB 山东省 shapefile 里裁出费县建筑。
# python scripts/feixian/clip-cmab.py cache/cmab-shandong.zip cache/feixian-cmab.ndjson
import io
import json
import math
import struct
import sys
import zipfile
from pathlib import Path

import shapefile

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = (117.98, 35.27)
SCALE = (90800.0, 111320.0)
RADIUS = 6378137.0


def mercator_to_lonlat(x, y):
    lon = math.degrees(x / RADIUS)
    lat = math.degrees(math.atan(math.sinh(y / RADIUS)))
    return lon, lat


def to_mercator(lon, lat):
    x = math.radians(lon) * RADIUS
    y = math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * RADIUS
    return x, y


def project(lon, lat):
    return (round((lon - ORIGIN[0]) * SCALE[0], 1), round((ORIGIN[1] - lat) * SCALE[1], 1))


def point_in_ring(x, z, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            inside = not inside
        j = i
    return inside


def representative(ring):
    x = sum(p[0] for p in ring) / len(ring)
    z = sum(p[1] for p in ring) / len(ring)
    if point_in_ring(x, z, ring):
        return (x, z)
    return ring[0]


def area(ring):
    total = 0.0
    for i, p in enumerate(ring):
        q = ring[(i + 1) % len(ring)]
        total += p[0] * q[1] - q[0] * p[1]
    return abs(total) * 0.5


def clean(points, projected):
    ring = []
    for x, y in points:
        lon, lat = mercator_to_lonlat(x, y) if projected else (x, y)
        q = project(lon, lat)
        if not ring or abs(ring[-1][0] - q[0]) > 0.05 or abs(ring[-1][1] - q[1]) > 0.05:
            ring.append(q)
    if len(ring) >= 2 and abs(ring[0][0] - ring[-1][0]) < 0.05 and abs(ring[0][1] - ring[-1][1]) < 0.05:
        ring.pop()
    return ring if len(ring) >= 3 else None


def header_bbox(blob):
    return struct.unpack_from("<4d", blob, 36)


def main():
    archive = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "cache" / "cmab-shandong.zip")
    output = Path(sys.argv[2] if len(sys.argv) > 2 else ROOT / "cache" / "feixian-cmab.ndjson")
    expected = 1504153044
    size = archive.stat().st_size
    if size != expected:
        raise SystemExit(f"CMAB 压缩包还没下完，当前 {size} / {expected}")
    index = json.loads((ROOT / "data" / "feixian" / "index.json").read_text(encoding="utf-8"))
    county = index["county"]["ring"]
    west, south, east, north = index["county"]["bbox"]
    wx0, wy0 = to_mercator(west, south)
    wx1, wy1 = to_mercator(east, north)
    mercator_box = (min(wx0, wx1), min(wy0, wy1), max(wx0, wx1), max(wy0, wy1))
    kept = 0
    seen = 0
    with archive.open("rb") as raw, zipfile.ZipFile(raw) as bundle, output.open("w", encoding="utf-8") as out:
        names = bundle.namelist()
        stems = {}
        for name in names:
            lower = name.lower()
            if lower.endswith((".shp", ".shx", ".dbf", ".prj", ".cpg")):
                stems.setdefault(name[: name.rfind(".")], []).append(name)
        for stem, group in stems.items():
            shp_name = next((name for name in group if name.lower().endswith(".shp")), None)
            shx_name = next((name for name in group if name.lower().endswith(".shx")), None)
            dbf_name = next((name for name in group if name.lower().endswith(".dbf")), None)
            if not shp_name or not dbf_name:
                continue
            xmin, ymin, xmax, ymax = header_bbox(bundle.read(shp_name)[:100])
            projected = max(abs(xmin), abs(xmax), abs(ymin), abs(ymax)) > 1000
            box = mercator_box if projected else (west, south, east, north)
            if xmax < box[0] or xmin > box[2] or ymax < box[1] or ymin > box[3]:
                continue
            reader = shapefile.Reader(
                shp=io.BytesIO(bundle.read(shp_name)),
                shx=io.BytesIO(bundle.read(shx_name)) if shx_name else None,
                dbf=io.BytesIO(bundle.read(dbf_name)),
                encoding="utf-8",
            )
            fields = [field[0] for field in reader.fields[1:]]
            print(json.dumps({"file": shp_name, "records": reader.numRecords, "fields": fields[:12]}, ensure_ascii=False))
            lookup = {name.lower(): name for name in fields}
            height_key = lookup.get("pred_h_r") or lookup.get("height")
            kind_key = lookup.get("predict") or lookup.get("function")
            id_key = lookup.get("shape_id") or lookup.get("merged_id")
            for record in reader.iterShapeRecords():
                seen += 1
                shape = record.shape
                if shape.shapeType not in (shapefile.POLYGON, shapefile.POLYGONZ, shapefile.POLYGONM):
                    continue
                parts = list(shape.parts) + [len(shape.points)]
                outer = shape.points[parts[0]:parts[1]]
                ring = clean(outer, projected)
                if not ring:
                    continue
                at = representative(ring)
                footprint = area(ring)
                if footprint < 12 or footprint > 200000 or not point_in_ring(at[0], at[1], county):
                    continue
                values = {fields[i]: record.record[i] for i in range(len(fields))}
                height = values.get(height_key) if height_key else None
                try:
                    height = float(height)
                except (TypeError, ValueError):
                    height = None
                if height is not None and not (2.5 <= height <= 400):
                    height = None
                kind = values.get(kind_key) if kind_key else "yes"
                kind = str(kind).strip() if kind not in (None, "") else "yes"
                if len(kind) > 24:
                    kind = "yes"
                source_id = values.get(id_key) if id_key else kept
                city = Path(shp_name).stem
                out.write(json.dumps({
                    "id": f"cmab-{city}-{source_id}",
                    "src": "cmab",
                    "kind": kind,
                    "h": height,
                    "ring": ring,
                }, ensure_ascii=False) + "\n")
                kept += 1
            reader.close()
    print(json.dumps({"seen": seen, "kept": kept, "output": str(output)}, ensure_ascii=False))


if __name__ == "__main__":
    main()

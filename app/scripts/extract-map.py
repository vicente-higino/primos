"""Extract metro Rio OSM features, grouped by z12 to bound tile-builder memory."""
import json
import math
import sys
from functools import lru_cache
from pathlib import Path

import osmium
import shapely as geo

source, output = Path(sys.argv[1]), Path(sys.argv[2])
blocks = output / "blocks"
blocks.mkdir(parents=True, exist_ok=False)
bounds = (-44.10, -23.20, -42.45, -22.15)
region = geo.box(*bounds)
factory = osmium.geom.WKBFactory()


def reader():
    return osmium.FileProcessor(str(source)).with_locations("sparse_mem_array")


# Match by polygon containment, never by the closest municipality centre.
zones = []
names = []
levels = []
for area in (reader().with_areas(osmium.filter.TagFilter(("boundary", "administrative")))
             .with_filter(osmium.filter.EntityFilter(osmium.osm.AREA))
             .with_filter(osmium.filter.KeyFilter("admin_level"))):
    level = area.tags.get("admin_level")
    if level not in ("8", "9", "10") or not area.tags.get("name"):
        continue
    try:
        shape = geo.from_wkb(factory.create_multipolygon(area))
    except RuntimeError:
        print("Skipped incomplete boundary", area.id)
        continue
    if region.intersects(shape):
        zones.append(shape)
        names.append(area.tags["name"])
        levels.append(int(level))
tree = geo.STRtree(zones)
print("Administrative areas:", len(zones), flush=True)


def grid(x, y):
    return (2048 * (1 + x / 180),
            2048 * (1 - math.asinh(math.tan(math.radians(y))) / math.pi))


@lru_cache(maxsize=96)
def block(name):
    return (blocks / (name + ".jsonl")).open("a", encoding="utf-8")


def line(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"


def add(kind, name, coords, geometry):
    record = line([kind, name, coords, geometry])
    if kind in ("city", "suburb", "major", "water", "park", "river", "coast"):
        block("overview").write(record)
    x, y = zip(*coords)
    left, top = grid(min(x), max(y))
    right, bottom = grid(max(x), min(y))
    for col in range(int(left - .02), int(right + .02) + 1):
        for row in range(int(top - .02), int(bottom + .02) + 1):
            block(f"{col}-{row}").write(record)


addresses = (output / "addresses.jsonl").open("w", encoding="utf-8")
count = 0
numbered = {}
entrances = {}
keys = ["highway", "building", "natural", "waterway", "landuse", "leisure",
        "place", "addr:housenumber", "amenity", "tourism", "shop", "entrance", "addr:interpolation"]
for obj in reader().with_filter(osmium.filter.KeyFilter(*keys)):
    if obj.is_relation():
        continue
    t = obj.tags
    node = obj.is_node()
    if node:
        coords = [(obj.location.lon, obj.location.lat)]
    else:
        if len(obj.nodes) < 2 or not all(n.location.valid() for n in obj.nodes):
            continue
        coords = [(n.lon, n.lat) for n in obj.nodes]
    x, y = coords[len(coords) // 2]
    if not (bounds[0] <= x <= bounds[2] and bounds[1] <= y <= bounds[3]):
        continue
    closed = len(coords) > 3 and coords[0] == coords[-1]
    center = geo.Polygon(coords).representative_point() if closed else geo.Point(x, y)
    name = t.get("name", "")
    road = t.get("highway") if not node else None
    number = t.get("addr:housenumber", "")
    if node and t.get("entrance") in ("yes", "main", "home"):
        entrances[obj.id] = coords[0]
    if number:
        add("number", number, [(center.x, center.y)], "Point")
    interpolation = t.get("addr:interpolation")
    if not node and interpolation in ("even", "odd", "all"):
        anchors = [(i, numbered[n.ref]) for i, n in enumerate(obj.nodes) if n.ref in numbered]
        for (i, a), (j, b) in zip(anchors, anchors[1:]):
            if a[:3] == b[:3] and a[3].isdigit() and b[3].isdigit():
                addresses.write(line([*a[:3], "", coords[i:j+1], [int(a[3]), int(b[3]), interpolation]]))
    street = t.get("addr:street") if number else name if road else ""
    if street:
        covering = sorted(tree.query(center, predicate="within"), key=lambda i: levels[i])
        city = t.get("addr:city") or next((names[i] for i in covering if levels[i] == 8), "")
        district = t.get("addr:suburb") or next((names[i] for i in reversed(covering) if levels[i] > 8), "")
        points = [(center.x, center.y)] if number else coords
        if node and number:
            numbered[obj.id] = (street, district, city, number)
        entry = node and obj.id in entrances
        if number and closed and t.get("building"):
            doors = {entrances[n.ref] for n in obj.nodes if n.ref in entrances and n.ref not in numbered}
            if len(doors) == 1:
                points = list(doors)
                entry = True
        addresses.write(line([street, district, city, number, points, "entrance" if entry else None]))
        count += 1
    if road:
        major = road in ("motorway", "trunk", "primary", "secondary", "tertiary")
        add("major" if major else "road", name, coords, "LineString")
    elif t.get("natural") == "coastline":
        add("coast", "", coords, "LineString")
    elif closed and t.get("building"):
        add("building", "", coords, "Polygon")
    elif closed and (t.get("natural") == "water" or t.get("waterway") == "riverbank"):
        add("water", name, coords, "Polygon")
    elif not node and t.get("waterway"):
        add("river", name, coords, "LineString")
    elif closed and (t.get("leisure") in ("park", "garden", "nature_reserve") or
                     t.get("landuse") in ("forest", "grass") or t.get("natural") == "wood"):
        add("park", name, coords, "Polygon")
    if name:
        place = t.get("place")
        if place in ("city", "town", "suburb", "neighbourhood"):
            add("city" if place in ("city", "town") else "suburb", name, [(center.x, center.y)], "Point")
        elif t.get("amenity") or t.get("tourism") or t.get("shop") == "mall":
            add("landmark", name, [(center.x, center.y)], "Point")

addresses.close()
block.cache_clear()
(output / "bounds.json").write_text(line(bounds))
print("Named segments and addresses:", count)

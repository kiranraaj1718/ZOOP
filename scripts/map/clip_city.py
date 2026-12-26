"""Cuts the roads of one city out of a regional OpenStreetMap file.

Usage: python clip_city.py <source.osm.pbf> <output.osm.pbf> <places.json> <west,south,east,north>

Every road with at least one point inside the area is kept whole, together with its
turn restrictions. Names of localities and positions of schools are saved separately:
the demo data generator uses them to place realistic stops, and to keep the fictional
school away from real ones.
"""

import json
import os
import sys

import osmium
from osmium.osm import NODE, RELATION, WAY


def main(source: str, output: str, places_file: str, bounds: str) -> None:
    west, south, east, north = (float(value) for value in bounds.split(","))

    def inside(location: osmium.osm.Location) -> bool:
        return location.valid() and west <= location.lon <= east and south <= location.lat <= north

    if os.path.exists(output):
        os.remove(output)

    places: list[dict] = []
    schools: list[list[float]] = []
    kept_ways: set[int] = set()

    with osmium.BackReferenceWriter(output, ref_src=source, remove_tags=False) as writer:
        objects = (
            osmium.FileProcessor(source, NODE | WAY | RELATION)
            .with_locations()
            .with_filter(osmium.filter.KeyFilter("highway", "route", "place", "amenity", "type"))
        )
        for obj in objects:
            if obj.is_node():
                if not inside(obj.location):
                    continue
                point = [round(obj.location.lon, 6), round(obj.location.lat, 6)]
                if "place" in obj.tags:
                    name = obj.tags.get("name:en") or obj.tags.get("name")
                    if name:
                        places.append({"name": name, "kind": obj.tags["place"], "location": point})
                elif obj.tags.get("amenity") == "school":
                    schools.append(point)
            elif obj.is_way():
                first = next((node.location for node in obj.nodes if inside(node.location)), None)
                if first is None:
                    continue
                if obj.tags.get("amenity") == "school":
                    schools.append([round(first.lon, 6), round(first.lat, 6)])
                if "highway" in obj.tags or obj.tags.get("route") == "ferry":
                    writer.add(obj)
                    kept_ways.add(obj.id)
            elif obj.tags.get("type") == "restriction":
                ways = [member.ref for member in obj.members if member.type == "w"]
                if ways and all(way in kept_ways for way in ways):
                    writer.add(obj)

    with open(places_file, "w", encoding="utf-8") as file:
        json.dump({"places": places, "schools": schools}, file, ensure_ascii=False)
    print(f"{len(kept_ways)} roads, {len(places)} named places, {len(schools)} schools")


if __name__ == "__main__":
    main(*sys.argv[1:])

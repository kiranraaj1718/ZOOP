# Coimbatore road map

`coimbatore.osm.pbf` is the road map that `npm run setup` cut out for Coimbatore on 16 December 2026
(`scripts/setup-map.mjs`), copied unchanged so that the deployed routing service and the development computer use
the same roads.

|          |                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| Source   | Geofabrik extract "India southern zone", 15 December 2026 (`config/cities.json`, md5 `08d23d8f8001c4c1a0de063d733c0124`) |
| Area     | service area `[76.845, 10.905, 77.075, 11.13]` plus 0.03° on each side                                                   |
| Contents | 50,651 roads, 133 named places, 217 schools (`.data/maps/coimbatore/build.json`)                                         |
| SHA-256  | `dd4b224990b1de51794bc976bcf869f49527c69499171ee8965899fce5fd1123` (checked when the image is built)                     |
| Size     | 2.0 MB                                                                                                                   |

Geofabrik no longer offers the 15 December extract (checked on 25 December 2026: 404); it keeps the first extract of
each month for a while and the 1 January extract of each year. Keeping this file means the image does not depend on
it. To update the map, run `npm run setup` with a newer extract in `config/cities.json`, copy
`.data/maps/coimbatore/map.osm.pbf` here and change `MAP_SHA256` in `Dockerfile`.

Map data © OpenStreetMap contributors, available under the Open Database Licence (https://www.openstreetmap.org/copyright).

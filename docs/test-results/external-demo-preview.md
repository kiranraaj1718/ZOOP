# External Demonstration Data Preview (Coimbatore)

Generated: 2026-12-21T16:22:47.260Z
Mode: **Preview only** (existing demonstration records in `bell_sim` and `bell` were not modified).

## 1. External API Sources & MongoDB Cache (`bell_sim.externalDataCache`)

| Cache Key | Source | Records Cached | Cache Status | Fetched At |
| --- | --- | ---: | --- | --- |
| `coimbatore:fakerapi:persons` | FakerAPI v2 (persons) | 1000 | Fetched & cached | 2026-12-21T16:22:15.442Z |
| `global:dummyjson:users` | DummyJSON (users) | 208 | Fetched & cached | 2026-12-21T16:22:15.455Z |
| `global:nhtsa-vpic:bus-models` | NHTSA vPIC Vehicle API | 139 | Fetched & cached | 2026-12-21T16:22:15.456Z |
| `coimbatore:osm:schools-and-stops` | OpenStreetMap (PBF + Nominatim fallback, <=1 req/s cached) | 158 | Fetched & cached | 2026-12-21T16:22:15.456Z |

## 2. Before vs Preview Record Counts

| Entity | Current Local Dummy | Preview (External + Adapted) | Primary Source |
| --- | ---: | ---: | --- |
| Schools | 1 (`Neem Grove Demo School`) | 1 (`Kadri Mills Higher Secondary School (Synthetic Demo)`) | Nominatim (OpenStreetMap) + local timings |
| Bus Stops (Total) | 160 | 160 | Split below: mapped OSM stops vs generated pickup points |
| ↳ Mapped OSM Bus Stops | 0 | 79 | Actual OpenStreetMap `highway=bus_stop` / `bus_station` nodes |
| ↳ Generated Pickup Points | 160 | 81 | OSRM-snapped points near real OSM Coimbatore localities |
| Students | 1000 | 1000 | FakerAPI v2 (`en_IN`) / DummyJSON + local codes |
| Parents | 1328 | 1318 | FakerAPI v2 / DummyJSON + `example.com` synthetic emails |
| Drivers | 24 | 24 | DummyJSON / FakerAPI (adults >= 23) + local licences |
| Buses | 20 | 20 | NHTSA vPIC full-size bus makes & models + synthetic plates |
| Routes (OSRM) | 32 | 32 | Local OSRM road network (must remain local) |

## 3. Fleet Suitability Summary (20 Buses)

| Code | Manufacturer | Model | Year | Type | Fuel | Capacity |
| --- | --- | --- | ---: | --- | --- | ---: |
| `BUS-01` | MERCEDES-BENZ | Tourrider Business | 2016 | bus | diesel | 60 |
| `BUS-02` | VOLVO | B12R | 2017 | bus | diesel | 50 |
| `BUS-03` | BLUE BIRD | All American / All Canada | 2018 | bus | diesel | 60 |
| `BUS-04` | NEW FLYER | Xcelsior | 2019 | bus | diesel | 50 |
| `BUS-05` | IC BUS | RE300 | 2020 | bus | diesel | 60 |
| `BUS-06` | THOMAS BUILT | SAF-T-LINER ER | 2021 | bus | cng | 50 |
| `BUS-07` | GILLIG | School Bus | 2022 | bus | diesel | 60 |
| `BUS-08` | BYD | Type-A Electric School Bus | 2023 | bus | electric | 50 |
| `BUS-09` | MERCEDES-BENZ | Tourrider Premium | 2024 | bus | diesel | 60 |
| `BUS-10` | VOLVO | B7R | 2016 | bus | diesel | 50 |
| `BUS-11` | BLUE BIRD | Commercial Type C | 2017 | bus | diesel | 60 |
| `BUS-12` | NEW FLYER | MiDi | 2018 | bus | cng | 50 |
| `BUS-13` | IC BUS | PC105 | 2019 | bus | diesel | 60 |
| `BUS-14` | THOMAS BUILT | SAF-T-LINER MVP | 2020 | bus | diesel | 50 |
| `BUS-15` | GILLIG | Utility Bus | 2021 | bus | diesel | 60 |
| `BUS-16` | BYD | Type-C Electric School Bus | 2022 | bus | electric | 50 |
| `BUS-17` | VOLVO | B8R | 2023 | bus | diesel | 60 |
| `BUS-18` | BLUE BIRD | Commercial Type D | 2024 | bus | cng | 50 |
| `BUS-19` | NEW FLYER | Transit Bus | 2016 | bus | diesel | 60 |
| `BUS-20` | IC BUS | PC205 | 2017 | bus | diesel | 50 |

## 4. Schema & Relationship Validation

- Mongoose schema validation & foreign-key checks: **PASSED (0 errors)**

## 5. Sample Adapted Records (Synthetic Labelled)

### School
```json
{
  "code": "COI-DEMO",
  "name": "Kadri Mills Higher Secondary School (Synthetic Demo)",
  "address": "Kadri Mills Higher Secondary School, Coimbatore-Trichy Road, Papampatti Pirivu, Sulur, Coimbatore, Tamil Nadu, 641016, India",
  "city": "coimbatore",
  "phone": "+91 00000 00000",
  "email": "office@coimbatore.example.com",
  "location": {
    "type": "Point",
    "coordinates": [
      77.066547,
      11.006357
    ]
  },
  "timeZone": "Asia/Kolkata",
  "openingTime": "08:30",
  "closingTime": "15:30",
  "morningArrival": "08:15",
  "eveningDeparture": "15:45",
  "operatingDays": [
    1,
    2,
    3,
    4,
    5
  ],
  "holidays": [
    {
      "date": "2027-01-15",
      "name": "Pongal"
    },
    {
      "date": "2027-01-26",
      "name": "Republic Day"
    },
    {
      "date": "2027-08-15",
      "name": "Independence Day"
    }
  ],
  "classes": [
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "10",
    "11",
    "12"
  ],
  "sections": [
    "A",
    "B",
    "C",
    "D"
  ],
  "status": "active",
  "synthetic": true,
  "source": "Nominatim (OpenStreetMap)"
}
```

### Mapped OpenStreetMap Bus Stop
```json
{
  "code": "STOP-001",
  "name": "Gounder Mills Bus Stop",
  "address": "",
  "location": [
    76.944646,
    11.059763
  ],
  "stopOrigin": "mapped_osm_bus_stop",
  "notes": "Mapped OpenStreetMap bus stop (OpenStreetMap PBF (highway=bus_stop), ODbL)",
  "simulated": true,
  "synthetic": true
}
```

### Generated School Pickup Point
```json
{
  "code": "STOP-080",
  "name": "Kaundampalayam - Vadavalli - Onappalayam Road, Kovilmedu",
  "address": "Kovilmedu, Coimbatore",
  "location": [
    76.93219,
    11.039574
  ],
  "stopOrigin": "generated_pickup_point",
  "notes": "Generated pickup point near Kovilmedu (OSM places + OSRM)",
  "simulated": true,
  "synthetic": true
}
```

### Bus (first)
```json
{
  "code": "BUS-01",
  "registrationNumber": "TN-00-DEMO-01",
  "manufacturer": "MERCEDES-BENZ",
  "model": "Tourrider Business",
  "year": 2016,
  "vehicleType": "bus",
  "fuelType": "diesel",
  "capacity": 60,
  "kmPerLitre": 6.1,
  "insuranceExpiry": "2027-12-28",
  "fitnessExpiry": "2028-03-05",
  "registrationExpiry": "2028-09-09",
  "notes": "Synthetic fleet record (NHTSA vPIC specs)",
  "simulated": true,
  "synthetic": true
}
```

### Driver (first)
```json
{
  "code": "DRIVER-01",
  "name": "Leela Radhakrishnan",
  "phone": "+91 00000 90001",
  "email": "driver1@coimbatore.example.com",
  "licenceNumber": "DEMO-LICENCE-01",
  "licenceExpiry": "2033-01-23",
  "notes": "Synthetic demo profile (FakerAPI)",
  "simulated": true,
  "synthetic": true
}
```

### Student (first)
```json
{
  "code": "STU-0001",
  "name": "Naresh Dayal",
  "class": "3",
  "section": "A",
  "morning": {
    "enabled": true,
    "stopCode": "STOP-051"
  },
  "evening": {
    "enabled": true,
    "stopCode": "STOP-051"
  },
  "parentCodes": [
    "PARENT-0001",
    "PARENT-0002"
  ],
  "notes": "Synthetic demo profile (FakerAPI)",
  "simulated": true,
  "synthetic": true
}
```

### Parent (first)
```json
{
  "code": "PARENT-0001",
  "name": "Pranab Naidu",
  "phone": "+91 00000 00001",
  "email": "parent1@coimbatore.example.com",
  "studentCodes": [
    "STU-0001"
  ],
  "source": "FakerAPI",
  "simulated": true,
  "synthetic": true
}
```

## 6. Applying This Preview (Requires Approval)

Run `node scripts/import-external-demo.mjs --apply --confirm coimbatore` to replace ONLY `Coimbatore` records in `bell_sim` (preserving `Role`, `Staff`, office accounts, `.env.demo` credentials, `externalDataCache`, and the `bell` live database).

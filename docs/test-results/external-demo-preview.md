# External Demonstration Data Preview (Coimbatore)

Generated: 2026-12-21T16:08:34.379Z
Mode: **Preview only** (existing demonstration records in `bell_sim` and `bell` were not modified).

## 1. External API Sources & MongoDB Cache (`bell_sim.externalDataCache`)

| Cache Key | Source | Records Cached | Cache Status | Fetched At |
| --- | --- | ---: | --- | --- |
| `coimbatore:fakerapi:persons` | FakerAPI v2 (persons) | 1000 | Hit (MongoDB) | 2026-12-21T16:06:54.829Z |
| `global:dummyjson:users` | DummyJSON (users) | 208 | Hit (MongoDB) | 2026-12-21T16:06:54.829Z |
| `global:nhtsa-vpic:bus-models` | NHTSA vPIC Vehicle API | 139 | Hit (MongoDB) | 2026-12-21T16:06:54.829Z |
| `coimbatore:osm:schools-and-stops` | OpenStreetMap (Nominatim fallback) | 197 | Hit (MongoDB) | 2026-12-21T16:06:54.829Z |

## 2. Before vs Preview Record Counts

| Entity | Current Local Dummy | Preview (External + Adapted) | Primary Source |
| --- | ---: | ---: | --- |
| Schools | 1 (`Neem Grove Demo School`) | 1 (`Kadri Mills Higher Secondary School (Synthetic Demo)`) | Nominatim (OpenStreetMap) + local timings |
| Bus Stops | 160 | 160 (103 direct OSM stops, 57 OSM locality + OSRM) | OpenStreetMap + OSRM |
| Students | 1000 | 1000 | FakerAPI v2 (`en_IN`) / DummyJSON + local codes |
| Parents | 1328 | 1325 | FakerAPI v2 / DummyJSON + `example.com` synthetic emails |
| Drivers | 24 | 24 | DummyJSON / FakerAPI (adults >= 23) + local licences |
| Buses | 20 | 20 | NHTSA vPIC bus makes & models + synthetic plates |
| Routes (OSRM) | 32 | 32 | Local OSRM road network (must remain local) |

## 3. Schema & Relationship Validation

- Mongoose schema validation & foreign-key checks: **PASSED (0 errors)**

## 4. Sample Adapted Records (Synthetic Labelled)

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

### Bus Stop (first)
```json
{
  "code": "STOP-001",
  "name": "Coimbatore Railway Station",
  "address": "Coimbatore Railway Station, State Bank Road, Ward 73, Central Zone, Coimbatore, Coimbatore North, Coimbatore, Tamil Nadu, 641001, India",
  "location": [
    76.967995,
    10.996262
  ],
  "notes": "Synthetic stop (Nominatim (OpenStreetMap))",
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
  "kmPerLitre": 5.5,
  "insuranceExpiry": "2027-05-14",
  "fitnessExpiry": "2028-10-26",
  "registrationExpiry": "2027-03-24",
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
  "licenceExpiry": "2028-09-24",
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
  "class": "9",
  "section": "C",
  "morning": {
    "enabled": true,
    "stopCode": "STOP-106"
  },
  "evening": {
    "enabled": true,
    "stopCode": "STOP-106"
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

## 5. Applying This Preview (When Approved)

Run `node scripts/import-external-demo.mjs --apply --confirm coimbatore` to write `data/demo/coimbatore/*.json` and update `bell_sim` (the live database is never touched).

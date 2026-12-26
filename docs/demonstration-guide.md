# Demonstration guide (Coimbatore & Chennai)

End-to-end demonstration script covering all six roles, Coimbatore/Chennai city switching, seat allocation, route optimisation, live tracking, attendance (incl. offline queue & QR transport card), live weather/traffic, and the 7 live simulator scenarios. All data is **synthetic** (`bell_sim`). Runtime: ~25–30 minutes.

## 1. Before starting

```sh
npm start              # starts all 7 services (MongoDB, Redis, OSRM CBE :5001, OSRM CHN :5002, AI, Backend, Frontend)
npm run status         # confirm all 7 services show "ready"
```

Open <http://127.0.0.1:5273> and tick **Use simulated data (for demonstrations)**.

Working credentials for all **6 roles** across both cities are stored locally in the **gitignored** file `docs/demo-credentials.md` (shared password in `.env.demo`). Do **not** share passwords on screen.

Recommended browser setup:
1. **Window 1 (Desktop, 1440×900):** Office (`superadmin1@example.com` or `admin1@example.com`)
2. **Window 2 (Private / Mobile DevTools 390×844):** Driver (`driver1@coimbatore.example.com`)
3. **Window 3 (Private / Mobile DevTools 390×844):** Parent (`family1@coimbatore.example.com` for multi-child showcase) or Student (see `docs/demo-credentials.md`)

## 2. Step-by-step demonstration script

| Step | Role | Page / Action | What to highlight |
| --- | --- | --- | --- |
| 1. System readiness | Super Admin | Settings → **System Status** (`#/status`) | All services **Running**; **Road routing** confirms **Coimbatore, Chennai**; Cache (Memurai local/demo), Database (`bell-rs`), AI service |
| 2. Coimbatore Dashboard | Transport Admin | **Dashboard** (`#/`) | Default city is **Coimbatore**; KPI counts, Open-Meteo weather in Coimbatore, live **TomTom traffic** (5 corridors + incident summary), Coimbatore map with 162 stops |
| 3. City switch → Chennai | Transport Admin | Header **City** `<select>` → **Chennai** | Counts, map, stops, fleet, **Weather in Chennai**, and **TomTom traffic** (Anna Salai, GST Road, Poonamallee High Road, OMR, 100 Feet Road) switch immediately with zero cross-city leakage |
| 4. Students, Fleet & Place Search | Transport Admin | People → Students / Fleet → Buses / Routes & Stops → Stops → Add location | Show Nominatim public place search (e.g. `"Gandhipuram bus stand"` in Coimbatore) — 1 req/s cached, PII refused |
| 5. Seat allocation | Transport Admin | Seat Management → **Seat Allocation** (`#/seats`) | Allocate a student; demonstrate refusal on a full bus (enforced atomically by transaction + DB validator) |
| 6. Route optimisation (Chennai & Coimbatore) | Transport Admin | Routes & Stops → **AI Optimisation** (`#/optimisation`) | Show **City: Chennai** (Chennai OSRM `:5002` + OR-Tools) and **Coimbatore** (`:5001`); compare distance/stops/estimated fuel against baseline; show history |
| 7. Proposal approval & AI Performance | Super Admin | Optimisation proposal / Settings → **AI Performance** (`#/ai-performance`) | Highlight approval fingerprint check; show `eta-lgbm 1.0.0` Coimbatore test metrics honestly (MAE `79.0 s` vs baseline `81.6 s`, uncertain CI) and note the Chennai warning banner |
| 8. Simulator & 7 live scenarios | Transport Admin | Trips & Schedules → **Simulator** (`#/simulator`) | Start a live run (choose city school, buses, speed up to `10×`); trigger each live scenario on demand: `normal_trip`, `heavy_traffic`, `early_arrival`, `route_deviation`, `missed_stop`, `breakdown`, `gps_interruption` |
| 9. Live tracking | Transport Admin | **Live Tracking** (`#/live`) | Live bus movement on map, speed, tracking status (`Live`, `Delayed update`, `GPS signal lost`, `Offline`), city-scoped Socket.IO fleet room |
| 10. Driver portal & offline queues | Driver (mobile) | **My trips** → open trip (`#/drive/:id`) | Clean mobile flow (`Ready` → `Start trip`), GPS permission check, **Attendance** (`Boarded` / `Absent` / `Got off`), **QR transport card scan** (`Students → Transport card` printable code or manual entry); briefly toggle DevTools Offline to show `OfflineNotice` above the mobile bottom bar and IndexedDB queueing |
| 11. Parent portal | Parent (mobile) | **Home** (`#/`), **Live** (`#/track`), **My Children** (`#/children`) | `family1@coimbatore.example.com` shows seated, waiting, paused, and inactive children; live tracking shows only own child's bus/stop (ends on drop-off); in-app notifications (`99+` cap); **Preferences** shows email/push honestly disabled (`coming soon`) and in-app locked on |
| 12. Student portal | Student (mobile) | **Home**, **Live**, **Schedule**, **Attendance** | Simplified 4-item nav (`My account` in top-right dropdown); own bus/stop only; ignores spoofed city headers |
| 13. Concerns & Privacy deletion | Parent → Admin | **Concerns** (`#/my-concerns` → `#/concerns`) & **Records & Privacy** → **Deletion Requests** (`#/privacy-requests`) | Raise/reply/resolve a parent concern; show privacy deletion proof record (`removed`, `kept`, `verification`) explaining that shared bus GPS survives while child PII and student-portal logins are purged |
| 14. Reports & Analytics | Transport Admin | **Reports & Analytics** (`#/analytics`) | 16 report tables with school/bus/driver/route filters, Chart.js charts, CSV export, and print view — strictly scoped to the selected city |
| 15. Offline PWA reload (optional) | Anyone | Production build (`vite preview --port 4180`) | Show service worker shell reload offline with `OfflineNotice` and zero cached `/api/` entries |

## 3. After the demonstration

```sh
npm stop
npm run test-records-report   # read-only check confirming no stray records in live DB
```

## 4. Talking points — measurable achievements & honest caveats

- **Dual-OSRM routing:** Coimbatore (`:5001`) and Chennai (`:5002`) auto-routed with zero external routing API calls or PII leaks.
- **Real-time delivery:** 20 buses / 200 parents benchmark delivered **12,000 / 12,000** parent updates (median `38 ms`, p99 `126 ms`, max `166 ms`, `0` over 5 s, `0` cross-bus leaks).
- **Optimisation savings (Coimbatore, Phase 8.1 revised method v2):** **13.6%** shorter on comparable valid plans (`871.0 km` → `752.5 km`), `0` capacity violations.
- **Honest caveats to mention clearly:** Synthetic demo data only; `eta-lgbm 1.0.0` trained on Coimbatore simulated data only (not validated on Chennai or real roads); TomTom live traffic is display-only; physical mobile GPS/camera QR/screen-lock untested; Memurai Developer Edition is local/demo only (10-day limit).

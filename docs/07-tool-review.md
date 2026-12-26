# 07 Tool review

How each downloaded program was checked before use. The addresses and checksums are in `config/tools.json` and `config/cities.json`, and setup deletes any file that does not match.

| Item | Version | Source | Check |
|---|---|---|---|
| uv (installs Python packages) | 0.13.16 | Astral, official release | SHA-256 from the release |
| Python | 3.13.18 | python-build-standalone, through uv | Checked by uv |
| k6 | 2.4.0 | Grafana Labs, official release | SHA-256 from the release |
| OSRM | 26.10.0 | Project OSRM, official release | SHA-256 from the release |
| OSRM road profiles | 26.10.0 | Project OSRM, official npm package | SHA-512 from npm |
| Redis | 8.2.3 (Redis 8.2.13 compatible) | Memurai Developer Edition, Janea Systems (signed MSI) | SHA-256 from the download, Authenticode signature, and the review below |
| Map of southern India | 15 December 2026 | Geofabrik | MD5, the only checksum they publish |
| JavaScript packages | `package-lock.json` | npm | SHA-512 in the lock file |
| Python packages | `ai-ml/uv.lock` | PyPI | SHA-256 in the lock file |

A matching checksum shows that a file is the one its publisher released. It does not show that the publisher can be trusted, which is why the Redis build was reviewed separately.

## Redis review

**Status, 21 December 2026: enabled for local development and demonstrations.** The old community Redis 8.12.2 build remains in `.tools/redis/8.12.2` but is not used and is not started. The project now uses **Memurai Developer Edition 8.2.3**, a Redis-compatible Windows server from Janea Systems, extracted into `.tools/redis/8.2.3/Memurai` without a system-wide installation.

| Detail | Value |
|---|---|
| Download | `https://www.memurai.com/api/request-download-link?version=windows-redis` (official short-lived link) |
| File | `Memurai-for-Redis-v8.2.3.msi`, 14,639,104 bytes |
| SHA-256 | `52fac211f47c74c16d2ef026ab7a91ae54bba02bde9aa92de959271fae85ee55`, checked after download |
| Authenticode | Valid on `memurai.exe`, `memurai-cli.exe`, `memurai-check-aof.exe` and `memurai-check-rdb.exe`; signer `CN="Janea Systems, Inc."`, issuer `GlobalSign GCC R45 EV CodeSigning CA 2020`, valid to 18-09-2027 |
| Installation | `msiexec /a` administrative extraction into the project folder only; `npm run setup` repeats this when `REDIS_ENABLED=true` |
| Version reported | `memurai_version:8.2.3`, `redis_version:8.2.13` |

### Behaviour on this computer

| Check | Result |
|---|---|
| Network | Listens on 127.0.0.1:6379 only |
| Login | Password required; `memurai-cli.exe` accepts `REDISCLI_AUTH` without showing the password in the process list |
| Persistence | `save ""`, `appendonly no`: cache only, nothing written to disk |
| Limits | `maxmemory 128mb`, `allkeys-lru` |
| Dangerous commands | `enable-debug-command no`, `enable-module-command no` |
| Functions the project needs | `PING`, `SET`/`GET` with expiry, and `shutdown nosave` work |

### Licence limit

The included Developer Edition log states: `Production use is NOT allowed under this license` and `This Memurai license enforces automatic shutdown after 10 days`. It is therefore suitable only for local development, tests and demonstrations with synthetic data. For production, use the official Redis on Linux or a licensed Memurai edition; the platform also works without Redis (`REDIS_ENABLED=false`). The old community build was not virus-scanned and is not enabled.

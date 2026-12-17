# 07 Tool review

How each downloaded program was checked before use. The addresses and checksums are in `config/tools.json` and `config/cities.json`, and setup deletes any file that does not match.

| Item | Version | Source | Check |
|---|---|---|---|
| uv (installs Python packages) | 0.13.16 | Astral, official release | SHA-256 from the release |
| Python | 3.13.18 | python-build-standalone, through uv | Checked by uv |
| k6 | 2.4.0 | Grafana Labs, official release | SHA-256 from the release |
| OSRM | 26.10.0 | Project OSRM, official release | SHA-256 from the release |
| OSRM road profiles | 26.10.0 | Project OSRM, official npm package | SHA-512 from npm |
| Redis | 8.12.2 | redis-windows, community build | SHA-256 from the release, and the review below |
| Map of southern India | 15 December 2026 | Geofabrik | MD5, the only checksum they publish |
| JavaScript packages | `package-lock.json` | npm | SHA-512 in the lock file |
| Python packages | `ai-ml/uv.lock` | PyPI | SHA-256 in the lock file |

A matching checksum shows that a file is the one its publisher released. It does not show that the publisher can be trusted, which is why the Redis build was reviewed separately.

## Redis review

**Status, 17 December 2026: switched off.** The file is not used until its virus scan is complete. The platform runs without it.

| Detail | Value |
|---|---|
| Download | `https://github.com/redis-windows/redis-windows/releases/download/8.12.2/Redis-8.12.2-Windows-x64-msys2.zip` |
| Version | 8.12.2, MSYS2 build without the Windows service |
| SHA-256 | `885bbe7c561448d65b7330a74b173a215a9003ef6299eaf765d6e0f9f775c16a`, checked after download |

To allow it after a clean scan of `.tools\redis`: set `REDIS_ENABLED=true` in `.env`, then run `npm run setup` and `npm restart`.

Redis has no official Windows version, so a community build is used for local development.

### Origin

| Question | Finding |
|---|---|
| Who publishes it? | The `redis-windows` organisation on GitHub: active since 2020, about 4,500 stars, Apache-2.0 licence |
| Who built this file? | GitHub Actions, in a public run started by schedule on 9 December 2026. It was not uploaded by a person |
| Is it built from the real Redis source? | Yes. The build script downloads the official 8.12.2 source from `github.com/redis/redis` |
| What is changed? | Two lines in the start-up logo, the location of one temporary file in the sample settings, and compiler options. The Redis code itself is not changed |
| Is the version current? | Yes. Published one day after the official release, which contains security fixes |

### Behaviour on this computer

| Check | Result |
|---|---|
| Network | Listens on 127.0.0.1:6379 only. No other connections and no child processes |
| Login | Commands without the password are refused |
| Loading modules, debug commands | Refused |
| Files written | None. Saving to disk is switched off |
| Functions the project needs | Expiry, hashes, sorted sets and scripts all work |
| Speed | 20,000 writes in 0.3 seconds |

### Remaining concerns

- The files are **not digitally signed**, and GitHub holds no signed proof of origin for them.
- The build does not check the checksum of the source it downloads.
- **No full virus scan was completed.** Windows Defender is switched off because McAfee is this computer's antivirus, so the planned scan could not run. McAfee raised no alert, but that is not the same as a scan. To scan it yourself, right-click `.tools\redis` in File Explorer and choose the McAfee option.

### Conclusion

Suitable for local development with synthetic data **once the virus scan is clean**. **Not for deployment:** use the official Redis on Linux there. The version that adds a Windows service was avoided, because it includes another program that is not needed.

The platform also runs without Redis, so it can be removed at any time.

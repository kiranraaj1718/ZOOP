# ZOOP image security register

27 December 2026 · commit `9144e16` on `kiranraaj1718/ZOOP`, branch `ci/zoop-freeze-20261226` · for the owner and
later reviewers. Copied into the repository from the owner's local release archive on 27 December 2026, without local
paths, so that the dates below are visible here. Task 6.6 changes no image input except the app's own code; the
Containers run on the release commit confirms these counts.

Evidence: [Containers run 51995898764](https://github.com/kiranraaj1718/ZOOP/actions/runs/51995898764) and
[CI run 51995898863](https://github.com/kiranraaj1718/ZOOP/actions/runs/51995898863), both successful. The development
freeze record is kept in the owner's local release archive.

## 1. How the counts were obtained

- **Measured.** CI scans the six built images with Trivy 0.77.0 at `--severity HIGH,CRITICAL --ignore-unfixed`.
  These are exact counts for fixable HIGH and CRITICAL findings. CI does not measure MEDIUM, LOW, UNKNOWN or unfixed
  findings.
- **Reconstructed.** For every severity, with and without a fix:
  - Trivy 0.77.0 locally (checksum-verified) on each pinned base image, by digest.
  - Then each Dockerfile's changes applied, using the Alpine, Debian and Ubuntu package indexes of 27 December 2026.
  - Then the app's own packages: `package-lock.json`, 192 packages, 0 findings; `ai-ml/uv.lock`, 1 finding.
  - Script and inputs (the reconstruction script, the base scans and the combined result): kept in the owner's local
    release archive, outside Git.
  - Vulnerability database: the edition of 26 Dec 2026 13:10 UTC, the same one CI used.
  - It reproduces CI's 22 fixable HIGH exactly, image by image.
  - It is still not a scan of the built images. Without Docker here, exact all-severity counts need one report-only
    Trivy step in CI (not added).
- Trivy counts one row per installed package and advisory. For example, one glibc advisory is two rows: `libc6` and
  `libc-bin`. Unique advisories are given as well.

## 2. Counts

### Measured in CI (fixable HIGH and CRITICAL)

| Image     | CRITICAL |       HIGH at `c979515` |     HIGH at `9144e16` |
| --------- | -------: | ----------------------: | --------------------: |
| web       |        0 |                      21 |                     8 |
| api       |        0 |                      38 |                     0 |
| ai        |        0 |                       5 |                     0 |
| osrm      |        0 |                      15 |                     0 |
| redis     |        0 |                       9 |                     0 |
| backup    |        0 |                      69 |                    14 |
| **Total** |    **0** | **157 (56 advisories)** | **22 (7 advisories)** |

No secrets were found in any image.

### Reconstructed (every severity, with and without a fix)

| Image     | CRITICAL |    HIGH |  MEDIUM |     LOW | UNKNOWN |    Rows | With a fix | Advisories |
| --------- | -------: | ------: | ------: | ------: | ------: | ------: | ---------: | ---------: |
| web       |        0 |       9 |       9 |       0 |       1 |      19 |         16 |         15 |
| api       |        0 |      52 |      87 |      67 |      29 |     235 |          0 |        132 |
| ai        |        0 |      54 |      89 |      69 |      29 |     241 |          0 |        133 |
| osrm      |        0 |      52 |      81 |      66 |      29 |     228 |          0 |        132 |
| redis     |        0 |       0 |       0 |       0 |       0 |       0 |          0 |          0 |
| backup    |        0 |      14 |     180 |       7 |       2 |     203 |        137 |         91 |
| **Total** |    **0** | **181** | **446** | **209** |  **90** | **926** |    **153** |    **204** |

Of the 181 HIGH rows, 22 have a fix: the measured ones. The 159 without a fix are:

- 157 Debian rows (api 52, ai 53, osrm 52): 16 advisories, the same in all three;
- LightGBM in ai;
- go-jose v3 in the Caddy binary.

The 153 rows with a fix are:

- 22 HIGH (Caddy, mongodump, mongorestore);
- 126 MEDIUM (111 Ubuntu rows in backup, 15 in the Go binaries);
- 2 LOW (Ubuntu `jq`);
- 3 UNKNOWN (`x/crypto/openpgp`).

## 3. The 22 fixable HIGH findings

All are in Go programs that come pre-built from upstream: Caddy 2.11.9 (`web`, Go 1.27.3) and MongoDB Database
Tools 100.20.1 (`backup`, Go 1.27.3). Both are the newest releases, so the fix needs a new upstream release. A
Dockerfile change cannot apply it.

| Advisory        | Component                                                       | Where          | Fixed in                           | Exposure in ZOOP                                                                                                                    | Mitigation that does not depend on Railway                                                               | Residual risk              |
| --------------- | --------------------------------------------------------------- | -------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------- |
| CVE-2026-97044  | Go `net/http` and `x/net/idna`: CPU on a long Unicode host name | web; backup ×2 | Go 1.27.5 or 1.26.12; x/net 0.64.0 | web: client host names reach IDNA only if non-ASCII. backup: host names come from our own `MONGODB_URI`                             | Caddy refuses non-ASCII hosts in the Host header, the request target and HTTP/2 `:authority` (section 6) | Low                        |
| CVE-2026-97048  | Go `mime`: allocations from many RFC 2231 parameters            | web; backup ×2 | Go 1.27.5 or 1.26.12               | web: Caddy forwards the request's Content-Type unparsed. It parses only the api's response type                                     | Headers are capped near 16 KB (≤ 1,600 parameters); measured cost not above noise (section 6)            | Low                        |
| CVE-2026-97049  | Go `mime/multipart`: long Content-Disposition pinned in memory  | web; backup ×2 | Go 1.27.5 or 1.26.12               | Neither program reads multipart bodies                                                                                              | A 600 KB disposition in a body was streamed unparsed; memory flat                                        | Very low                   |
| CVE-2026-97050  | Go `encoding/json`: error values from crafted input             | web; backup ×2 | Go 1.27.5                          | Caddy decodes only its own configuration (`admin off`). mongorestore reads only our own backups, authenticated (AES-GCM) before use | No admin endpoint; backups checked before restore                                                        | Low                        |
| CVE-2026-97053  | Go `net/http` client: HTTPS proxy connection reuse              | web; backup ×2 | Go 1.27.5 or 1.26.12               | Only with an `https://` proxy in `HTTPS_PROXY`/`HTTP_PROXY`; none is set                                                            | Never set proxy variables on web or backup                                                               | None while unset           |
| CVE-2026-78661  | `x/net/html`: quadratic parsing                                 | web; backup ×2 | x/net 0.62.0                       | No HTML parsing: no `templates` or Markdown in Caddy, none in the tools                                                             | Configuration                                                                                            | None                       |
| CVE-2026-116591 | `klauspost/compress` zstd decoder: crash on a crafted frame     | web            | 1.20.2                             | Caddy only compresses answers (`encode zstd gzip`). It does not decode request bodies                                               | A zstd request body was forwarded byte for byte                                                          | None on this configuration |

## 4. Findings without a fix (CI hides them with `--ignore-unfixed`)

| Finding                                                                                                      | Where              | Status                                               | Exposure                                                                                                                                                                                                             | Residual risk              |
| ------------------------------------------------------------------------------------------------------------ | ------------------ | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| go-jose v3.0.5: CVE-2026-116587 (HIGH, JWK RSA validation CPU), CVE-2026-116585 and CVE-2026-116586 (MEDIUM) | Caddy binary (web) | Fixed only in go-jose v4; v3 has no fix              | JWK and JWE parsing belongs to Caddy's ACME and PKI code. Unused: `auto_https off`, no `acme_server`, `admin off`                                                                                                    | None on this configuration |
| LightGBM 4.7.0: CVE-2026-92786 (HIGH, out-of-bounds write from a crafted model file)                         | ai                 | No fixed version                                     | Needs SHAP contributions and a crafted text model. ZOOP only calls `Booster.predict` and loads only its own checksum-verified models. It is a reviewed exception in `ai-ml/audit-exceptions.json`, until 31 Jan 2027 | Very low                   |
| Debian 13: 16 HIGH advisories (52 to 53 rows) plus MEDIUM, LOW and UNKNOWN                                   | api, ai, osrm      | `affected` or `fix_deferred`: no Debian fix released | See the list below                                                                                                                                                                                                   | Low                        |
| Ubuntu 26.04: 61 MEDIUM and 5 LOW rows                                                                       | backup             | `affected`: no Ubuntu fix released                   | System libraries of a job with no listening port                                                                                                                                                                     | Low                        |

The 16 Debian HIGH advisories, by component:

- **util-linux** (4): mount helpers and `nsenter`. The services never run them, and they run as non-root users without
  capabilities.
- **dpkg** (1): symlink traversal. Used only while the image is built.
- **acl** (1): symlink traversal. Not used by the services.
- **glibc** (1, CVE-2026-146838): overflow in iconv character conversion. Node.js uses ICU and Python its own codecs.
  `iconv-lite` in the api is pure JavaScript.
- **SQLite** (6): FTS5, session and `.recover` bugs. No service uses SQLite.
- **systemd-homed** (1), **ncurses** (1) and **Perl Archive::Tar** (1): libraries present in the image but not run.

## 5. Fixable MEDIUM and LOW findings outside the CI rule

- **Caddy (web):**
  - CVE-2026-97045 (`x/net/html` rendering): no HTML is rendered.
  - CVE-2026-97047 (trailers from a malicious backend): the only backend is our api.
  - CVE-2026-97054 (`MaxBytesReader` race): `request_body max_size` is not used.
  - CVE-2026-128085 (OpenTelemetry, 3 rows): `tracing` is not enabled.
  - GO-2026-5932 (`x/crypto/openpgp`, UNKNOWN): never called.
  - All are fixed by the same future Caddy release as section 3.
- **mongodump and mongorestore (backup):**
  - 2 `x/net`, 2 stdlib MEDIUM rows and 1 `x/crypto` UNKNOWN row each.
  - Fixed by the same future tools release.
- **Ubuntu packages (backup): 111 MEDIUM and 2 LOW rows** with fixes in Ubuntu's archive:
  - curl 11;
  - Kerberos 30 (6 advisories × 5 packages);
  - OpenSSL 27 (9 × 3);
  - Perl 14;
  - util-linux 16 (2 × 8);
  - jq 8 MEDIUM and 2 LOW;
  - tar 2;
  - dpkg, zstd and rust-coreutils 1 each.

  `9144e16` upgraded only the packages behind HIGH findings, by name, to keep MongoDB at 9.0.8. Exposure:
  - the job runs for minutes, twice a day;
  - it opens no public port;
  - it connects out to Atlas over TLS and to a temporary local `mongod`;
  - it reads only its own authenticated backups.

  Residual risk: low. Recommended: replace the named list with a full `apt-get upgrade` while holding the MongoDB
  packages (`apt-mark hold` on `mongodb-*`), then rerun the Containers workflow, whose restore check covers it.

## 6. Caddy denial-of-service check, without relying on Railway

**Setup.** All on 127.0.0.1 only:

- the official Caddy 2.11.9 release, its SHA-512 matching the release's checksum file;
- the same Go 1.27.3 and module versions as the image's binary (`caddy build-info` compared with the Trivy scan);
- the unchanged `deploy/web/Caddyfile` (SHA-256 `bc3f0ef8…a6e`);
- a stand-in upstream that recorded what Caddy forwarded.

It was the Windows build: the affected code paths are plain Go, the same on Linux.

| Check                                                                                              | Result                                                                                              |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Non-ASCII Host header (64 and 4,000 characters)                                                    | `400 malformed Host header` in ≤ 1 ms; nothing forwarded                                            |
| Absolute-form request target with a Unicode host, raw (63 to 4,000 code points) or percent-encoded | `400` from Caddy before routing; nothing forwarded                                                  |
| ASCII punycode host (`xn--…`)                                                                      | Forwarded unchanged; Go skips IDNA for ASCII                                                        |
| Cleartext HTTP/2 with a Unicode `:authority` (63 to 5,000 code points)                             | Stream reset with `PROTOCOL_ERROR` in ≤ 2 ms; nothing forwarded                                     |
| Size of the header block                                                                           | Largest accepted about 16.2 KB. From 16.3 KB, and at 60 KB, 900 KB and 1.1 MB: `431` in ≤ 2 ms      |
| Content-Type with 1,000 RFC 2231 parameters (9 KB) to `/api`                                       | Forwarded unchanged in 6 ms                                                                         |
| 200 requests with the largest crafted Content-Type that fits (1,601 parameters)                    | Caddy CPU 172 ms, against 141 ms and 94 ms for the same bytes in another header. No measurable cost |
| 600 KB Content-Disposition inside a multipart body to `/api`                                       | Streamed (600,108 bytes) in 4 ms; memory flat at 38 MB                                              |
| zstd-encoded request body                                                                          | Forwarded byte for byte, not decoded                                                                |
| Headers sent 1 byte every 2 s                                                                      | Connection closed at 10.0 s (`read_header 10s`)                                                     |

**Result:** none of the eight Caddy findings is reachable through this configuration. The checks needed neither
Railway's edge nor a restart.

**Not covered by these findings, still open:**

- **Floods.** Caddy has no request-rate or connection limit in this configuration, and it keeps idle connections for
  75 s. The api limits its own routes. Enough traffic can still exhaust the web service's CPU, memory or connections,
  and a restart only recovers afterwards. Protection belongs in front of the service: Railway's edge, or a CDN with
  rate limiting. The owner decides before public launch.
- **Cleartext HTTP/2.** Caddy accepts cleartext HTTP/2 with prior knowledge on its plain listener. Its startup log
  lists `h1 h2 h3`. The host checks hold there too, and Go's HTTP/2 server includes the rapid-reset and
  CONTINUATION-flood protections. Optional hardening: `servers { protocols h1 }`, after checking on a test deployment
  that Railway's edge talks HTTP/1.1 to the container.
- **Server header.** Answers that Caddy refuses before routing (the `400`s above) carry `Server: Caddy`, without a
  version. `header -Server` applies to routed answers only. Informational.

## 7. Upgrade dates

| What                                                                | When                                                                                                    | How                                                                                                                                                              |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependabot updates (npm, uv, base images, Actions)                  | Weekly (Mondays), but only for the repository's default branch, which is still `integration/bell-final` | Until this code is on the default branch, check by hand every Monday, first on 28 Dec 2026. Then merge only green pull requests; the Containers workflow rescans |
| Caddy with Go ≥ 1.27.5, x/net ≥ 0.64.0, klauspost/compress ≥ 1.20.2 | Within 7 days of its release; check weekly                                                              | New `caddy:*-alpine` digest. If there is none by 31 Jan 2027, choose between building 2.11.9 with xcaddy on Go 1.27.5 and recording acceptance                   |
| MongoDB image whose database tools use Go ≥ 1.27.5                  | Within 7 days of its release; check weekly                                                              | New `mongo:9.0.x` digest; rerun the restore check                                                                                                                |
| Ubuntu updates in backup (full upgrade, MongoDB held)               | By 27 Jan 2027, or before pilot stage 5 if that comes first                                             | Dockerfile change; Containers workflow                                                                                                                           |
| LightGBM                                                            | Exception review by 31 Jan 2027; CI's Python audit fails after that date                                | Upgrade to a fixed release, or renew the exception with a new review                                                                                             |
| Base-image digests (Node.js, Python, OSRM's Debian, Alpine)         | Monthly, first by 27 Jan 2027, and before pilot stage 5                                                 | Debian and Ubuntu fixes for the unfixed rows arrive this way                                                                                                     |
| This register                                                       | At each refresh                                                                                         | Update the counts from the Containers log                                                                                                                        |

## 8. Risks tied to dates or to upstream

- **1 Feb 2027:** the LightGBM exception expires, CI's `python` job fails, and the `production` ruleset then blocks
  every deployment until LightGBM is upgraded or the exception is renewed after a new review.
- **Any day:** a new CRITICAL advisory with a fix in any image fails the `images` check, which blocks deployment
  until the image is refreshed. Rerun Containers weekly so that this shows up before a deployment window, not during
  one.
- **Until the default branch is the release:** Dependabot does not check this code (an owner decision).
- The backup and restore routines are in [deployment-runbook.md](deployment-runbook.md), section 5. The evidence for
  this register is kept in the owner's local release archive.

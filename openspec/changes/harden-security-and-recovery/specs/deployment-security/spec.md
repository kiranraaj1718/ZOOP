## ADDED Requirements

### Requirement: Client address behind a proxy

The backend SHALL trust forwarded client addresses only from the configured `TRUST_PROXY` hops. In production it SHALL refuse to start without that setting. Login limits, API limits and audit networks SHALL use the client address.

#### Scenario: Two clients behind the proxy

- **WHEN** two clients with different forwarded addresses fail logins through the proxy
- **THEN** each has its own limit counter

### Requirement: Secure database connection in production

In production the backend SHALL refuse to start when the MongoDB connection does not use TLS, unless every database host is on the same machine (loopback), or when the database user holds a cluster-wide administrative role.

#### Scenario: Admin user configured

- **WHEN** production starts with a database user that has `root`
- **THEN** start-up stops with a message naming the problem, and the secret is not printed

### Requirement: Explicit content security policy

Responses that serve the frontend SHALL carry a Content Security Policy that allows only the app's own origin, the configured map tile server and the socket origin. The production build SHALL run with no policy violations.

#### Scenario: Map page in production mode

- **WHEN** the Live Tracking page loads from the production build
- **THEN** tiles and live updates work, and the browser reports no CSP violation

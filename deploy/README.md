# Production deployment on one Docker host

This deployment runs two NestJS processes behind open-source Nginx. It adds
process-level redundancy on one host; it does not protect against host, Nginx,
network, PostgreSQL, or Redis failure. PostgreSQL and Redis remain external,
shared services and must be reachable from both API containers.

## Architecture and shared state

```text
Internet :80/:443
      |
  Nginx (TLS, passive upstream failure handling, Socket.IO affinity)
    /                         \
api1:5000                  api2:5000
    \                         /
     PostgreSQL + shared Redis (external)
```

- Refresh sessions and financial state are stored in PostgreSQL. The audited
  session rotation, row locks, idempotency keys, and decimal calculations are
  shared across processes.
- Redis stores shared permission cache entries, distributed throttler state,
  and Socket.IO Pub/Sub messages. Production starts fail if Redis is missing;
  cache fallback to per-process memory is disabled in production.
- The daily commission cron uses a PostgreSQL advisory lock, so only one API
  instance runs the scheduled calculation at a time. No BullMQ workers exist
  in this repository.
- Nginx uses `least_conn` across `astha_api_http` for stateless REST API endpoints (avoiding IP-hash skew behind CGNAT/proxies) and `hash $remote_addr consistent` on `astha_api_ws` to keep Socket.IO polling requests sticky on one API process. WebSocket events still cross processes through the Redis adapter.
- Nginx applies edge connection limits (`addr_conn`), request rate limits (`api_rate` and strict `auth_rate` returning HTTP 429), gzip compression, and a 5-second RAM micro-cache (`api_microcache` with `proxy_cache_lock`) for hot public read endpoints (`/api/v1/referrals/public/`, `/api/v1/categories`, `/api/v1/plans`, `/api/v1/about`).
- Set `API_CLUSTER_WORKERS=auto` (or `2`..`4`) in Docker/PM2/container envs to enable Node.js round-robin multi-core clustering (`dist/cluster.js`), or keep `1` when horizontally scaling 1 process per container. Only worker index `0` runs startup migrations when enabled.
- Nginx open source uses passive upstream failure detection (`max_fails` and
  `fail_timeout`). It does not actively poll readiness. Compose health status
  is exposed for operators, but an unhealthy running container is not
  automatically removed from Nginx's static upstream list. Monitor and drain
  failed instances operationally.

## Prerequisites

1. A Docker Engine host with the Docker Compose v2 plugin, enough CPU/RAM for
   two API containers and Nginx, and firewall access limited to ports 80/443.
2. Shared PostgreSQL and Redis endpoints reachable by the host. Redis must
   support Pub/Sub and Lua scripts, require authentication, use TLS when traffic
   crosses an untrusted network, and be network-restricted to the API hosts.
   Configure Redis memory capacity and a policy that does not evict live
   throttling keys under pressure (prefer `noeviction`, with alerts on memory).
3. A trusted TLS certificate and private key. Put them at
   `deploy/certs/fullchain.pem` and `deploy/certs/privkey.pem`, or set
   `TLS_CERT_DIR` to a directory mounted read-only into Nginx. The private key
   must not be committed.

Docker, Compose, Nginx, and the production hosts are not installed or controlled
by this repository. The local audit environment had Docker CLI only: its
daemon socket was inaccessible, Compose v2 and Nginx were absent.

## Configure and start

1. Copy `.env.production.example` to `.env.production` and fill in the actual
   production values. Use different strong JWT secrets (at least 32 bytes),
   the public API hostname in `SERVER_NAME`, exact frontend origins in
   `CORS_ORIGINS`, the shared PostgreSQL URL, and the shared Redis URL. Keep
   `.env.production` out of source control.
2. Confirm the database connection budget before setting `DATABASE_POOL_MAX`
   in `.env.production`. The example uses 5 connections per API,
   10 total for two APIs, plus migration and other application consumers. Keep
   `instances × pool size + other consumers` below the database's usable
   connection limit with operational headroom.
3. Build the application image and run migrations once, as a separate
   deployment step:

   ```sh
   docker compose -f deploy/docker-compose.yml build
   docker compose -f deploy/docker-compose.yml run --rm --no-deps api1 npm run migration:run:prod
   ```

   Review pending migrations before this step. API startup has automatic
   migrations disabled in this deployment. Do not run migrations concurrently
   from multiple API instances.
4. Start the API pair and Nginx:

   ```sh
   docker compose -f deploy/docker-compose.yml up -d
   docker compose -f deploy/docker-compose.yml ps
   ```

   Only Nginx publishes host ports. API containers listen on port 5000 inside
   the private Compose network. The API trusts exactly one proxy hop; Nginx
   replaces forwarded client IP headers with the connecting address.

## Rolling update and rollback

Update one API service at a time and keep the other healthy:

```sh
docker compose -f deploy/docker-compose.yml up -d --no-deps --build api1
docker compose -f deploy/docker-compose.yml ps api1 api2
docker compose -f deploy/docker-compose.yml up -d --no-deps --build api2
docker compose -f deploy/docker-compose.yml ps api1 api2
```

Check `/health/ready` on each process (for example with `docker compose exec
api1 node -e "fetch('http://127.0.0.1:5000/health/ready').then(r=>process.exit(r.ok?0:1))"`)
and through the public HTTPS address before continuing. Stop a failed API
container to drain it from DNS resolution and allow Nginx's passive checks to
mark it failed. Nginx retries upstream connection failures, but it does not
configure the `non_idempotent` retry option; it will not replay a financial
POST after Nginx has sent that request upstream. Requests that fail before
delivery may be tried on another upstream.

Keep the previous image available for rollback. Database migrations must remain
backward-compatible across the period when old and new API instances coexist.
Rollback the image first; only use a migration rollback after reviewing that
migration's `down` operation and data effects. Compose health checks do not
restart containers merely because they are unhealthy.

## Health and shutdown

- `/health/live` returns process liveness without database or Redis checks.
- `/health/ready` returns 200 only while PostgreSQL and Redis both respond; it
  returns 503 otherwise, without exposing dependency details.
- SIGTERM/SIGINT invoke Nest shutdown hooks. The Socket.IO adapter closes its
  server and Redis clients. Compose allows 60 seconds for shutdown. Nginx
  proxies WebSocket upgrades and keeps upgraded connections open until shutdown
  or the configured proxy timeout.

These checks and shutdown hooks were verified by unit/build checks only; they
were not exercised against a running Docker Compose deployment here.

## High availability limits

Two containers on one host handle an individual process failure, not host loss.
For host-level availability, place Nginx behind a managed load balancer or run
independent Nginx nodes with a floating/managed address, deploy API processes
across separate failure domains, and use HA PostgreSQL and Redis services with
tested backups, recovery, and failover. Do not treat a single Compose host or a
single PostgreSQL/Redis endpoint as zero-downtime infrastructure.

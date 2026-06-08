# API Gateway (NestJS)

A reverse-proxy API gateway that sits in front of your microservices and
centralizes: **JWT validation**, **rate limiting**, **request logging**,
**service discovery**, **metrics**, and **distributed tracing**.

## Problem statement

In a microservice topology, every service shouldn't reimplement authentication,
rate limiting, observability, and routing. A gateway pulls those cross-cutting
concerns into a single, well-tested edge component — and lets downstream
services focus purely on domain logic.

## Architecture

```mermaid
flowchart TB
    Client --> GW[API Gateway :8080]
    GW -- JWT verify --> JWKS[(JWKS / static key)]
    GW -- check + record --> R[(Redis: rate limits + service registry)]
    GW -->|trace context| OTLP[OTLP / Jaeger]
    GW -->|/metrics| P[Prometheus]
    GW --> S1[Service: users]
    GW --> S2[Service: orders]
    GW --> S3[Service: catalog]
    S1 -. heartbeat .-> R
    S2 -. heartbeat .-> R
    S3 -. heartbeat .-> R
```

Every request flows through this middleware chain:

1. **Trace** — generate / propagate `traceparent` (W3C)
2. **Auth** — validate JWT, attach `req.user`
3. **Rate limit** — per-user (authenticated) or per-IP (anonymous), Redis-backed
4. **Route** — look up target service in Redis registry, choose healthy instance
5. **Proxy** — forward with trace + auth headers, stream response
6. **Log + metrics** — record outcome with status, latency, route, user

See [`docs/architecture.md`](./docs/architecture.md) for full middleware order.

## Features

- **JWT validation** — HS256 or RS256 (JWKS), with token introspection optional
- **Per-user rate limiting** — Redis token bucket, anonymous bucket by IP
- **Service discovery** — services register themselves in Redis with TTL heartbeats
- **Health-checked load balancing** — round-robin over healthy instances
- **Request logging** — structured JSON via Pino with `requestId` + `traceId`
- **Distributed tracing** — W3C `traceparent` propagation, OTLP exporter
- **Metrics** — `/metrics` (request counts, latencies, errors by route + service)
- **Hot config reload** — route table editable in Redis without restart

## API surface

The gateway is mostly transparent. It exposes a few of its own routes:

```
GET /health                   # gateway liveness
GET /metrics                  # Prometheus exposition
GET /admin/services           # list registered services + health (auth required)
PUT /admin/routes/:name       # upsert a route mapping (auth required)
*   /api/<service>/...        # proxied to the registered service
```

## Tradeoffs

| Decision | Chosen | Alternative | Why |
|---|---|---|---|
| Discovery store | Redis | Consul, etcd, Kubernetes API | Already in stack; TTL semantics are perfect for heartbeats |
| Routing config | Redis-backed dynamic | Static YAML | Reload routes without restart; trades simplicity for flexibility |
| Rate limiter | Token bucket (per-user) | Sliding window | Bursts are OK for authenticated users; smoother UX |
| Tracing | OpenTelemetry | Custom headers | OTel is standard; no lock-in |
| Proxy | Native HTTP with streaming | http-proxy-middleware | Full control over headers, retries, circuit breaking |

## Scaling considerations

- **Stateless:** scale horizontally behind any L4/L7 LB.
- **Redis as the brain:** registry + rate limits both live there. Redis Cluster
  or Sentinel for HA. Hot-key risk for popular routes — mitigated by short-
  lived in-process route cache (1s TTL).
- **Circuit breaking:** per downstream service, hits open after N failures in
  rolling window, half-opens on a timer. Prevents cascading failures.
- **Backpressure:** request body and response are streamed, never buffered —
  large uploads / downloads pass through without memory inflation.
- **Token validation cost:** RSA verify is ~10× HMAC. Public keys are cached
  in-process; JWKS rotated on `kid` mismatch.

## Benchmarks

See [`docs/benchmarks.md`](./docs/benchmarks.md).

| Path | p50 | p99 | Overhead vs direct |
|---|---|---|---|
| `GET /api/users/me` (cached JWT) | _TBD_ | _TBD_ | _TBD_ |
| `GET /api/orders` (rate-limited) | _TBD_ | _TBD_ | _TBD_ |

## Running locally

```bash
cp .env.example .env
docker compose up --build
```

Boots: `gateway` (:8080), `redis`, `users-service` (sample upstream), `jaeger` (:16686).

```bash
# Register sample service (or it self-registers on boot)
# Get a token from your IDP, then:
curl http://localhost:8080/api/users/me -H "Authorization: Bearer $JWT"
```

## Screenshots

- `docs/screenshots/jaeger-trace.png` — end-to-end trace across gateway + service
- `docs/screenshots/grafana-routes.png` — per-route latency / error rates

## Implementation checklist

- [x] Scaffold + docker-compose
- [x] NestJS bootstrap, `/health`
- [ ] JWT auth guard (HS256 + JWKS modes)
- [ ] Rate limiting interceptor (token bucket, Redis-backed)
- [ ] Service registry module (TTL heartbeats)
- [ ] Streaming proxy with retry + circuit breaker
- [ ] OpenTelemetry tracing (HTTP instrumentation, OTLP exporter)
- [ ] Prometheus `/metrics`
- [ ] Admin endpoints (`/admin/services`, `/admin/routes`)
- [ ] Sample upstream `users-service`

## License

MIT — see [`LICENSE`](./LICENSE).

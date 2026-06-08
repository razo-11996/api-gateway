# Architecture — API Gateway

## Middleware order (the important part)

Order matters. Here's the request pipeline:

```mermaid
flowchart LR
    R[Request] --> T[1. Trace context]
    T --> ID[2. Request ID]
    ID --> A[3. JWT auth]
    A --> RL[4. Rate limit]
    RL --> DR[5. Discovery / route lookup]
    DR --> CB[6. Circuit breaker check]
    CB --> P[7. Proxy + stream]
    P --> L[8. Log + metrics]
    L --> RS[Response]
```

Rationale:

- **Trace first** so logs from every later stage have a `traceId`.
- **Request ID** second so failures during auth still have something to correlate.
- **Auth before rate limit** so we can rate-limit by user, not just IP.
- **Rate limit before discovery** to cheaply reject abusive traffic.
- **Circuit breaker** as the last gate before the network — fail fast.
- **Log + metrics** records the *outcome* including downstream latency.

## Service discovery

Services self-register in Redis under `svc:{name}:{instanceId}` with a 30s TTL
and a JSON payload `{ url, weight, registeredAt }`. They refresh every 10s.

The gateway maintains a 1s-TTL in-process cache so route lookups don't hit
Redis on every request. On cache miss it does `SCAN MATCH svc:{name}:*` and
filters by TTL > 0.

Tradeoff: 1s of staleness vs. consistent Redis load. Acceptable for an L7
gateway; not for systems that need strong consistency.

## Rate limiting

Reuses the **token bucket** pattern from `distributed-rate-limiter`:

- Key: `rl:{userId}` for authenticated users, `rl:ip:{ip}` for anonymous
- Capacity = `RATE_LIMIT_BURST`, refill rate = `RATE_LIMIT_AUTH/60` per second
- Lua-atomic; single round-trip per request

## Circuit breaker

Per-`{service, instance}` rolling window of 100 requests:

| State | Behavior |
|---|---|
| **Closed** | Pass through; record outcome |
| **Open** | Fail immediately with 503; do not call downstream |
| **Half-open** | Allow 1 probe; closed on success, open on failure |

Trips to **Open** when failure rate > 50% over the window (min 20 samples).
Stays open for `5s` then transitions to half-open.

## Tracing

OpenTelemetry SDK is initialized **before** Nest bootstraps so HTTP
instrumentation patches `http`/`https` modules early enough to capture all
inbound and outbound calls. Spans are exported to Jaeger via OTLP HTTP.

The gateway sets:
- `http.route` to the registered route name (not the raw path), so traces
  group sensibly even when paths include IDs.
- `enduser.id` to the authenticated user (from JWT `sub`) — never PII like email.

## Failure modes

| Failure | Behavior |
|---|---|
| JWT signature invalid | 401 |
| JWT issuer/audience mismatch | 401 |
| Rate limit exceeded | 429 + `Retry-After` |
| All downstream instances unhealthy | 503 |
| Downstream timeout (default 5s) | 504 |
| Redis unreachable | Auth still works (no rate limit) — gateway logs and continues |
| OTEL collector unreachable | Spans dropped, no impact on requests |

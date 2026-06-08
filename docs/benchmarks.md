# Benchmarks — API Gateway

## Methodology

- Single gateway instance, single Redis, single upstream `http-echo`
- Compare three paths:
  1. `direct → upstream` (baseline)
  2. `gateway → upstream` (no auth, no rate limit)
  3. `gateway → upstream` (JWT + rate limit)
- `autocannon`, 100 connections, 60s, 10s warmup discarded

## Results

| Path | RPS | p50 | p99 | Overhead vs baseline |
|---|---|---|---|---|
| Direct | _TBD_ | _TBD_ | _TBD_ | — |
| Gateway (no auth) | _TBD_ | _TBD_ | _TBD_ | _TBD_ |
| Gateway (full chain) | _TBD_ | _TBD_ | _TBD_ | _TBD_ |

# Intake web

A small Astro site where a customer reports a product quality issue. The page is static;
one server route, `POST /api/intake/complaints`, validates the request again and forwards
it to the MCRH Functions host at `${MCRH_FUNCTIONS_BASE_URL}/api/intake/complaints`
(see `integration/openapi.json`). The browser never talks to the Functions host directly.

- Client and server validation of the same request shape.
- `x-correlation-id` and `Idempotency-Key` headers; a retry reuses the same key.
- Upstream errors are mapped to a fixed set of problem responses without leaking
  upstream details.
- Accessible form: error summary, inline errors, pending state, retry with countdown.

This is a portfolio demo that runs locally. Enter synthetic data only.

## Run

```bash
pnpm install                                         # from the repo root
cp src/intake-web/.env.example src/intake-web/.env   # MCRH_FUNCTIONS_BASE_URL
pnpm --filter @mcrh/intake-web dev                   # http://localhost:4321
```

Production build and Docker image (build context is the repo root):

```bash
pnpm --filter @mcrh/intake-web build && node src/intake-web/dist/server/entry.mjs
docker build -f src/intake-web/Dockerfile -t mcrh-intake-web .
docker run -p 4321:4321 -e MCRH_FUNCTIONS_BASE_URL=http://host.docker.internal:7071 mcrh-intake-web
```

## Test

```bash
pnpm --filter @mcrh/intake-web lint
pnpm --filter @mcrh/intake-web typecheck   # astro check
pnpm --filter @mcrh/intake-web test        # unit, component (happy-dom) and OpenAPI contract tests
```

## Limits

- No authentication, CAPTCHA or rate limiting in this site.
- If `MCRH_FUNCTIONS_BASE_URL` is unset or invalid, submissions fail with a 500 problem response.

# Intake web

A small Astro site where a customer reports a product quality issue. One server route,
`POST /api/intake/complaints`, validates the request again and forwards it to the MCRH
Functions host at `${MCRH_FUNCTIONS_BASE_URL}/api/intake/complaints` (see
`integration/openapi.json`). That Functions endpoint is function-key protected; the server
route sends `x-functions-key` from `MCRH_FUNCTIONS_KEY`. The browser never talks to the
Functions host and never sees the key.

- Client and server validation of the same request shape and field limits
  (`fieldLimits` in `src/lib/validation.ts`, checked against `integration/openapi.json`
  by the contract test). Lengths count UTF-16 code units, like the Functions host.
- `x-correlation-id` and `Idempotency-Key` headers, both `^[A-Za-z0-9._-]{1,100}$`. A
  missing or malformed correlation id is replaced by a server-generated one. A retry
  reuses the same idempotency key; if the first attempt was in fact accepted, the
  Functions host answers 202 with the original reference and the form shows it as usual.
- The server stops reading a request body at the size the largest valid complaint can
  reach (about 28 KB) and the Node adapter rejects bodies over 64 KB.
- Upstream calls time out after 10 seconds and browser calls after 20 seconds.
- Upstream errors are mapped to a fixed set of problem responses without leaking
  upstream details.
- Security headers on every rendered page and API response (`src/middleware.ts`):
  Content-Security-Policy limited to `'self'` with `frame-ancestors 'none'`,
  `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options`. The policy is not
  sent by `astro dev`. Built JS/CSS files are served by the Node adapter's static
  handler and do not get these headers.
- Accessible form: focused error summary, inline errors, pending state. Retry is offered
  for temporary failures (with a countdown after throttling, during which Submit is also
  disabled), not when the service rejected the details.

This is a portfolio demo that runs locally. Enter synthetic data only.

## Run

```bash
pnpm install                                         # from the repo root
cp src/intake-web/.env.example src/intake-web/.env   # MCRH_FUNCTIONS_BASE_URL, MCRH_FUNCTIONS_KEY
pnpm --filter @mcrh/intake-web dev                   # http://localhost:4321
```

Production build and Docker image (build context is the repo root):

```bash
pnpm --filter @mcrh/intake-web build && node src/intake-web/dist/server/entry.mjs
docker build -f src/intake-web/Dockerfile -t mcrh-intake-web .
docker run -p 4321:4321 \
  -e MCRH_FUNCTIONS_BASE_URL=http://host.docker.internal:7071 \
  -e MCRH_FUNCTIONS_KEY=local-dev-function-key-not-a-secret mcrh-intake-web
```

## Test

```bash
pnpm --filter @mcrh/intake-web lint
pnpm --filter @mcrh/intake-web typecheck   # astro check
pnpm --filter @mcrh/intake-web test        # unit, component and OpenAPI contract tests
```

The component tests render the real `ComplaintForm.astro` once with the Astro container
API (`tests/setup/render-form.ts`) and drive it in happy-dom.

## Limits

- No authentication, CAPTCHA or rate limiting in this site.
- If `MCRH_FUNCTIONS_BASE_URL` or `MCRH_FUNCTIONS_KEY` is unset or invalid, submissions
  fail with a 500 problem response.

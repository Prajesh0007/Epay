# NexusPay / Epay

An isolated payment **test environment** with a React 19 storefront and dashboard, Python 3.12 FastAPI gateway, PostgreSQL, Redis, and a PostgreSQL outbox worker. There is no live acquiring, payout, or physical order fulfillment. Never input real card details or use production credentials.

## Start with Compose

Use Docker Compose v2. Create a new local password once and keep it with the database volume. From the repository root run

```sh
test -f .env || (umask 077 && printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" > .env)
docker compose up --build --wait
```

If .env already exists, supply POSTGRES_PASSWORD as a random hex string in it. The UI is at http://localhost:3000. Set WEB_PORT and PUBLIC_ORIGIN together when changing the port. Only Nginx publishes a loopback port. The local stack uses subnet 172.30.87.0/24. Change both the frontend address and TRUSTED_PROXIES if this collides with a local network. Use `docker compose down` to stop while retaining PostgreSQL data.

Register a merchant. Under Payments, authorize a sandbox amount, capture it, then issue a full or partial refund. Amounts in the HTTP API are integer minor units in USD, EUR, GBP or INR. Capture is full only. Balances can settle sandbox captures after 48 hours. Each currency settles separately. Late refunds reduce the next eligible batch. Billing creates scheduled sandbox orders without automatically debiting cards. Run `docker compose exec backend python reconcile.py` to compare the ledger against recorded captures, refunds and settlements.

## Local development

Use a dedicated PostgreSQL database with permission to create a schema and a private Redis instance. Set DATABASE_URL, REDIS_URL and PUBLIC_ORIGIN in the shell. The Python server reads process variables directly. From nexuspay-backend run

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
TRUSTED_PROXIES=127.0.0.1/32 python -m uvicorn main:app --no-proxy-headers --port 4100
```

Run `python worker.py` in a second terminal with the same virtual environment and service variables. Use Node 22 in nexuspay-frontend and run `npm ci` then `npm run dev -- --port 3000 --strictPort`. Vite forwards /api to port 4100. Check GET /health on the backend and /api/docs through the frontend. Keep /metrics internal. Prometheus labels use route templates.

The Python service initializes the **gateway** schema on startup. The historical Prisma schema and migrations describe the retired Express service. No public-schema credentials, orders or balances are imported. Do not switch an existing production database to this build. A separate reviewed migration, financial reconciliation and customer account transition are required.

## Access and API

- Browser writes use a same-origin X-Nexus-Request header and an opaque HttpOnly session cookie. Sessions expire after eight hours. Configure PUBLIC_ORIGIN with the exact HTTPS origin outside loopback so cookies are Secure. Use TLS at the trusted edge.
- Under Security, confirm the password to issue or rotate a secret. Save it once in a server-side secret manager. HTTP Basic uses the merchant UUID and this secret. Public or empty secrets are rejected. Never embed server credentials in clients.
- Set Idempotency-Key on every order, payment, capture, refund and scheduling write. Keys must be 8–128 characters. Reuse the original key and request on transport failure. Keys are merchant-scoped. Successful mutations, replay responses and outbox rows commit together.
- Redis enforces per-minute limits of 180 API requests per IP, 10 sign-in/registration attempts per IP, 8 login attempts per email and 300 authenticated merchant requests. Authentication uses bounded Argon2id work. Requests fail closed if Redis is unavailable. POST bodies require Content-Length and are capped at 256 KiB.
- TRUSTED_PROXIES, ALLOW_NETWORKS and DENY_NETWORKS accept comma-separated CIDRs. Deny wins. Only add controlled proxy hops that overwrite or append the actual peer. Forwarded IPs are evaluated from right to left. Keep Uvicorn proxy processing disabled. Configure a gateway and ingress for your topology before exposing any service publicly.
- To receive outbound events, configure WEBHOOK_MERCHANT_ID, WEBHOOK_URL (an operator-controlled HTTPS endpoint) and WEBHOOK_SECRET on both the API and worker. Without a destination, events remain RECORDED. Verify X-NexusPay-Signature with the SDK's separate webhookSecret against the raw request body and deduplicate event IDs. Delivery is at least once with five attempts and a manual retry option.

## Stripe Checkout in test mode

One designated merchant can use a Stripe test account. Configure STRIPE_MERCHANT_ID from the Developers page, STRIPE_SECRET_KEY with a test key, STRIPE_WEBHOOK_SECRET with the endpoint signing secret, and PUBLIC_ORIGIN for redirects. Use private environment settings, never chat or browser code. Restart the backend. Allow HTTPS access to api.stripe.com where needed.

Register POST /api/v1/stripe/events in Stripe test mode on an HTTPS endpoint or forward events via the Stripe CLI. Subscribe to checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, checkout.session.expired, charge.refunded, charge.dispute.created, charge.dispute.updated and charge.dispute.closed. The gateway verifies signatures and checks persisted checkout identity, amount and currency. A redirect never marks a payment captured. A canceled checkout can stay pending until Stripe expires the session. Issue hosted refunds and resolve disputes in Stripe Dashboard. Disputes are shown separately and do not model chargeback debits or Stripe fees.

## Breaking integration changes

- The server SDK now supports sandbox and stripe methods. Call orders.create, then payments.create with order_id, matching amount, currency and method. For Stripe, open checkout_url. Query the payment server-side after provider confirmation. Old JWT, raw card, tokenization, UPI, QR and simulated crypto flows are retired. Rebuild SDK clients. The old standalone checkout script is no longer served.
- Mobile helpers only open validated hosted checkout URLs. They never report successful payment. The WooCommerce example is disabled by default. Define NEXUSPAY_API as the HTTPS API base ending in /api/v1 and configure its private credentials to try test checkout. Orders remain pending. The local Node demo requires the SDK build and server-only NEXUS_ID, NEXUS_SECRET and optional NEXUS_API. Run npm ci and npm start from demo-store and use localhost:4001.
- For Kubernetes supply backend-secrets with DATABASE_URL and optional provider settings, postgres-secrets with POSTGRES_USER, POSTGRES_PASSWORD and POSTGRES_DB, and grafana-secrets with admin-password. Match database credentials to the volume. Rotate any credentials previously checked into repository history. Anonymous Grafana access is disabled. Configure HTTPS, ingress restrictions, external secrets, network policies and reviewed image pins before shared use.

## Verification

Use a disposable PostgreSQL database ending in _test and a dedicated Redis index for integration tests. From nexuspay-backend with those variables exported run `python -m pip install pytest` and `python -m pytest -q`. No Stripe credentials are needed. The provider request is mocked and local signature checks exercise the actual Stripe library. In nexuspay-frontend run `npm run lint && npm test && npm run build`. In nexuspay-sdk run `npm ci && npm run build && node smoke.mjs` with the local API listening on 4100. The smoke check creates a synthetic merchant and test records.

For a repeatable desktop and mobile smoke test install Python Playwright and Chromium with `python -m pip install playwright` and `python -m playwright install chromium`. Run `python nexuspay-frontend/smoke.py` against the local sandbox. WEB_PORT defaults to 3000. CHROMIUM_PATH can select an existing browser. The test creates a synthetic merchant, captures and refunds a sandbox payment, checks every dashboard route and signs out.

# NexusPay / Epay

A payment gateway in **test mode**: hosted checkout, payment links, invoices, refunds, disputes, payouts, risk rules, teams with roles, API keys and signed webhooks. React 19 and Three.js in front, Python 3.12 FastAPI and PostgreSQL behind.

No real money moves. Live Stripe keys are refused, and there is no field for a card number anywhere. See [what going live would take](docs/REVIEW.md#before-real-money).

| Folder | What it is |
|---|---|
| `nexuspay-frontend` | Website, dashboard and hosted checkout |
| `nexuspay-backend` | API, worker, database migrations, Kubernetes files |
| `nexuspay-sdk` | TypeScript server SDK |
| `demo-store` | A small shop that uses the SDK |
| `nexuspay-mobile-sdk`, `nexuspay-plugins` | Checkout helpers and a WooCommerce example |
| `docs/REVIEW.md` | What was reviewed, what changed, and how it compares with Razorpay and Stripe |

## Run it with Docker

```sh
test -f .env || (umask 077 && printf 'POSTGRES_PASSWORD=%s\nENCRYPTION_KEY=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env)
docker compose up --build --wait
```

Open http://localhost:3000 and create an account. Change `WEB_PORT` and `PUBLIC_ORIGIN` together if you need another port. The stack uses the subnet 172.30.87.0/24. If that collides with your network, change the frontend address and `TRUSTED_PROXIES`. `docker compose down` stops it and keeps the data.

If you already have an `.env` file, add an `ENCRYPTION_KEY` line to it.

## Run it without Docker

You need Python 3.12, Node 22.22 or newer, and an empty PostgreSQL database. Redis is optional. Without `REDIS_URL`, request limits are counted in PostgreSQL.

```sh
cd nexuspay-backend
python -m pip install -r requirements.txt
export DATABASE_URL=postgresql://localhost/nexuspay PUBLIC_ORIGIN=http://localhost:3000 TRUSTED_PROXIES=127.0.0.1/32
python -m uvicorn main:app --no-proxy-headers --port 4100
```

Run `python worker.py` in a second terminal with the same settings, and in a third:

```sh
cd nexuspay-frontend
npm ci && npm run dev -- --port 3000 --strictPort
```

## Deploy it on Vercel

`vercel.json` deploys the website and the API as one project, using [Vercel Services](https://vercel.com/docs/services) (beta).

1. Import the repository in Vercel. Leave the root directory as it is.
2. Add a PostgreSQL database, for example Neon from the Vercel Marketplace.
3. Set `DATABASE_URL`, `ENCRYPTION_KEY` and `CRON_SECRET` for Production. Create the two secrets with `openssl rand -hex 32`.
4. Redeploy. The tables are created the first time the API starts.

Until a database is connected the website works and the API answers 503. There is no worker process on Vercel. Webhooks go out right after each request, and a schedule calls `/api/internal/tick` every 15 minutes for renewals, expired holds and retries.

## Settings

| Name | Needed | What it does |
|---|---|---|
| `DATABASE_URL` or `POSTGRES_URL` | Yes | PostgreSQL. Pooled addresses are detected |
| `ENCRYPTION_KEY` | On any https address | 32 or more random characters. Encrypts two-step and webhook secrets. Changing it makes the stored ones unreadable |
| `PUBLIC_ORIGIN` | Outside Vercel | The exact address people use, such as `https://pay.example.com`. Passkeys belong to this address, so people must add new ones if it changes |
| `CRON_SECRET` | On Vercel | 16 or more characters. Protects the scheduled job |
| `REDIS_URL` | No | Faster request limits, shared between servers |
| `SMTP_URL`, `MAIL_FROM` | No | Sends password resets and email confirmations, for example `smtps://user:password@mail.example.com:465` |
| `TRUSTED_PROXIES` | Behind your own proxy | Networks whose `X-Forwarded-For` is believed |
| `ALLOW_NETWORKS`, `DENY_NETWORKS` | No | Limit who can call the API. Deny wins |
| `ADMIN_NETWORKS` | Recommended if you have operators | Only these networks, such as `203.0.113.7/32`, can use the operator page |
| `STRIPE_MERCHANT_ID`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | No | Lets one workspace use Stripe Checkout with a **test** key |
| `WEBHOOK_URL`, `WEBHOOK_MERCHANT_ID`, `WEBHOOK_SECRET` | No | Older single destination. Use the Webhooks page instead |

## Roles

A person can belong to several workspaces, with a different role in each.

| | Read payments | Sell and refund | Payouts, plans, audit log | API keys and webhooks | Team, risk, settings |
|---|---|---|---|---|---|
| Viewer | Yes | | | | |
| Support | Yes | Yes | | | |
| Finance | Yes | Yes | Yes | | |
| Developer | Yes | Yes | | Yes | |
| Admin | Yes | Yes | Yes | Yes | Yes |
| Owner | Yes | Yes | Yes | Yes | Yes, and can manage other owners |

`python manage.py promote you@example.com` lets an operator see and suspend workspaces. It cannot be granted from the website.

The operator page assumes that strangers know its address. Each of these holds without the others:

1. It does not exist for anyone the database does not name as an operator.
2. `ADMIN_NETWORKS` limits where it can be opened from.
3. The operator's account needs two-step sign-in.
4. The session must still be on the network it was opened on, so a stolen cookie is useless elsewhere.
5. Looking needs a password and code from the last 10 minutes.
6. One operator can suspend 5 workspaces an hour.
7. Every look, change and refusal goes into a log nobody can edit, and all operators get an email about each change if email is set up.

## Add payments to another website

The **Integrate** page in the dashboard has this code with your own links filled in, and the same for Node.js, Python and PHP.

```html
<script src="https://YOUR-GATEWAY/nexuspay.js"></script>
<button data-nexuspay="PAYMENT LINK" data-success="/thanks">Pay now</button>
```

Checkout opens in its own window, and your page hears the result at once through `data-success`, the `nexuspay:paid` event or `NexusPay.open(link, { onPaid })`. That message is for the customer's screen only. Ship after a webhook, or after your server reads the payment from the API.

## Use the API

Create a key on the API keys page and tick only the scopes it needs. Amounts are whole numbers of the smallest unit, such as paise or cents.

```sh
curl "$NEXUS_URL/api/v1/payment-links" \
  -H "Authorization: Bearer $NEXUS_KEY" \
  -H "Idempotency-Key: order-1042" \
  -H "Content-Type: application/json" \
  -d '{"title": "Handwoven stole", "amount": 250000, "currency": "INR"}'
```

Send the customer to the `url` in the answer. The full reference is at `/api/docs`.

- **Retries:** every write needs an `Idempotency-Key` of 8 to 128 characters. Send the same key and body again and you get the first answer back, not a second payment.
- **Holds:** payments are held first. Capture all or part within 7 days, or release them. A partial capture releases the rest.
- **Key rotation:** rolling a key keeps the old secret working for 24 hours.
- **Older integrations:** HTTP Basic with the workspace id and secret still works.

### Test payment methods

| `instrument` | What happens |
|---|---|
| `card_visa`, `card_mastercard`, `card_rupay` | Succeeds |
| `card_3ds` | Asks for a bank code. Use 123456 |
| `card_declined`, `card_insufficient_funds`, `card_expired` | Fails for that reason |
| `card_disputed` | Succeeds, then the customer disputes it |

UPI, netbanking and wallet methods are listed on the checkout page and in the API reference.

### Webhooks

Add an https address on the Webhooks page. Every delivery carries `NexusPay-Signature: t=<time>,v1=<signature>`. Check it before you trust the body:

```ts
import { constructEvent } from "nexuspay-sdk";

const event = constructEvent(rawBody, request.headers["nexuspay-signature"], secret);
if (event.type === "link.paid") ship(event.data.reference);
```

A failed delivery is tried 8 times over about a day. The same event can arrive twice, so skip an `id` you have handled. Redirects back to your site are not proof of payment. Only the webhook or the API is.

## Stripe in test mode

Set the three `STRIPE_` values, then register `POST /api/v1/stripe/events` in Stripe for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded` and the `charge.dispute` events. The gateway checks the signature, the amount and the currency before it marks anything as paid. Refund these payments and answer their disputes in the Stripe dashboard.

## Test it

```sh
cd nexuspay-backend && python -m pytest -q     # needs DATABASE_URL ending in _test
cd nexuspay-frontend && npm run lint && npm test && npm run build
cd nexuspay-sdk && npm run build && node smoke.mjs      # needs the API on port 4100
python nexuspay-frontend/smoke.py              # needs Playwright and the site on WEB_PORT
docker compose exec backend python reconcile.py         # compares the ledger with the payments
```

GitHub Actions runs all of these, plus dependency audits, on every push to `main`.

## Upgrading

Migrations run when the API starts and are applied once. Merchants from the previous version keep their sign-in, API secret, payments and balances, and become the owner of their workspace. Take a backup first.

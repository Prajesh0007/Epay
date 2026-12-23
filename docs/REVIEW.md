# Review of the gateway

What the December 2026 review found, what changed, and what is still missing.

## What was already good

Integer amounts, an append-only double-entry ledger, idempotent writes, an event outbox, Argon2id passwords, opaque HttpOnly sessions, verified Stripe events and refusal of live keys. These were kept.

## What changed

| Area | Before | Now |
|---|---|---|
| Accounts | One login per merchant, no roles | People, teams, invitations, 6 roles and an operator role |
| Sign-in | Password only | Passkeys, two-step codes with recovery codes, session list, remote sign-out, confirmed email, password reset, a two-step rule for whole teams, attempt limits, and a password check before sensitive actions |
| API access | One all-powerful secret | Many keys with scopes, expiry, last use and 24-hour rolling |
| Selling | Orders and payments | Payment links, itemised invoices, tax, discount codes, amounts the customer chooses, customers, plans and a hosted checkout page |
| Payments | Full capture only | Partial capture, release, bank code step, expiring holds, test cards, UPI, netbanking and wallets |
| Risk | None | Scoring, limits, block list, and review or block thresholds |
| Disputes | Shown only | Evidence, concede, and ledger entries for the money |
| Webhooks | One address set by the operator | Many per workspace, event filters, timestamped signatures, 8 tries, delivery log, replay |
| Records | Request log | Audit log of who did what, API request log, search, CSV export, reports |
| Database | One schema file | Versioned migrations, indexes for each list, checks on every state |
| Hosting | Docker and Kubernetes | Also Vercel, with a protected schedule in place of the worker |
| Design | Flat CSS drawings | Light glass panels over live 3D scenes of cards, terminals, coins and a vault on every page, a night look, phone layouts |

## Problems found and fixed

- A payment link counted as paid when the money was only on hold.
- Password reset answered more slowly for real accounts, which revealed who has one.
- The Kubernetes API host exposed internal metrics. It now serves `/api` only.
- Frosted panels were very slow on computers without a graphics processor. The blur now switches off there.
- The 3D scene froze the page for about 2 seconds on a first visit. It now runs in a worker and falls back to a drawing on devices without a graphics processor.
- 13 known vulnerabilities in the website's packages and 3 in the demo store's.

Webhook addresses are checked against private networks, and the checked address is the one connected to, so a merchant cannot use webhooks to reach internal systems.

## Compared with Razorpay and Stripe

The features below are close to what a developer meets first on both platforms. The last rows are why this cannot replace them.

| | NexusPay | Razorpay | Stripe |
|---|---|---|---|
| Hosted checkout, links, invoices | Yes | Yes | Yes |
| Idempotent API, signed webhooks, replay | Yes | Partly | Yes |
| Team roles, passkeys, two-step sign-in, audit log | Yes | Yes | Yes |
| Scoped API keys | Yes | Limited | Yes |
| Ledger you can inspect for each payment | Yes | Reports | Reports |
| Source code you own and can host | Yes | No | No |
| Fraud detection | Rules you set | Trained models | Trained models |
| Real cards, UPI and payouts | **No** | Yes | Yes |
| Licences, PCI DSS certification, bank contracts | **No** | Yes | Yes |
| Proven at large scale, 24-hour support | **No** | Yes | Yes |

## Not built yet

- No single sign-on (SAML or OpenID Connect).
- Tax is one rate for each link or invoice. There is no split into CGST and SGST and no tax return export.
- Each workspace uses four currencies and there is no conversion between them.
- Stripe test payments cannot be refunded from the dashboard.

## Before real money

Code alone does not make a payment company. Moving real money needs:

1. **Permission.** In India, a payment aggregator licence from the Reserve Bank of India. Most businesses instead connect to a licensed provider.
2. **PCI DSS.** An assessment for anyone who handles card data. Hosted fields from a licensed provider reduce this a great deal.
3. **A bank or processor** that accepts, settles and pays out the money.
4. **Customer checks** for merchants (KYC and anti-money-laundering).
5. **An independent penetration test**, a load test on your own hosting, backups you have restored, alerts, and someone on call.

The shortest route is to connect this product to a licensed provider's live API. That covers most of 1 to 4 and leaves you with 5.

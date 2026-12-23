-- A passkey replaces a password and a code together, so signing in with one counts as two steps.
CREATE TABLE passkeys(
 id bytea PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, name text NOT NULL,
 public_key bytea NOT NULL, sign_count bigint NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(), last_used timestamptz);
CREATE INDEX user_passkeys ON passkeys(user_id);
-- The answer to a challenge deletes it, so an answer cannot be replayed.
CREATE TABLE challenges(
 id text PRIMARY KEY, user_id uuid REFERENCES users, challenge bytea NOT NULL,
 expires timestamptz NOT NULL DEFAULT now()+interval '5 minutes');
ALTER TABLE sessions ADD COLUMN strong boolean NOT NULL DEFAULT false;
ALTER TABLE merchants ADD COLUMN require_two_step boolean NOT NULL DEFAULT false;

ALTER TABLE users ADD COLUMN email_confirmed_at timestamptz;
CREATE TABLE email_confirmations(
 token text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, expires timestamptz NOT NULL);

-- A coupon takes off a percentage, or a fixed amount in one currency.
CREATE TABLE coupons(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid NOT NULL REFERENCES merchants,
 code text NOT NULL CHECK(code ~ '^[A-Z0-9-]{3,24}$'),
 percent int CHECK(percent BETWEEN 1 AND 99),
 amount bigint CHECK(amount>0), currency text CHECK(currency IN ('USD','INR','EUR','GBP')),
 min_amount bigint NOT NULL DEFAULT 0 CHECK(min_amount>=0),
 max_uses int CHECK(max_uses>0), uses int NOT NULL DEFAULT 0 CHECK(uses>=0),
 expires timestamptz, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(merchant,code), UNIQUE(id,merchant),
 CHECK((percent IS NULL)<>(amount IS NULL)), CHECK((amount IS NULL)=(currency IS NULL)),
 CHECK(max_uses IS NULL OR uses<=max_uses));

-- "amount" stays the full price including tax. It is only a suggestion when the payer may choose.
ALTER TABLE links
 ADD COLUMN subtotal bigint, ADD COLUMN tax bigint NOT NULL DEFAULT 0 CHECK(tax>=0),
 ADD COLUMN tax_rate int NOT NULL DEFAULT 0 CHECK(tax_rate BETWEEN 0 AND 5000),
 ADD COLUMN open_amount boolean NOT NULL DEFAULT false,
 ADD COLUMN min_amount bigint CHECK(min_amount>=100),
 ADD COLUMN allow_codes boolean NOT NULL DEFAULT false;
UPDATE links SET subtotal=amount;
ALTER TABLE links ALTER COLUMN subtotal SET NOT NULL,
 ADD CONSTRAINT links_total CHECK(amount=subtotal+tax),
 ADD CONSTRAINT links_open CHECK(NOT open_amount OR (tax_rate=0 AND NOT allow_codes));
ALTER TABLE payments
 ADD COLUMN discount bigint NOT NULL DEFAULT 0 CHECK(discount>=0),
 ADD COLUMN tax bigint NOT NULL DEFAULT 0 CHECK(tax>=0),
 ADD COLUMN coupon_id uuid, ADD FOREIGN KEY(coupon_id,merchant) REFERENCES coupons(id,merchant);

-- What a merchant's own server asked for. Bodies, addresses and secrets are never kept.
CREATE TABLE api_requests(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, merchant uuid NOT NULL REFERENCES merchants,
 api_key text NOT NULL, method text NOT NULL, path text NOT NULL, status int NOT NULL, took_ms int NOT NULL,
 request_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX recent_api_requests ON api_requests(merchant,id DESC);
CREATE INDEX api_request_age ON api_requests(created_at);

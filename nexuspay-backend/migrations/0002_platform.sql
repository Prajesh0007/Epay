-- People are now separate from merchants, so one account can hold a team with roles.
CREATE TABLE users(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email text UNIQUE NOT NULL CHECK(email=lower(email)),
 name text NOT NULL DEFAULT '',
 password_hash text NOT NULL,
 password_changed_at timestamptz NOT NULL DEFAULT now(),
 totp_secret text, totp_enabled boolean NOT NULL DEFAULT false,
 totp_step bigint NOT NULL DEFAULT 0, recovery text[] NOT NULL DEFAULT '{}',
 platform_admin boolean NOT NULL DEFAULT false,
 disabled boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(NOT totp_enabled OR totp_secret IS NOT NULL));
CREATE TABLE members(
 merchant uuid NOT NULL REFERENCES merchants, user_id uuid NOT NULL REFERENCES users,
 role text NOT NULL CHECK(role IN ('owner','admin','developer','finance','support','viewer')),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(merchant,user_id));
CREATE INDEX member_workspaces ON members(user_id);

-- Each existing merchant login becomes the owner of its own workspace.
INSERT INTO users(id,email,name,password_hash) SELECT id,lower(email),business_name,password_hash FROM merchants;
INSERT INTO members(merchant,user_id,role) SELECT id,id,'owner' FROM merchants;
ALTER TABLE merchants DROP COLUMN password_hash;
ALTER TABLE merchants
 ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN support_email text,
 ADD COLUMN brand_color text NOT NULL DEFAULT '#1B3BFF' CHECK(brand_color ~ '^#[0-9A-Fa-f]{6}$'),
 ADD COLUMN auto_capture boolean NOT NULL DEFAULT true;

ALTER TABLE sessions
 ADD COLUMN id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 ADD COLUMN user_id uuid REFERENCES users,
 ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN last_seen timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN sudo_until timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN ip text NOT NULL DEFAULT '', ADD COLUMN agent text NOT NULL DEFAULT '';
UPDATE sessions SET user_id=merchant;
ALTER TABLE sessions ALTER COLUMN user_id SET NOT NULL;
CREATE INDEX user_sessions ON sessions(user_id);

CREATE TABLE invitations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid NOT NULL REFERENCES merchants,
 email text NOT NULL, role text NOT NULL CHECK(role IN ('admin','developer','finance','support','viewer')),
 token text UNIQUE NOT NULL, invited_by uuid NOT NULL REFERENCES users,
 expires timestamptz NOT NULL, accepted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX open_invitation ON invitations(merchant,email) WHERE accepted_at IS NULL;
CREATE TABLE password_resets(
 token text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, expires timestamptz NOT NULL);

CREATE TABLE api_keys(
 id text PRIMARY KEY, merchant uuid NOT NULL REFERENCES merchants, name text NOT NULL,
 secret text UNIQUE NOT NULL, hint text NOT NULL, scopes text[] NOT NULL CHECK(cardinality(scopes)>0),
 previous text UNIQUE, previous_until timestamptz,
 created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
 last_used timestamptz, expires timestamptz, revoked_at timestamptz);
CREATE INDEX merchant_keys ON api_keys(merchant);

CREATE TABLE audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, merchant uuid NOT NULL REFERENCES merchants,
 user_id uuid REFERENCES users, api_key text, action text NOT NULL, target text NOT NULL DEFAULT '',
 detail jsonb NOT NULL DEFAULT '{}', ip text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX recent_audit ON audit(merchant,id DESC);

CREATE TABLE customers(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid NOT NULL REFERENCES merchants,
 name text NOT NULL, email text NOT NULL CHECK(email=lower(email)), phone text,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(merchant,email), UNIQUE(id,merchant));

-- A payment link and an invoice are both hosted checkouts. An invoice adds items and a due date.
CREATE TABLE links(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid NOT NULL REFERENCES merchants,
 kind text NOT NULL DEFAULT 'link' CHECK(kind IN ('link','invoice')),
 slug text UNIQUE NOT NULL, title text NOT NULL, description text NOT NULL DEFAULT '',
 amount bigint NOT NULL CHECK(amount BETWEEN 100 AND 99999999),
 currency text NOT NULL CHECK(currency IN ('USD','INR','EUR','GBP')),
 items jsonb NOT NULL DEFAULT '[]', reference text, return_url text,
 customer_id uuid, plan_id uuid REFERENCES plans, reusable boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','HELD','PAID','CANCELED','EXPIRED')),
 payments_count int NOT NULL DEFAULT 0, due timestamptz, expires timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,merchant) REFERENCES customers(id,merchant));
CREATE INDEX recent_links ON links(merchant,kind,created_at DESC);
CREATE INDEX expiring_links ON links(expires) WHERE status='ACTIVE';

ALTER TABLE payments
 ADD COLUMN captured bigint NOT NULL DEFAULT 0,
 ADD COLUMN customer_id uuid, ADD COLUMN link_id uuid REFERENCES links,
 ADD COLUMN instrument jsonb, ADD COLUMN decline_code text,
 ADD COLUMN payer_email text, ADD COLUMN description text,
 ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}',
 ADD COLUMN risk_score int NOT NULL DEFAULT 0 CHECK(risk_score BETWEEN 0 AND 100),
 ADD COLUMN risk_reasons text[] NOT NULL DEFAULT '{}',
 ADD COLUMN authorization_expires timestamptz;
UPDATE payments SET captured=amount WHERE captured_at IS NOT NULL;
ALTER TABLE payments DROP CONSTRAINT payments_status_check;
ALTER TABLE payments
 ADD CONSTRAINT payments_status_check CHECK(status IN
  ('PENDING','REQUIRES_ACTION','AUTHORIZED','CAPTURED','PARTIAL','REFUNDED','FAILED','VOIDED')),
 ADD CONSTRAINT payments_captured_check CHECK(captured BETWEEN 0 AND amount),
 ADD CONSTRAINT payments_refund_limit CHECK(refunded<=captured),
 ADD CONSTRAINT payments_capture_pair CHECK((captured>0)=(captured_at IS NOT NULL)),
 ADD FOREIGN KEY(customer_id,merchant) REFERENCES customers(id,merchant);
CREATE INDEX payment_status ON payments(merchant,status,created_at DESC);
CREATE INDEX payment_link ON payments(link_id) WHERE link_id IS NOT NULL;
CREATE INDEX payment_payer ON payments(merchant,payer_email,created_at DESC) WHERE payer_email IS NOT NULL;
CREATE INDEX payment_holds ON payments(authorization_expires) WHERE status IN ('AUTHORIZED','REQUIRES_ACTION');
-- Checkout secrets and network fingerprints stay out of payment responses.
CREATE TABLE attempts(
 payment_id uuid PRIMARY KEY REFERENCES payments, merchant uuid NOT NULL REFERENCES merchants,
 client text NOT NULL, network text NOT NULL, tries int NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX attempt_network ON attempts(merchant,network,created_at DESC);
ALTER TABLE refunds ADD COLUMN reason text NOT NULL DEFAULT 'requested_by_customer';

ALTER TABLE disputes
 ADD COLUMN ref uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 ADD COLUMN origin text NOT NULL DEFAULT 'stripe' CHECK(origin IN ('stripe','sandbox')),
 ADD COLUMN evidence jsonb, ADD COLUMN evidence_due timestamptz;
CREATE INDEX payment_disputes ON disputes(payment_id);

ALTER TABLE ledger DROP CONSTRAINT ledger_kind_check;
ALTER TABLE ledger
 ADD CONSTRAINT ledger_kind_check CHECK(kind IN ('capture','refund','settlement','dispute','dispute_reversal')),
 ADD COLUMN payment_id uuid REFERENCES payments;
UPDATE ledger SET payment_id=source WHERE kind='capture';
UPDATE ledger l SET payment_id=r.payment_id FROM refunds r WHERE l.kind='refund' AND l.source=r.id;
ALTER TABLE ledger ADD CONSTRAINT ledger_payment CHECK((kind='settlement')=(payment_id IS NULL));
CREATE INDEX ledger_payments ON ledger(payment_id);

-- Money and audit history can be added to, never rewritten.
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE='insufficient_privilege'; END $$;
CREATE TRIGGER ledger_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON ledger FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

CREATE TABLE risk_settings(
 merchant uuid PRIMARY KEY REFERENCES merchants,
 review_at int NOT NULL DEFAULT 60 CHECK(review_at BETWEEN 1 AND 100),
 block_at int NOT NULL DEFAULT 90 CHECK(block_at BETWEEN 1 AND 100),
 hourly_attempts int NOT NULL DEFAULT 10 CHECK(hourly_attempts BETWEEN 1 AND 1000),
 large_amount bigint NOT NULL DEFAULT 5000000 CHECK(large_amount>=100),
 blocklist text[] NOT NULL DEFAULT '{}', CHECK(review_at<=block_at));

CREATE TABLE endpoints(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid NOT NULL REFERENCES merchants,
 url text NOT NULL, secret text NOT NULL, events text[] NOT NULL DEFAULT '{}',
 enabled boolean NOT NULL DEFAULT true, failures int NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX merchant_endpoints ON endpoints(merchant);
CREATE TABLE deliveries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES events, endpoint_id uuid NOT NULL REFERENCES endpoints ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','DELIVERED','FAILED')),
 attempts int NOT NULL DEFAULT 0, due timestamptz NOT NULL DEFAULT now(),
 code int, error text, took_ms int, updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(event_id,endpoint_id));
CREATE INDEX delivery_queue ON deliveries(due) WHERE status='PENDING';
CREATE INDEX endpoint_deliveries ON deliveries(endpoint_id,updated_at DESC);

ALTER TABLE plans ADD COLUMN customer_id uuid,
 ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN anchor timestamptz, ADD COLUMN cycle int NOT NULL DEFAULT 0,
 ADD FOREIGN KEY(customer_id,merchant) REFERENCES customers(id,merchant);
UPDATE plans SET anchor=due;
ALTER TABLE plans ALTER COLUMN anchor SET NOT NULL;
ALTER TABLE requests ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX request_age ON requests(created_at);
-- Shared rate-limit counters for deployments without Redis.
CREATE UNLOGGED TABLE counters(key text PRIMARY KEY, n int NOT NULL, resets timestamptz NOT NULL);

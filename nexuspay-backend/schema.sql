-- Executed inside an advisory-locked transaction. Old public.* tables are untouched.
CREATE SCHEMA IF NOT EXISTS gateway;
SET LOCAL search_path=gateway;
CREATE TABLE IF NOT EXISTS merchants(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL,
 business_name text NOT NULL, password_hash text NOT NULL, api_hash text UNIQUE,
 suspended boolean NOT NULL DEFAULT false);
CREATE TABLE IF NOT EXISTS sessions(
 token text PRIMARY KEY, merchant uuid REFERENCES merchants NOT NULL, expires timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS orders(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid REFERENCES merchants NOT NULL,
 amount bigint NOT NULL CHECK(amount BETWEEN 100 AND 99999999),
 currency text NOT NULL CHECK(currency IN ('USD','INR','EUR','GBP')),
 receipt_id text, created_at timestamptz DEFAULT now(),
 UNIQUE(id,merchant,amount,currency));
CREATE INDEX IF NOT EXISTS recent_orders ON orders(merchant,created_at DESC);
CREATE TABLE IF NOT EXISTS payments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid NOT NULL,
 order_id uuid NOT NULL REFERENCES orders UNIQUE, amount bigint NOT NULL, currency text NOT NULL,
 FOREIGN KEY(order_id,merchant,amount,currency) REFERENCES orders(id,merchant,amount,currency),
 method text NOT NULL CHECK(method IN ('sandbox','stripe')),
 status text NOT NULL CHECK(status IN ('PENDING','AUTHORIZED','CAPTURED','REFUNDED','PARTIAL','FAILED')),
 refunded bigint DEFAULT 0 CHECK(refunded BETWEEN 0 AND amount) NOT NULL,
 provider_id text UNIQUE, intent text UNIQUE, created_at timestamptz DEFAULT now(), captured_at timestamptz,
 UNIQUE(id,merchant,currency));
CREATE INDEX IF NOT EXISTS recent_payments ON payments(merchant,created_at DESC);
CREATE TABLE IF NOT EXISTS refunds(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payment_id uuid NOT NULL REFERENCES payments,
 amount bigint NOT NULL CHECK(amount>0), created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS payment_refunds ON refunds(payment_id);
CREATE TABLE IF NOT EXISTS settlements(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid REFERENCES merchants NOT NULL,
 currency text NOT NULL, amount bigint NOT NULL CHECK(amount>0), created_at timestamptz DEFAULT now(),
 UNIQUE(id,merchant,currency));
CREATE TABLE IF NOT EXISTS settlement_payments(
 payment_id uuid PRIMARY KEY, settlement_id uuid NOT NULL, merchant uuid NOT NULL, currency text NOT NULL,
 FOREIGN KEY(payment_id,merchant,currency) REFERENCES payments(id,merchant,currency),
 FOREIGN KEY(settlement_id,merchant,currency) REFERENCES settlements(id,merchant,currency));
CREATE TABLE IF NOT EXISTS ledger(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, merchant uuid NOT NULL REFERENCES merchants,
 currency text NOT NULL, delta bigint NOT NULL CHECK(delta<>0),
 kind text NOT NULL CHECK(kind IN ('capture','refund','settlement')), source uuid NOT NULL,
 created_at timestamptz DEFAULT now(), UNIQUE(kind,source));
CREATE INDEX IF NOT EXISTS merchant_balance ON ledger(merchant,currency) INCLUDE(delta);
CREATE TABLE IF NOT EXISTS requests(
 merchant uuid REFERENCES merchants, key text, fingerprint text NOT NULL, result jsonb NOT NULL,
 PRIMARY KEY(merchant,key));
CREATE TABLE IF NOT EXISTS events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid REFERENCES merchants NOT NULL,
 kind text NOT NULL, payload jsonb NOT NULL, created_at timestamptz DEFAULT now(),
 status text NOT NULL DEFAULT 'RECORDED', attempts int DEFAULT 0, due timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS event_dispatch ON events(due) WHERE status='PENDING';
CREATE INDEX IF NOT EXISTS recent_events ON events(merchant,created_at DESC);
CREATE TABLE IF NOT EXISTS plans(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), merchant uuid REFERENCES merchants NOT NULL, plan_name text NOT NULL,
 amount bigint NOT NULL CHECK(amount>0), currency text NOT NULL, period text NOT NULL,
 status text DEFAULT 'ACTIVE', due timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS disputes(
 id text PRIMARY KEY, payment_id uuid NOT NULL REFERENCES payments, amount bigint NOT NULL CHECK(amount>0),
 currency text NOT NULL, status text NOT NULL, reason text NOT NULL, updated bigint NOT NULL,
 created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS due_plans ON plans(due) WHERE status='ACTIVE';
CREATE INDEX IF NOT EXISTS due_settlement ON payments(merchant,captured_at) WHERE method='sandbox' AND status IN ('CAPTURED','PARTIAL');

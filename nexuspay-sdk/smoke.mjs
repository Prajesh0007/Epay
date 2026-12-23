// Local integration check. Run with the Python gateway listening on loopback.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import sdk from "./dist/index.js";
const { NexusPay, constructEvent } = sdk;
const url = "http://127.0.0.1:4100/api/v1";
let cookie = "";
async function post(path, body) {
  const response = await fetch(url + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Nexus-Request": "1",
      "Idempotency-Key": randomUUID(),
      cookie,
    },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, 200, path + " " + (await response.clone().text()));
  cookie = response.headers.get("set-cookie")?.split(";")[0] || cookie;
  return (await response.json()).data;
}
const login = { email: randomUUID() + "@example.org", password: randomUUID() };
await post("/merchants/signup", { ...login, business_name: "SDK Example" });
const issue = (scopes) => post("/api-keys", { name: "SDK", scopes, expires: null });
const key = await issue([
  "payments:read",
  "payments:write",
  "refunds:write",
  "customers:read",
  "customers:write",
  "links:read",
  "links:write",
  "disputes:read",
]);
const gateway = new NexusPay({
  apiKey: key.secret,
  baseUrl: "http://127.0.0.1:4100",
});

// Tax is added on top of the price.
const taxed = await gateway.paymentLinks.create({ title: "Stole", amount: 10000, currency: "INR", tax_rate: 1800 });
assert.deepEqual([taxed.subtotal, taxed.tax, taxed.amount], [10000, 1800, 11800]);

// Authorize, capture and refund.
const price = { amount: 500, currency: "EUR" };
const start = async (extra = {}) => {
  const order = await gateway.orders.create(price);
  return { ...price, order_id: order.id, method: "sandbox", ...extra };
};
const pay = await start();
const retry = randomUUID();
const p = await gateway.payments.create(pay, retry);
assert.equal(p.id, (await gateway.payments.create(pay, retry)).id);
assert.equal((await gateway.payments.capture(p.id)).status, "CAPTURED");
await gateway.payments.refund(p.id, { amount: 200, reason: "duplicate" });
await gateway.payments.refund(p.id);
assert.equal((await gateway.payments.fetch(p.id)).status, "REFUNDED");
assert.equal((await gateway.payments.fetchRefunds(p.id)).length, 2);
assert.equal((await gateway.orders.fetch(pay.order_id)).status, "REFUNDED");

assert.equal((await gateway.orders.list()).items[0].id, pay.order_id);
assert.equal((await gateway.payments.list({ limit: 5 })).items[0].id, p.id);

// Release a hold, and see a dispute.
const held = await gateway.payments.create(await start());
assert.equal((await gateway.payments.void(held.id)).status, "VOIDED");
const risky = { instrument: "card_disputed", capture: "automatic" };
await gateway.payments.create(await start(risky));
assert.equal((await gateway.disputes.list())[0].amount, price.amount);

// Customers, links and invoices.
const customer = await gateway.customers.save({
  name: "Asha",
  email: "asha@example.org",
});
assert.equal((await gateway.customers.list({ q: "asha" })).items[0].id, customer.id);
const link = await gateway.paymentLinks.create({ title: "Stole", ...price });
assert.match(link.url, /\/pay\/[\w-]{20,}$/);
assert.equal((await gateway.paymentLinks.fetch(link.id)).url, link.url);
assert.equal((await gateway.paymentLinks.cancel(link.id)).status, "CANCELED");
const bill = await gateway.invoices.create({
  title: "Bill",
  currency: "INR",
  customer_id: customer.id,
  items: [{ name: "Shirt", quantity: 2, unit_amount: 45000 }],
});
assert.equal(bill.amount, 90000);

// A refusal says why, and is not retried.
await assert.rejects(gateway.paymentLinks.cancel(link.id), (error) => {
  assert.equal(error.statusCode, 409);
  assert.match(error.requestId, /^req_/);
  return true;
});
const reader = new NexusPay({ apiKey: (await issue(["payments:read"])).secret });
await assert.rejects(reader.orders.create(price), { statusCode: 403 });
assert.throws(() => new NexusPay({ apiKey: "x", baseUrl: "http://pay.example" }));

// Webhook signatures.
const body = JSON.stringify({ id: "1", type: "link.paid", data: {} });
const seal = (at, secret = "whsec") =>
  `t=${at},v1=` + createHmac("sha256", secret).update(`${at}.${body}`).digest("hex");
const now = Math.floor(Date.now() / 1000);
assert.equal(constructEvent(body, seal(now), "whsec").type, "link.paid");
assert.equal(constructEvent(Buffer.from(body), seal(now), "whsec").id, "1");
for (const bad of [seal(now - 900), seal(now, "other"), "", undefined])
  assert.throws(() => constructEvent(body, bad, "whsec"), { name: "SignatureError" });
assert.throws(() => constructEvent(body + " ", seal(now), "whsec"));

await post("/merchants/logout", {});
console.log("SDK payments, links, disputes and webhook checks passed");

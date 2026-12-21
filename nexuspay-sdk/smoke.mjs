// Local integration check. Run with the Python gateway listening on loopback.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sdk from "./dist/index.js";
const url = "http://127.0.0.1:4100/api/v1";
let cookie = "";
async function post(path, body) {
  const response = await fetch(url + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Nexus-Request": "1",
      cookie,
    },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, 200, path);
  cookie = response.headers.get("set-cookie")?.split(";")[0] || cookie;
  return (await response.json()).data;
}
const login = { email: randomUUID() + "@example.org", password: randomUUID() };
await post("/merchants/signup", { ...login, business_name: "SDK Example" });
const key = await post("/merchants/api-key/regenerate", login);
const gateway = new sdk.default({
  keyId: key.api_key,
  keySecret: key.api_secret,
});
const price = { amount: 500, currency: "EUR" };
const order = await gateway.orders.create(price);
const pay = { ...price, order_id: order.id, method: "sandbox" };
const retry = randomUUID();
const p = await gateway.payments.create(pay, retry);
assert.equal(p.id, (await gateway.payments.create(pay, retry)).id);
assert.equal((await gateway.payments.capture(p.id)).status, "CAPTURED");
await gateway.payments.refund(p.id, { amount: 200 });
await gateway.payments.refund(p.id);
assert.equal((await gateway.payments.fetch(p.id)).status, "REFUNDED");
assert.equal((await gateway.payments.fetchRefunds(p.id)).length, 2);
assert.equal((await gateway.orders.fetch(order.id)).status, "REFUNDED");
await post("/merchants/logout", {});
console.log("SDK payment and refund smoke test passed");

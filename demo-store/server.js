// Local-only server-side SDK example. Never ship merchant credentials to a browser.
const express = require("express");
const { default: NexusPay } = require("nexuspay-sdk");
const app = express();
app.use(express.static("public"));
app.use(express.json({ limit: "2kb" }));
app.post("/checkout", async (req, res) => {
  if (
    req.headers.origin !== "http://localhost:4001" ||
    !req.is("application/json")
  )
    return res.sendStatus(403);
  const {
    NEXUS_ID: keyId,
    NEXUS_SECRET: keySecret,
    NEXUS_API: baseUrl,
  } = process.env;
  if (!keyId || !keySecret)
    return res
      .status(503)
      .json({ error: "Set NEXUS_ID and NEXUS_SECRET on the demo server." });
  const { cart, attempt } = req.body;
  if (
    !Number.isInteger(cart) ||
    cart < 1 ||
    cart > 5 ||
    !/^[-0-9a-f]{36}$/.test(attempt)
  )
    return res.sendStatus(400);
  try {
    const api = new NexusPay({ keyId, keySecret, baseUrl });
    const price = { amount: 12900 * cart, currency: "USD" };
    const order = await api.orders.create(price, attempt + "-order");
    const payment = await api.payments.create(
      { ...price, order_id: order.id, method: "stripe" },
      attempt + "-pay",
    );
    res.json({ url: payment.checkout_url });
  } catch {
    res
      .status(502)
      .json({
        error: "Checkout unavailable. Check Stripe test configuration.",
      });
  }
});
app.listen(4001, "127.0.0.1");

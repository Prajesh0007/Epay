// Local-only server-side SDK example. Never ship an API key to a browser.
const express = require("express");
const { NexusPay } = require("nexuspay-sdk");
const app = express();
app.use(express.static("public"));
app.use(express.json({ limit: "2kb" }));
app.post("/checkout", async (req, res) => {
  if (
    req.headers.origin !== "http://localhost:4001" ||
    !req.is("application/json")
  )
    return res.sendStatus(403);
  const { NEXUS_KEY: apiKey, NEXUS_URL: baseUrl } = process.env;
  if (!apiKey)
    return res
      .status(503)
      .json({ error: "Set NEXUS_KEY on the demo server. It needs links:write." });
  const { cart, attempt } = req.body ?? {};
  if (
    !Number.isInteger(cart) ||
    cart < 1 ||
    cart > 5 ||
    !/^[-0-9a-f]{36}$/.test(attempt)
  )
    return res.sendStatus(400);
  try {
    const nexus = new NexusPay({ apiKey, baseUrl });
    const link = await nexus.paymentLinks.create(
      {
        title: "Acme Pro Sneakers",
        currency: "USD",
        items: [{ name: "Pair of sneakers", quantity: cart, unit_amount: 12900 }],
        reference: attempt,
      },
      attempt,
    );
    res.json({ url: link.url });
  } catch (error) {
    console.error(error.message, error.requestId ?? "");
    res.status(502).json({ error: "Checkout is unavailable right now." });
  }
});
app.listen(4001, "127.0.0.1");

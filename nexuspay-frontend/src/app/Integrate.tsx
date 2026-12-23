import { useEffect, useState } from "react";
import { Check, Code, CreditCard, KeyRound, Landmark, Link2, MousePointerClick, ReceiptText, Server, ShoppingCart, Smartphone, Webhook, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { api, money, useLoad, type Page, type PayLink } from "../lib/api";
import { Tabs } from "../pages/Landing";
import { Button, CopyText, Empty, Load, Notice, Select } from "../ui/kit";
import { Glyph, Journey } from "../ui/pictures";
import { Head } from "./Shell";

type Paid = { payment_id: string; status: string };
declare global {
  interface Window {
    NexusPay?: { open: (link: string, on?: { onPaid?: (p: Paid) => void }) => Promise<void> };
  }
}

const site = location.origin;
const button = (url: string) => `<script src="${site}/nexuspay.js"></script>

<button data-nexuspay="${url}"
        data-success="/thanks">
  Pay now
</button>`;

const BROWSER = `<script src="${site}/nexuspay.js"></script>
<button id="pay">Pay now</button>

<script>
  document.getElementById("pay").onclick = () => {
    // Your own server makes the link, so nobody can change the price.
    const link = fetch("/checkout", { method: "POST" })
      .then((r) => r.json())
      .then((r) => r.url);

    NexusPay.open(link, {
      onPaid: (p) => (location.href = "/thanks?payment=" + p.payment_id),
    });
  };
</script>`;

const SERVER: Record<string, string> = {
  "Node.js": `// npm install express
const app = require("express")();

app.post("/checkout", async (req, res) => {
  const answer = await fetch("${site}/api/v1/payment-links", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.NEXUS_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": "order-1042", // your own order number
    },
    body: JSON.stringify({
      title: "Order 1042",
      amount: 129900, // paise, so this is 1,299.00
      currency: "INR",
      reference: "1042",
    }),
  });
  const { data } = await answer.json();
  res.json({ url: data.url });
});

app.listen(3000);`,
  Python: `# pip install flask requests
import os, requests
from flask import Flask

app = Flask(__name__)

@app.post("/checkout")
def checkout():
    answer = requests.post(
        "${site}/api/v1/payment-links",
        headers={
            "Authorization": "Bearer " + os.environ["NEXUS_KEY"],
            "Idempotency-Key": "order-1042",  # your own order number
        },
        json={
            "title": "Order 1042",
            "amount": 129900,  # paise, so this is 1,299.00
            "currency": "INR",
            "reference": "1042",
        },
        timeout=10,
    )
    answer.raise_for_status()
    return {"url": answer.json()["data"]["url"]}`,
  PHP: `<?php // checkout.php
$request = curl_init("${site}/api/v1/payment-links");
curl_setopt_array($request, [
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => [
    "Authorization: Bearer " . getenv("NEXUS_KEY"),
    "Content-Type: application/json",
    "Idempotency-Key: order-1042", // your own order number
  ],
  CURLOPT_POSTFIELDS => json_encode([
    "title" => "Order 1042",
    "amount" => 129900, // paise, so this is 1,299.00
    "currency" => "INR",
    "reference" => "1042",
  ]),
]);
$answer = json_decode(curl_exec($request), true);
header("Content-Type: application/json");
echo json_encode(["url" => $answer["data"]["url"]]);`,
};

const HOOK: Record<string, string> = {
  "Node.js": `const { createHmac, timingSafeEqual } = require("crypto");

app.post("/nexus", express.raw({ type: "*/*" }), (req, res) => {
  const [, at, sent] = /^t=(\\d+),v1=([a-f0-9]{64})$/
    .exec(req.headers["nexuspay-signature"]) ?? [];
  const mine = createHmac("sha256", process.env.NEXUS_WEBHOOK_SECRET)
    .update(at + "." + req.body).digest();
  if (!sent || !timingSafeEqual(mine, Buffer.from(sent, "hex"))
      || Math.abs(Date.now() / 1000 - at) > 300)
    return res.sendStatus(400);

  const event = JSON.parse(req.body);
  if (event.type === "link.paid") ship(event.data.reference);
  res.sendStatus(200);
});`,
  Python: `import hashlib, hmac, os, re, time
from flask import request

@app.post("/nexus")
def nexus():
    found = re.fullmatch(r"t=(\\d+),v1=([a-f0-9]{64})",
                         request.headers.get("NexusPay-Signature", ""))
    if not found:
        return "", 400
    at, sent = found.groups()
    mine = hmac.new(os.environ["NEXUS_WEBHOOK_SECRET"].encode(),
                    at.encode() + b"." + request.data, hashlib.sha256)
    if (not hmac.compare_digest(mine.hexdigest(), sent)
            or abs(time.time() - int(at)) > 300):
        return "", 400

    event = request.get_json()
    if event["type"] == "link.paid":
        ship(event["data"]["reference"])
    return "", 200`,
};

function Sample({ id, samples }: { id: string; samples: Record<string, string> }) {
  const names = Object.keys(samples);
  const [tab, setTab] = useState(0);
  return (
    <div className="code">
      {names.length > 1 && <Tabs label="Language" id={id} names={names} pick={tab} onPick={setTab} />}
      <pre id={id} tabIndex={0} {...(names.length > 1 && { role: "tabpanel", "aria-labelledby": `${id}-${tab}` })}>
        {samples[names[tab]]}
      </pre>
      <CopyText value={samples[names[tab]]} label="Copy code" />
    </div>
  );
}

const TRY: [icon: LucideIcon, name: string, what: string][] = [
  [Smartphone, "UPI success", "Paid at once"],
  [Smartphone, "UPI failure", "Declined in the app"],
  [Landmark, "Nexus Test Bank", "Asks for code 123456"],
  [CreditCard, "Visa 0002", "Card declined"],
];

export default function Integrate() {
  const load = useLoad<Page<PayLink>>("payment-links?state=open");
  const [picked, setPicked] = useState("");
  const [paid, setPaid] = useState<Paid | null>(null);
  const [real, setReal] = useState("");
  useEffect(() => {
    if (window.NexusPay) return;
    const script = document.createElement("script");
    script.src = "/nexuspay.js";
    document.head.append(script);
  }, []);
  return (
    <>
      <Head title="Integrate" object="terminal" about="Take payments on any website. Start with the button, and add your server when prices change for each order.">
        <div className="row">
          <Link className="btn primary" to="/developer">
            <KeyRound size={18} aria-hidden="true" />
            Get an API key
          </Link>
          <a className="btn plain" href="/api/docs">
            API reference
          </a>
        </div>
      </Head>
      <section className="sheet">
        <Journey
          stops={[
            { icon: ShoppingCart, name: "Customer clicks Pay", done: true },
            { icon: Server, name: "Your server makes a link", done: true },
            { icon: MousePointerClick, name: "Checkout opens", done: true },
            { icon: Check, name: "Your page hears at once", done: true, tone: "good" },
            { icon: Webhook, name: "Your server gets proof", done: true },
          ]}
        />
      </section>
      <section className="sheet">
        <div className="person">
          <Glyph icon={Code} size={56} />
          <h2>Paste a pay button</h2>
        </div>
        <Load from={load}>
          {({ items }) => {
            const link = items.find((l) => l.id === picked) ?? items[0];
            if (!link)
              return (
                <Empty title="Make a payment link first">
                  <Link className="btn primary" to="/links">
                    <Link2 size={18} aria-hidden="true" />
                    Payment links
                  </Link>
                </Empty>
              );
            return (
              <div className="stack">
                <Select
                  label="What are you selling?"
                  value={link.id}
                  onChange={(e) => setPicked(e.target.value)}
                  options={items.map((l) => [l.id, `${l.title}, ${l.open_amount ? "any amount" : money(l.amount, l.currency)}`] as [string, string])}
                />
                <Sample id="button" samples={{ HTML: button(link.url) }} />
                <div className="row">
                  <Button
                    tone="primary"
                    onClick={() => {
                      setPaid(null);
                      setReal("");
                      window.NexusPay?.open(link.url, {
                        onPaid: (p) => {
                          setPaid(p);
                          api<{ status: string }>("payments/" + p.payment_id).then((x) => setReal(x.status), () => setReal(""));
                        },
                      });
                    }}
                  >
                    Try it now
                  </Button>
                  {TRY.map(([Icon, name, what]) => (
                    <span className="count" key={name}>
                      <Icon size={18} aria-hidden="true" />
                      {name}: {what}
                    </span>
                  ))}
                </div>
                {paid && (
                  <Notice tone="good">
                    This page heard it at once{real && ", and the server confirms it"}. <Link to={"/payments/" + paid.payment_id}>Open the payment</Link>
                  </Notice>
                )}
              </div>
            );
          }}
        </Load>
      </section>
      <section className="sheet">
        <div className="person">
          <Glyph icon={Server} size={56} />
          <h2>Charge a different price for each order</h2>
        </div>
        <div className="halves">
          <div className="stack">
            <h3>Your page</h3>
            <Sample id="page" samples={{ HTML: BROWSER }} />
          </div>
          <div className="stack">
            <h3>Your server</h3>
            <Sample id="server" samples={SERVER} />
          </div>
        </div>
      </section>
      <section className="sheet">
        <div className="person">
          <Glyph icon={ReceiptText} size={56} />
          <h2>Check before you ship</h2>
        </div>
        <Notice tone="warn">A page can be faked by its visitor. Send goods only after a webhook, or after your server reads the payment from the API.</Notice>
        <Sample id="hook" samples={HOOK} />
      </section>
    </>
  );
}

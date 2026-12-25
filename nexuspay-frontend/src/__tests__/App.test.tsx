import { wave } from "../lib/theme";
import { cleanup, fireEvent, render, screen, waitFor, within, configure } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { api, minor, money, onReauth } from "../lib/api";

type Call = { path: string; key?: string; body?: Record<string, unknown> };
let calls: Call[] = [];

/** Answers requests from a table of paths. An Error stands for a dropped connection. */
function serve(answers: Record<string, unknown[]>) {
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/api/v1/", "");
    calls.push({
      path,
      key: (init?.headers as Record<string, string>)?.["Idempotency-Key"],
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const queue = answers[path];
    const answer = queue && (queue.length > 1 ? queue.shift() : queue[0]);
    if (answer instanceof Error) throw answer;
    const refused = answer as { status?: number; reason?: string } | undefined;
    const status = answer === undefined ? 404 : typeof refused?.status === "number" ? refused.status : 200;
    const body =
      status === 200
        ? { success: true, data: answer }
        : { success: false, error: { description: `Refused ${path}`, reason: refused?.reason } };
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
}
function open(path: string) {
  history.replaceState({}, "", path);
  render(<App />);
}

beforeEach(() => serve({}));
afterEach(() => {
  cleanup();
  onReauth(null);
  vi.unstubAllGlobals();
  history.replaceState({}, "", "/");
});

// Pages load on demand, which can take more than the usual second on a busy machine.
configure({ asyncUtilTimeout: 4000 });

describe("public pages", () => {
  it("shows the landing page without WebGL or animation support", () => {
    open("/");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Payments in motion");
    expect(screen.getByText("Start building")).toHaveAttribute("href", "/register");
    expect(screen.getByText("Explore API")).toHaveAttribute("href", "#developers");
  });

  it("requires a long password for registration", async () => {
    open("/register");
    expect(await screen.findByLabelText("Password")).toHaveAttribute("minlength", "12");
    expect(screen.getByLabelText("Email")).toBeRequired();
  });

  it("asks for the second step only when the server wants it", async () => {
    serve({ "merchants/login": [{ status: 401, reason: "otp_required" }] });
    open("/login");
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "a@example.org" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "long enough words" } });
    expect(screen.queryByLabelText("Authenticator code")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByLabelText("Authenticator code")).toBeRequired();
  });

  it.each(["//evil.example", "/\\evil.example", "/\t/evil.example", "/.//evil.example", "https://evil.example", "javascript:alert(1)"])(
    "does not follow %s after sign-in",
    async (next) => {
      serve({ "merchants/login": [{ id: "m" }], "merchants/me": [{ status: 500 }] });
      open("/login?next=" + encodeURIComponent(next));
      fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "a@example.org" } });
      fireEvent.change(screen.getByLabelText("Password"), { target: { value: "long enough words" } });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
      await waitFor(() => expect(location.pathname).toBe("/dashboard"));
      expect(location.hostname).toBe("localhost");
    },
  );

  it("clears an invitation token from the address bar", async () => {
    serve({
      "public/invites/lookup": [{ email: "a@example.org", role: "viewer", business_name: "Loom", has_account: false }],
    });
    open("/invite#" + "t".repeat(43));
    expect(await screen.findByRole("heading", { name: "Join Loom" })).toBeInTheDocument();
    expect(location.hash).toBe("");
    expect(calls[0].body).toEqual({ token: "t".repeat(43) });
  });
});

const BILL = {
  kind: "link",
  title: "Handwoven stole",
  description: "",
  amount: 250000,
  subtotal: 250000,
  tax_rate: 0,
  open_amount: false,
  min_amount: null,
  allow_codes: false,
  currency: "INR",
  items: [],
  reference: null,
  status: "ACTIVE",
  due: null,
  business_name: "Loom",
  support_email: null,
  brand_color: "#0b5c4c",
  test_code: "123456",
  instruments: {
    card_visa: { type: "card", brand: "Visa", last4: "4242" },
    card_3ds: { type: "card", brand: "Visa", last4: "3220" },
  },
};

describe("checkout", () => {
  it("retries a dropped payment with the same key, so it is charged once", async () => {
    const paid = { id: "p1", status: "CAPTURED", amount: 250000, currency: "INR", return_url: null };
    serve({ "public/checkout/abc": [BILL], "public/checkout/abc/pay": [new Error("offline"), paid] });
    open("/pay/abc");
    fireEvent.change(await screen.findByLabelText("Email for the receipt"), { target: { value: "b@example.org" } });
    const pay = screen.getByRole("button", { name: /^Pay/ });
    fireEvent.click(pay);
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
    fireEvent.click(pay);
    expect(await screen.findByRole("heading", { name: "Payment received" })).toBeInTheDocument();
    const tries = calls.filter((c) => c.path.endsWith("/pay"));
    expect(tries).toHaveLength(2);
    expect(tries[0].key).toBe(tries[1].key);
  });

  it("uses a new key when the details change", async () => {
    const failed = { id: "p1", status: "FAILED", message: "The card was declined.", amount: 1, currency: "INR", return_url: null };
    serve({ "public/checkout/abc": [BILL], "public/checkout/abc/pay": [new Error("offline"), failed] });
    open("/pay/abc");
    const email = await screen.findByLabelText("Email for the receipt");
    fireEvent.change(email, { target: { value: "b@example.org" } });
    fireEvent.click(screen.getByRole("button", { name: /^Pay/ }));
    await screen.findByRole("alert");
    fireEvent.change(email, { target: { value: "c@example.org" } });
    fireEvent.click(screen.getByRole("button", { name: /^Pay/ }));
    expect(await screen.findByText("The card was declined.")).toBeInTheDocument();
    const tries = calls.filter((c) => c.path.endsWith("/pay"));
    expect(tries[0].key).not.toBe(tries[1].key);
  });

  it("shows the price after a discount code and sends the code with the payment", async () => {
    const paid = { id: "p1", status: "CAPTURED", amount: 265500, currency: "INR", return_url: null };
    serve({
      "public/checkout/abc": [{ ...BILL, amount: 295000, tax_rate: 1800, allow_codes: true }],
      "public/checkout/abc/quote": [{ subtotal: 250000, discount: 25000, tax: 40500, total: 265500 }],
      "public/checkout/abc/pay": [paid],
    });
    open("/pay/abc");
    expect(await screen.findByRole("button", { name: "Pay ₹2,950.00" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Discount code"), { target: { value: "festive-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    const pay = await screen.findByRole("button", { name: "Pay ₹2,655.00" });
    expect(screen.getByText("GST 18%")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Email for the receipt"), { target: { value: "b@example.org" } });
    fireEvent.click(pay);
    await screen.findByRole("heading", { name: "Payment received" });
    expect(calls.find((c) => c.path.endsWith("/pay"))?.body).toMatchObject({ code: "FESTIVE-10", amount: null });
  });

  it("lets the payer choose the amount only when the seller allows it", async () => {
    const paid = { id: "p1", status: "CAPTURED", amount: 7550, currency: "INR", return_url: null };
    serve({ "public/checkout/abc": [{ ...BILL, open_amount: true, min_amount: 5000 }], "public/checkout/abc/pay": [paid] });
    open("/pay/abc");
    fireEvent.change(await screen.findByLabelText("Amount you want to pay"), { target: { value: "75.50" } });
    fireEvent.change(screen.getByLabelText("Email for the receipt"), { target: { value: "b@example.org" } });
    fireEvent.click(screen.getByRole("button", { name: "Pay ₹75.50" }));
    await screen.findByRole("heading", { name: "Payment received" });
    expect(calls.find((c) => c.path.endsWith("/pay"))?.body).toMatchObject({ code: null, amount: 7550 });
  });

  it("never offers a field for a card number", async () => {
    serve({ "public/checkout/abc": [BILL] });
    open("/pay/abc");
    await screen.findByLabelText("Email for the receipt");
    const names = [...document.querySelectorAll("input")].map((i) => i.name);
    expect(new Set(names)).toEqual(new Set(["email", "name", "instrument"]));
  });
});

const ME = {
  id: "m1",
  business_name: "Loom",
  email: "o@example.org",
  support_email: null,
  brand_color: "#0b5c4c",
  auto_capture: true,
  role: "viewer",
  permissions: ["payments:read", "customers:read", "links:read", "insights:read"],
  stripe: false,
  user_id: "u1",
  user_name: "Asha",
  user_email: "o@example.org",
  two_factor: false,
  must_secure: false,
  require_two_step: false,
  email_confirmed: true,
  platform_admin: false,
  workspaces: [{ id: "m1", business_name: "Loom", role: "viewer" }],
};

describe("workspace", () => {
  it("hides what a role cannot do", async () => {
    serve({ "merchants/me": [ME], "payment-links?page=1": [{ items: [], has_more: false }] });
    open("/links");
    expect(await screen.findByRole("heading", { level: 1, name: "Payment links" })).toBeInTheDocument();
    const nav = within(screen.getByRole("navigation", { name: "Workspace" }));
    expect(nav.getByText("Payments", { selector: "a" })).toBeInTheDocument();
    for (const name of ["API keys", "Webhooks", "Team", "Settings", "All workspaces"]) expect(nav.queryByText(name)).toBeNull();
    expect(screen.queryByRole("button", { name: "New payment link" })).toBeNull();
  });

  it("does not show the operator page to anyone else", async () => {
    serve({ "merchants/me": [ME] });
    open("/admin");
    expect(await screen.findByText("This page does not exist")).toBeInTheDocument();
    expect(screen.queryByText("All workspaces")).toBeNull();
    expect(calls.some((c) => c.path.startsWith("admin"))).toBe(false);
  });

  it("opens only the sign-in page when the team requires a second step", async () => {
    serve({ "merchants/me": [{ ...ME, must_secure: true }], "account/passkeys": [[]], "account/sessions": [[]] });
    open("/payments");
    expect(await screen.findByText(/Your team requires two-step sign-in/)).toBeInTheDocument();
    expect(location.pathname).toBe("/security");
    expect(calls.some((c) => c.path.startsWith("payments"))).toBe(false);
  });

  it("finds pages and payments from the keyboard", async () => {
    serve({
      "merchants/me": [ME],
      "payment-links?page=1": [{ items: [], has_more: false }],
      "search?q=meera": [[{ kind: "payment", id: "p9", title: "Stole", detail: "meera@example.org", amount: 5000, currency: "INR" }]],
    });
    open("/links");
    await screen.findByRole("heading", { level: 1, name: "Payment links" });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByLabelText("Name, email, reference or payment id"), { target: { value: "meera" } });
    expect(await screen.findByText("Stole")).toHaveAttribute("href", "/payments/p9");
  });

  it("sends people to sign-in and remembers the page when the session ends", async () => {
    serve({ "merchants/me": [{ status: 401 }] });
    open("/customers");
    await waitFor(() => expect(location.pathname + location.search).toBe("/login?next=%2Fcustomers"));
  });

  it("explains a server that is not set up instead of showing a blank page", async () => {
    serve({ "merchants/me": [{ status: 503 }] });
    open("/dashboard");
    expect(await screen.findByRole("alert")).toHaveTextContent("Refused merchants/me");
  });
});

describe("changing the look", () => {
  it("ends with a wave that covers every corner", () => {
    for (const [x, y] of [[40, 700], [1300, 30], [0, 0]]) {
      const shapes = wave(x, y, 1360, 860);
      // Shapes can only be animated into each other when they have the same number of points.
      expect(new Set(shapes.map((s) => s.split(",").length)).size).toBe(1);
      const last = shapes[shapes.length - 1].match(/-?[\d.]+px -?[\d.]+px/g)!.map((p) => p.split(" ").map(parseFloat));
      const nearest = Math.min(...last.map(([a, b]) => Math.hypot(a - x, b - y)));
      expect(nearest).toBeGreaterThan(Math.hypot(Math.max(x, 1360 - x), Math.max(y, 860 - y)));
    }
  });
});

describe("requests", () => {
  it("repeats a sensitive change once after the password is confirmed", async () => {
    serve({ "api-keys": [{ status: 403, reason: "reauth_required" }, { id: "k" }] });
    const ask = vi.fn(async () => true);
    onReauth(ask);
    await expect(api("api-keys", { name: "x" })).resolves.toEqual({ id: "k" });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(calls[0].key).toBe(calls[1].key);
  });

  it("stops when the password check is dismissed", async () => {
    serve({ "api-keys": [{ status: 403, reason: "reauth_required" }] });
    onReauth(async () => false);
    await expect(api("api-keys", {})).rejects.toThrow("Refused");
    expect(calls).toHaveLength(1);
  });

  it("reads typed money exactly", () => {
    expect(["19.99", "0.07", "1", "1.5", "999999.99"].map(minor)).toEqual([1999, 7, 100, 150, 99999999]);
    for (const bad of ["", "-1", "1.234", "1e5", "abc", "1,000", null]) expect(() => minor(bad)).toThrow();
    expect(money(250000, "INR")).toBe("₹2,500.00");
  });
});

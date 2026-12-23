import { Component, Suspense, lazy, useEffect, type ComponentType, type ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { ThemeProvider } from "./lib/theme";
import Landing from "./pages/Landing";
import { Empty, Toaster } from "./ui/kit";

/** Load one named page from a module only when somebody opens it. */
function page<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(async () => ({ default: (await load())[name] as ComponentType }));
}
const gate = () => import("./pages/Gate");
const SignIn = page(gate, "SignIn");
const SignUp = page(gate, "SignUp");
const Forgot = page(gate, "Forgot");
const Reset = page(gate, "Reset");
const Confirm = page(gate, "Confirm");
const Invite = page(gate, "Invite");
const Checkout = page(() => import("./pages/Checkout"), "default");
const Shell = page(() => import("./app/Shell"), "default");
const Home = page(() => import("./app/Home"), "default");
const Integrate = page(() => import("./app/Integrate"), "default");
const Explore = page(() => import("./app/Explore"), "default");
const details = () => import("./app/Details");
const CouponPage = page(details, "CouponPage");
const CustomerPage = page(details, "CustomerPage");
const DisputePage = page(details, "DisputePage");
const KeyPage = page(details, "KeyPage");
const LinkPage = page(details, "LinkPage");
const MemberPage = page(details, "MemberPage");
const PayoutPage = page(details, "PayoutPage");
const PlanPage = page(details, "PlanPage");
const WebhookPage = page(details, "WebhookPage");
const Analytics = page(() => import("./app/Analytics"), "default");
const payments = () => import("./app/Payments");
const Payments = page(payments, "Payments");
const PaymentPage = page(payments, "PaymentPage");
const sell = () => import("./app/Sell");
const PaymentLinks = page(sell, "PaymentLinks");
const Invoices = page(sell, "Invoices");
const Customers = page(sell, "Customers");
const Discounts = page(sell, "Discounts");
const Plans = page(sell, "Plans");
const funds = () => import("./app/Money");
const Balances = page(funds, "Balances");
const Disputes = page(funds, "Disputes");
const Risk = page(funds, "Risk");
const developers = () => import("./app/Developers");
const ApiKeys = page(developers, "ApiKeys");
const Webhooks = page(developers, "Webhooks");
const Events = page(developers, "Events");
const Requests = page(developers, "Requests");
const people = () => import("./app/People");
const Team = page(people, "Team");
const Activity = page(people, "Activity");
const Admin = page(people, "Admin");
const account = () => import("./app/Account");
const Security = page(account, "Security");
const Settings = page(account, "Settings");

const Opening = () => (
  <div className="loading" role="status">
    Opening NexusPay
  </div>
);
const Inside = () => (
  <Suspense fallback={<Opening />}>
    <Outlet />
  </Suspense>
);

function Missing() {
  return (
    <main className="wrap">
      <Empty title="This page does not exist">
        <p>The address may be mistyped, or the page has moved.</p>
        <Link className="btn primary" to="/">
          Go to the home page
        </Link>
      </Empty>
    </main>
  );
}

class Safety extends Component<{ at: string; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidUpdate(before: { at: string }) {
    if (this.state.broken && before.at !== this.props.at) this.setState({ broken: false });
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="wrap">
        <Empty title="This page stopped working">
          <p>Reloading usually fixes it. Nothing you already saved is lost.</p>
          <button type="button" className="btn primary" onClick={() => location.reload()}>
            Reload the page
          </button>
        </Empty>
      </main>
    );
  }
}

function Site() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname === "/") document.title = "NexusPay | Payments in motion";
  }, [pathname]);
  return (
    <Safety at={pathname}>
      <Suspense fallback={<Opening />}>
        <Pages />
      </Suspense>
    </Safety>
  );
}
const Pages = () => (
  <Routes>
    <Route path="/" element={<Landing />} />
    <Route path="/login" element={<SignIn />} />
    <Route path="/register" element={<SignUp />} />
    <Route path="/forgot" element={<Forgot />} />
    <Route path="/reset" element={<Reset />} />
    <Route path="/confirm" element={<Confirm />} />
    <Route path="/invite" element={<Invite />} />
    <Route path="/pay/:slug" element={<Checkout />} />
    <Route element={<Shell />}>
      <Route element={<Inside />}>
        <Route path="/dashboard" element={<Home />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/integrate" element={<Integrate />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/links/:id" element={<LinkPage />} />
        <Route path="/invoices/:id" element={<LinkPage />} />
        <Route path="/customers/:id" element={<CustomerPage />} />
        <Route path="/discounts/:id" element={<CouponPage />} />
        <Route path="/billing/:id" element={<PlanPage />} />
        <Route path="/balances/:id" element={<PayoutPage />} />
        <Route path="/disputes/:id" element={<DisputePage />} />
        <Route path="/developer/:id" element={<KeyPage />} />
        <Route path="/webhooks/:id" element={<WebhookPage />} />
        <Route path="/team/:id" element={<MemberPage />} />
        <Route path="/payments" element={<Payments />} />
        <Route path="/payments/:id" element={<PaymentPage />} />
        <Route path="/transactions" element={<Navigate to="/payments" replace />} />
        <Route path="/links" element={<PaymentLinks />} />
        <Route path="/invoices" element={<Invoices />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/discounts" element={<Discounts />} />
        <Route path="/billing" element={<Plans />} />
        <Route path="/balances" element={<Balances />} />
        <Route path="/disputes" element={<Disputes />} />
        <Route path="/risk" element={<Risk />} />
        <Route path="/developer" element={<ApiKeys />} />
        <Route path="/webhooks" element={<Webhooks />} />
        <Route path="/logs" element={<Events />} />
        <Route path="/requests" element={<Requests />} />
        <Route path="/team" element={<Team />} />
        <Route path="/audit" element={<Activity />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/security" element={<Security />} />
        <Route path="/admin" element={<Admin />} />
      </Route>
    </Route>
    <Route path="*" element={<Missing />} />
  </Routes>
);

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <Site />
      </BrowserRouter>
      <Toaster />
    </ThemeProvider>
  );
}

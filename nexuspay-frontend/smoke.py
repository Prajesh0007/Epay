"""Browser check of the whole product on a loopback sandbox. Creates one synthetic workspace."""

import os
import re
import secrets

from playwright.sync_api import expect, sync_playwright

PAGES = {
    "dashboard": "Overview",
    "analytics": "Analytics",
    "payments": "Payments",
    "links": "Payment links",
    "invoices": "Invoices",
    "billing": "Plans",
    "customers": "Customers",
    "discounts": "Discounts",
    "balances": "Balance",
    "disputes": "Disputes",
    "risk": "Risk",
    "developer": "API keys",
    "webhooks": "Webhooks",
    "logs": "Events",
    "requests": "API requests",
    "team": "Team",
    "audit": "Activity",
    "settings": "Settings",
    "security": "Your sign-in",
}


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def heading(page, name):
    expect(page.get_by_role("heading", level=1, name=name)).to_be_visible(timeout=15000)


def sign_up(page, origin):
    page.goto(origin)
    page.get_by_text("Start building").click()
    page.get_by_label("Business name").fill("Browser smoke")
    page.get_by_label("Email").fill(secrets.token_hex(8) + "@example.org")
    page.get_by_label("Password").fill(secrets.token_urlsafe(20))
    button(page, "Create account").click()
    heading(page, "Overview")


def pay_and_refund(page):
    """Hold, capture and refund a payment from the dashboard."""
    button(page, "New payment").click()
    page.get_by_label(re.compile("^Amount")).fill("57.00")
    button(page, "Continue").click()
    heading(page, re.compile("^Payment of"))
    button(page, "Capture").click()
    page.get_by_role("dialog").get_by_role("button", name=re.compile("Capture")).click()
    button(page, "Refund").click()
    button(page, "Confirm refund").click()
    page.get_by_text("Sandbox refund recorded.").wait_for()
    expect(page.locator(".head").get_by_text("Refunded", exact=True)).to_be_visible()


def sell_with_a_link(page, origin, browser):
    """Create a taxed link, then pay it with a discount as a customer who first fails and then confirms a bank code."""
    page.goto(origin + "/discounts")
    button(page, "New code").click()
    page.get_by_label("Code", exact=True).fill("smoke-10")
    page.get_by_label("Percent off").fill("10")
    button(page, "Create code").click()
    page.get_by_text("SMOKE-10").wait_for()
    page.goto(origin + "/links")
    button(page, "New payment link").click()
    page.get_by_label("What are you selling?").fill("Handwoven stole")
    page.get_by_label("Amount", exact=True).fill("25.00")
    page.get_by_label("GST, added on top").select_option("1800")
    page.get_by_label("Accept discount codes").check()
    button(page, "Create link").click()
    url = page.get_by_label("Link", exact=True).input_value()
    buyer = browser.new_context(viewport={"width": 390, "height": 844}).new_page()
    buyer.set_default_timeout(15000)
    buyer.goto(url)
    buyer.get_by_label("Email for the receipt").fill("buyer@example.org")
    buyer.get_by_label("Visa 0002").check()
    buyer.get_by_text("I have a discount code").click()
    buyer.get_by_label("Discount code").fill("smoke-10")
    button(buyer, "Apply").click()
    # 25.00 less 10%, plus 18% tax.
    button_pay = button(buyer, "Pay ₹26.55")
    button_pay.click()
    expect(buyer.get_by_role("alert")).to_be_visible()
    buyer.get_by_label("Visa 3220").check()
    button_pay.click()
    buyer.get_by_label("Bank code", exact=True).fill("123456")
    buyer.get_by_role("button", name=re.compile("Confirm")).click()
    expect(buyer.get_by_role("heading", name="Payment received")).to_be_visible()
    buyer.context.close()


def use_a_passkey(page, origin):
    """Register a passkey, make the team need one, then sign out and back in with it."""
    devtools = page.context.new_cdp_session(page)
    devtools.send("WebAuthn.enable")
    options = {
        "protocol": "ctap2",
        "transport": "internal",
        "hasResidentKey": True,
        "hasUserVerification": True,
        "isUserVerified": True,
    }
    devtools.send("WebAuthn.addVirtualAuthenticator", {"options": options})
    page.goto(origin + "/security")
    button(page, "Add a passkey").click()
    button(page, "Continue").click()
    page.get_by_text("Passkey added.").wait_for()
    page.goto(origin + "/team")
    button(page, "Require it").click()
    page.get_by_role("dialog").get_by_role("button", name="Require it").click()
    button(page, "Stop requiring it").wait_for()
    button(page, "Sign out").click()
    page.wait_for_url(origin + "/")
    page.goto(origin + "/login")
    button(page, "Use a passkey").click()
    heading(page, "Overview")


def visit_everything(page, origin):
    for width in (390, 1360):
        page.set_viewport_size({"width": width, "height": 860})
        for path, name in PAGES.items():
            page.goto(f"{origin}/{path}")
            heading(page, name)
            expect(page.locator("main .loading")).to_have_count(0)
            assert page.get_by_role("alert").count() == 0, (path, width)
            wide = page.evaluate("document.documentElement.scrollWidth>innerWidth")
            assert not wide, (path, width)


def open_everything(page, origin):
    """In the sample shop, one link of every kind must open a page that has something to say."""
    page.set_viewport_size({"width": 1360, "height": 860})
    page.goto(origin + "/dashboard")
    button(page, "See a full sample shop").click()
    page.get_by_role("dialog").get_by_role("button", name="See a full").click()
    expect(page.get_by_role("combobox", name="Workspace")).to_contain_text(
        "(sample)", timeout=20000
    )
    # Really click a few, because something could lie on top of a card.
    page.goto(origin + "/analytics")
    page.locator(".kpi").filter(has_text="Refund rate").click()
    heading(page, "Refund rate")
    page.locator(".bars li").first.click()
    page.wait_for_url(re.compile("status="))
    page.locator("tbody tr").first.click()
    heading(page, re.compile("^Payment of"))
    kinds = set()
    queue = [origin + "/" + path for path in PAGES]
    for address in queue:
        page.goto(address)
        page.locator("h1").first.wait_for(timeout=15000)
        expect(page.locator("main .loading")).to_have_count(0, timeout=15000)
        if page.get_by_text(re.compile("Too many requests|limit reached")).count():
            # This walk is faster than a person, so it can reach the limit for each minute.
            page.wait_for_timeout(61000)
            page.reload()
            page.locator("h1").first.wait_for(timeout=15000)
            expect(page.locator("main .loading")).to_have_count(0, timeout=15000)
        assert page.get_by_role("alert").count() == 0, address
        assert page.get_by_text("This was not found").count() == 0, address
        links = page.locator("a.opens, .heat a, .day-bars a")
        for link in links.evaluate_all("all => all.map(a => a.href)"):
            if "/explore" in address and "/explore" in link:
                # Filters can be combined without end. The click above covers one.
                continue
            # Ids and values differ. The page and the names of its filters make the kind.
            path, _, query = link.partition("?")
            place = "/".join(path.split("/")[3:4]) + (
                "/id" if path.count("/") > 3 else ""
            )
            headline = re.findall(r"(?:metric|kind)=\w+", query)
            if not address.endswith("/analytics"):
                headline = []
            kind = (place, *sorted(re.findall(r"(\w+)=", query)), *headline)
            if kind not in kinds:
                kinds.add(kind)
                queue.append(link)
    assert len(kinds) > 40, sorted(kinds)
    return len(kinds)


def check():
    origin = f"http://localhost:{int(os.getenv('WEB_PORT', '3000'))}"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page(
            viewport={"width": 1360, "height": 860}, reduced_motion="reduce"
        )
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on(
            "console",
            lambda m: errors.append(m.text) if "Content Security" in m.text else None,
        )
        page.set_default_timeout(15000)
        sign_up(page, origin)
        pay_and_refund(page)
        sell_with_a_link(page, origin, browser)
        use_a_passkey(page, origin)
        visit_everything(page, origin)
        opened = open_everything(page, origin)
        button(page, "Sign out").click()
        page.wait_for_url(
            lambda url: "/dashboard" not in url and "/security" not in url
        )
        assert page.request.get(origin + "/api/v1/merchants/me").status == 401
        assert not errors, errors
        browser.close()
        print(
            f"Payments, checkout, passkeys, every page in two sizes, {opened} kinds of detail and sign-out passed"
        )


if __name__ == "__main__":
    check()

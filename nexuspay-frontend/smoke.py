"""Browser check of the whole product on a loopback sandbox. Creates one synthetic workspace."""

import os
import re
import secrets

from playwright.sync_api import expect, sync_playwright

PAGES = {
    "dashboard": "Overview",
    "payments": "Payments",
    "links": "Payment links",
    "invoices": "Invoices",
    "billing": "Plans",
    "customers": "Customers",
    "balances": "Balance",
    "disputes": "Disputes",
    "risk": "Risk",
    "developer": "API keys",
    "webhooks": "Webhooks",
    "logs": "Events",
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
    """Create a link, then pay it as a customer who first fails and then confirms a bank code."""
    page.goto(origin + "/links")
    button(page, "New payment link").click()
    page.get_by_label("What are you selling?").fill("Handwoven stole")
    page.get_by_label("Amount", exact=True).fill("25.00")
    button(page, "Create link").click()
    url = page.get_by_label("Link", exact=True).input_value()
    buyer = browser.new_context(viewport={"width": 390, "height": 844}).new_page()
    buyer.set_default_timeout(15000)
    buyer.goto(url)
    buyer.get_by_label("Email for the receipt").fill("buyer@example.org")
    buyer.get_by_label("Visa 0002").check()
    button_pay = buyer.get_by_role("button", name=re.compile("^Pay"))
    button_pay.click()
    expect(buyer.get_by_role("alert")).to_be_visible()
    buyer.get_by_label("Visa 3220").check()
    button_pay.click()
    buyer.get_by_label("Bank code", exact=True).fill("123456")
    buyer.get_by_role("button", name=re.compile("Confirm")).click()
    expect(buyer.get_by_role("heading", name="Payment received")).to_be_visible()
    buyer.context.close()


def visit_everything(page, origin):
    for width in (390, 1360):
        page.set_viewport_size({"width": width, "height": 860})
        for path, name in PAGES.items():
            page.goto(f"{origin}/{path}")
            heading(page, name)
            page.wait_for_function("!document.querySelector('main [role=status].loading')")
            assert page.get_by_role("alert").count() == 0, (path, width)
            wide = page.evaluate("document.documentElement.scrollWidth>innerWidth")
            assert not wide, (path, width)


def check():
    origin = f"http://localhost:{int(os.getenv('WEB_PORT', '3000'))}"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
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
        visit_everything(page, origin)
        button(page, "Sign out").click()
        page.wait_for_url(lambda url: "/dashboard" not in url and "/security" not in url)
        assert page.request.get(origin + "/api/v1/merchants/me").status == 401
        assert not errors, errors
        browser.close()
        print("Payments, checkout, every page in two sizes and sign-out passed")


if __name__ == "__main__":
    check()

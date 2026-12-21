"""Browser check for the loopback sandbox. Creates one synthetic merchant."""

import os
import secrets

from playwright.sync_api import sync_playwright

paths = (
    "dashboard",
    "payments",
    "transactions",
    "balances",
    "disputes",
    "billing",
    "webhooks",
    "logs",
    "developer",
    "security",
)


def check():
    origin = f"http://localhost:{int(os.getenv('WEB_PORT', '3000'))}"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page(viewport={"width": 390, "height": 844})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin, wait_until="networkidle")
        page.get_by_text("Start building").click()
        page.locator("[name=business_name]").fill("Browser smoke")
        page.locator("[name=email]").fill(secrets.token_hex(8) + "@example.org")
        page.locator("[name=password]").fill(secrets.token_urlsafe(20))
        page.get_by_text("Create account").click()
        page.get_by_text("New payment").click()
        page.locator("[name=amount]").fill("57.00")
        page.get_by_text("Continue").click()
        page.get_by_role("button", name="Capture", exact=True).click()
        page.get_by_role("button", name="Refund", exact=True).click()
        page.get_by_text("Confirm refund").click()
        page.get_by_text("Sandbox refund recorded.").wait_for()
        page.get_by_text("REFUNDED", exact=True).wait_for()
        for width in (390, 1360):
            page.set_viewport_size({"width": width, "height": 860})
            for path in paths:
                page.goto(origin + "/" + path, wait_until="networkidle")
                assert page.locator("[role=alert]").count() == 0, (path, width)
                assert page.locator("h2").count() and page.url == origin + "/" + path, (
                    path
                )
                assert not page.evaluate(
                    "document.documentElement.scrollWidth>innerWidth"
                ), (path, width)
        page.get_by_text("Sign out", exact=True).click()
        page.wait_for_url(origin + "/")
        assert page.request.get(origin + "/api/v1/merchants/me").status == 401
        assert not errors, errors
        browser.close()
        print("Sandbox lifecycle, responsive routes and logout passed")


if __name__ == "__main__":
    check()

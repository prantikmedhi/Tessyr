import os
import re

from playwright.sync_api import sync_playwright


def main() -> None:
    console_errors: list[str] = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE"))
        page = browser.new_page(viewport={"width": 1280, "height": 960})
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)

        page.goto("http://localhost:5173", wait_until="networkidle")
        page.get_by_role("link", name="Open authority console").click()
        page.get_by_role("heading", name="Keep agent actions inside their authority.").wait_for()
        for _ in range(7):
            page.keyboard.press("Tab")
        agent_access = page.get_by_role("button", name="Agent access")
        assert agent_access.evaluate("element => document.activeElement === element")
        page.keyboard.press("Enter")
        assert page.get_by_role("heading", name="Connect an AI agent safely").is_visible()
        page.get_by_role("button", name="Action Lab").click()
        page.get_by_role("button", name="Reset demo").click()
        page.locator('[role="status"]', has_text="Action Lab reset. The default grant is active again.").wait_for()
        page.get_by_test_id("amount-input").fill("950.00")
        page.get_by_test_id("evaluate-action").click()
        page.get_by_test_id("receipt-timeline").wait_for()
        assert page.get_by_text(re.compile(r"Payment was allowed and (sent to Stripe test mode|simulated once)\\. Receipt updated\\.")).is_visible()

        page.get_by_role("button", name="Action Lab").click()
        page.get_by_test_id("amount-input").fill("1800.00")
        page.get_by_test_id("evaluate-action").click()
        page.get_by_test_id("approval-queue").wait_for()
        assert page.get_by_text("Developer conference sponsorship").is_visible()
        assert page.get_by_text("permits automatic payments", exact=False).is_visible()
        approve_once = page.get_by_role("button", name="Approve once")
        assert approve_once.is_enabled()
        approve_once.focus()
        page.keyboard.press("Enter")
        page.get_by_test_id("receipt-timeline").wait_for()
        assert page.get_by_text(re.compile(r"Exact action approved and (sent to Stripe test mode|simulated once)\\.")).is_visible()
        page.set_viewport_size({"width": 390, "height": 844})
        page.reload(wait_until="networkidle")
        for _ in range(7):
            page.keyboard.press("Tab")
        assert page.get_by_role("button", name="Agent access").evaluate("element => document.activeElement === element")
        page.keyboard.press("Enter")
        assert page.get_by_role("heading", name="Connect an AI agent safely").is_visible()
        dimensions = page.evaluate("""() => ({
            page: document.documentElement.scrollWidth,
            viewport: window.innerWidth,
            body: document.body.scrollWidth,
            offenders: [...document.querySelectorAll('*')]
              .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
              .slice(0, 5)
              .map((element) => ({ tag: element.tagName, className: element.className, right: Math.round(element.getBoundingClientRect().right) }))
        })""")
        assert dimensions["page"] <= dimensions["viewport"], f"Mobile overflow: {dimensions}"
        page.screenshot(path="/tmp/tessyr-r0-smoke.png", full_page=True)
        assert not console_errors, f"Browser console errors: {console_errors}"
        browser.close()


if __name__ == "__main__":
    main()

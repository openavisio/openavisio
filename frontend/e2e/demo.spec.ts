import { test, expect } from "@playwright/test";

// Use a seeded demo with Umami configured. Never add smoke tests to its stats.
const demo = process.env.DEMO_TEST_URL;
test.skip(!demo, "Requires DEMO_TEST_URL with a seeded demonstration account");

for (const object of [false, true]) {
  test(`direct demo entry, opt-out=${object}`, async ({ page }) => {
    const events: Record<string, string>[] = [];
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    if (object) await page.addInitScript(() => localStorage.setItem("umami.disabled", "1"));
    await page.route("**/script.js", route => route.fulfill({
      contentType: "application/javascript",
      body: "window.umami={track:async p=>window.captureDemoStep(p)}",
    }));
    await page.exposeFunction("captureDemoStep", (event: Record<string, string>) => {
      events.push(event);
    });
    await page.goto(new URL("/?source=ignored", demo).href);
    await page.waitForURL(/\/patients\/[a-f0-9-]+$/);
    await expect(page.locator('[data-demo-action="sample-click"]')).toBeVisible();
    const patient = page.url();
    if (!object) {
      await expect.poll(() => events.map(e => e.name).filter(Boolean))
        .toEqual(["demo-start", "demo-record"]);
    }
    await page.goto(patient + "/documents?source=ignored");
    await expect(page.locator('[data-demo-action="sample-click"]')).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(errors).toEqual([]);
    if (object) expect(events).toEqual([]);
    else {
      expect(events.map(e => e.name)).toContain("demo-documents");
      for (const event of events) {
        expect(Object.keys(event).filter(k => !["website", "hostname", "url", "name"].includes(k))).toEqual([]);
        expect(event.url).toMatch(/^\/demo\/(start|record|documents)$/);
      }
    }
  });
}

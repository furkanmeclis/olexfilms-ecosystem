import { expect, test, type APIRequestContext } from "@playwright/test";

import { E2E_UPSTREAM_PORT, E2E_WARRANTY } from "./support/constants";

/**
 * TEC-218: the public warranty page `/warranty/{code}` (TEC-189), one page
 * per service since TEC-1005.
 * It renders on the server, so Go is the upstream mock (no session, no
 * browser call): a valid code, an unknown code, a malformed code (no
 * upstream call at all) and the per-IP rate limit (429 + Retry-After).
 * TEC-1353: the new look with the whole plate, the dealer contact and the
 * language menu.
 */

async function upstreamCalls(request: APIRequestContext): Promise<string[]> {
  const res = await request.get(
    `http://127.0.0.1:${E2E_UPSTREAM_PORT}/__calls`,
  );
  return (await res.json()) as string[];
}

test("valid service number shows the vehicle, warranties and dealer", async ({
  page,
  request,
}) => {
  await page.goto(`/warranty/${E2E_WARRANTY.ok}`);

  // The page shell and the card both carry data-screen="warranty" (TEC-1353).
  const card = page.locator('[data-screen="warranty"]').first();
  await expect(card).toBeVisible();
  await expect(card).toContainText("Olex PPF Gloss");
  await expect(card).toContainText(E2E_WARRANTY.ok);
  await expect(card.locator('[data-status="active"]')).toHaveText("Active");
  await expect(card.locator('[data-slot="warranty-term"]')).toHaveText(
    "10 years",
  );
  await expect(page.locator('[data-summary="active"]')).toHaveText(
    "Active warranties: 1",
  );
  await expect(page.locator("main")).toContainText("Olexfilms");
  await expect(page.locator('[data-slot="powered-by"]')).toHaveText(
    "Powered by Technowide",
  );
  await expect(card).toContainText("BMW M3");
  await expect(card.locator('[data-slot="vehicle-package"]')).toHaveText(
    "Full body",
  );
  // TEC-1353: the whole plate; the VIN and the masked plate are gone.
  await expect(card.locator('[data-slot="plate"]')).toHaveText("34 ABC 112");
  await expect(card).not.toContainText("34 *** 12");
  await expect(card).not.toContainText("6752");
  await expect(card).toContainText("Kadıköy Bayi");
  await expect(card).toContainText("İstanbul");
  await expect(page).toHaveTitle(/Warranty check/);

  // The dealer contact opens from the phone button, without script state.
  const contact = card.locator('[data-slot="dealer-contact"]');
  const phone = contact.locator('[data-slot="dealer-phone"]');
  await expect(phone).toBeHidden();
  await contact.locator("summary").click();
  await expect(phone).toBeVisible();
  await expect(phone).toHaveAttribute("href", "tel:+902165550142");
  await expect(contact.locator('[data-slot="dealer-map"]')).toHaveAttribute(
    "href",
    "https://www.google.com/maps/search/?api=1&query=40.9903,29.0291",
  );

  expect(await upstreamCalls(request)).toContain(
    `GET /v1/public/service-warranties/${E2E_WARRANTY.ok}`,
  );
});

test("an old per-warranty code moves to the service page", async ({ page }) => {
  await page.goto(`/warranty/${E2E_WARRANTY.oldCode}?lang=en`);

  await expect(page).toHaveURL(
    new RegExp(`/warranty/${E2E_WARRANTY.ok}\\?lang=en$`),
  );
  await expect(page.locator('[data-screen="warranty"]').first()).toBeVisible();
});

test("unknown code shows not found", async ({ page }) => {
  await page.goto(`/warranty/${E2E_WARRANTY.missing}`);

  const notice = page.locator('[data-screen="not-found"]');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Warranty not found");
  await expect(page.locator('[data-screen="warranty"]')).toHaveCount(0);
});

test("malformed code is not found without asking the API", async ({
  page,
  request,
}) => {
  await page.goto("/warranty/abc");

  await expect(page.locator('[data-screen="not-found"]')).toBeVisible();
  const calls = await upstreamCalls(request);
  expect(calls.some((c) => c.endsWith("/public/service-warranties/abc"))).toBe(
    false,
  );
});

test("rate limited (429) shows the retry notice", async ({ page }) => {
  await page.goto(`/warranty/${E2E_WARRANTY.limited}`);

  const notice = page.locator('[data-screen="rate-limited"]');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Too many requests");
  await expect(notice).toContainText("Try again in 42 seconds.");
  await expect(page.locator('[data-screen="warranty"]')).toHaveCount(0);
});

test("the language menu switches the page to Arabic (RTL)", async ({
  page,
}) => {
  await page.goto(`/warranty/${E2E_WARRANTY.ok}?lang=en`);

  const menu = page.locator('[data-slot="language-menu"]').first();
  await menu.locator("summary").click();
  await menu.locator('a[hreflang="ar"]').click();

  await expect(page).toHaveURL(
    new RegExp(`/warranty/${E2E_WARRANTY.ok}\\?lang=ar$`),
  );
  await expect(page.locator("main[dir]").first()).toHaveAttribute("dir", "rtl");
  await expect(page.locator('[data-slot="plate"]').first()).toHaveText(
    "34 ABC 112",
  );
});

test("the page fits a phone without horizontal scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/warranty/${E2E_WARRANTY.ok}`);

  await expect(page.locator('[data-screen="warranty"]').first()).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

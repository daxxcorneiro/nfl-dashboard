import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { authCookies, requestMagicLink, signIn, uniqueEmail } from "./support/auth";

// M1 sign-in, end to end. Ids match PLAN-M1.md acceptance criteria.

test("A1: magic link signs a new user in with HttpOnly, SameSite=Lax cookies", async ({ page, context }) => {
  await signIn(page, "a1");

  await expect(page).toHaveURL("/");
  // New users get a generic public name, never their email.
  await expect(page.getByRole("link", { name: /^Fan [0-9a-f]{6}$/ })).toBeVisible();

  const cookies = await authCookies(context);
  expect(cookies.length).toBeGreaterThan(0);
  for (const cookie of cookies) {
    expect(cookie.httpOnly, `${cookie.name} must be HttpOnly`).toBe(true);
    expect(cookie.sameSite).toBe("Lax");
  }
  // Page scripts can't see the session.
  expect(await page.evaluate(() => document.cookie)).not.toMatch(/auth-token/);
});

test("A4: a signed-out visit to /picks goes to /login and comes back after sign-in", async ({ page }) => {
  await page.goto("/picks");
  await expect(page).toHaveURL("/login?next=%2Fpicks");

  await signIn(page, "a4", "/login?next=%2Fpicks");
  await expect(page).toHaveURL("/picks");
  await expect(page.getByText(/Welcome, Fan [0-9a-f]{6}/)).toBeVisible();
});

test("A2: a sign-in started with an off-site next= lands on our home page", async ({ page }) => {
  await signIn(page, "a2", "/login?next=%2F%2Fevil.example");
  await expect(page).toHaveURL("/");

  // Signed in, /login redirects straight to next= (after the shell has streamed). The same guard
  // applies there: an off-site target lands on our home page, a site path is kept.
  await page.goto("/login?next=%2F%2Fevil.example");
  await expect(page).toHaveURL("/");
  await page.goto("/login?next=%2Fpicks");
  await expect(page).toHaveURL("/picks");
});

test("the auth error page treats unknown reasons, prototype keys and bad ids as plain input", async ({ page }) => {
  // `reason` is a lookup key from the URL: names like __proto__ must not reach the object's
  // prototype (that crashed the render), and `rid` must not echo arbitrary text.
  for (const reason of ["__proto__", "constructor", "toString", "nope"]) {
    const response = await page.goto(`/auth/error?reason=${reason}&rid=abcdefgh%3Cb%3E`);
    expect(response?.status()).toBe(200);
    await expect(page.getByText("We couldn't finish signing you in.")).toBeVisible();
    await expect(page.getByTestId("request-id")).toHaveCount(0);
  }
});

test("an invalid email shows an error, sends nothing and keeps the input to fix", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("not-an-email");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Email")).toHaveValue("not-an-email");
});

test("A3: a used link shows the error page with a request id and signs nobody in", async ({ page, browser }) => {
  const email = uniqueEmail("a3");
  const link = await requestMagicLink(page, email);
  await page.goto(link); // first use signs in

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(link); // second use, in a fresh browser
  await expect(otherPage).toHaveURL(/\/auth\/error\?reason=expired/);
  await expect(otherPage.getByRole("heading", { name: "Sign-in problem" })).toBeVisible();
  await expect(otherPage.getByTestId("request-id")).toHaveText(/^[0-9a-f-]{36}$/);
  expect(await authCookies(other)).toHaveLength(0);
  await other.close();
});

test("A5: sign-out clears the session, and /picks asks for sign-in again", async ({ page, context }) => {
  await signIn(page, "a5");
  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(await authCookies(context)).toHaveLength(0);
  await page.goto("/picks");
  await expect(page).toHaveURL("/login?next=%2Fpicks");
});

test("A8: the profile form rejects bad input without saving, then saves good input", async ({ page }) => {
  await signIn(page, "a8");
  await page.goto("/account");
  const name = page.getByLabel("Display name");
  const original = await name.inputValue();

  await name.fill("x");
  await page.getByLabel("Favourite team").selectOption("KC");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Use at least 2 characters.")).toBeVisible();
  await expect(page.getByLabel("Display name"), "focus moves to the invalid field").toBeFocused();
  await expect(page.getByLabel("Display name")).toHaveAttribute("aria-invalid", "true");
  // The rejected input stays on screen to fix (React resets form fields after an action).
  await expect(page.getByLabel("Display name")).toHaveValue("x");
  await expect(page.getByLabel("Favourite team")).toHaveValue("KC");
  await page.reload();
  await expect(page.getByLabel("Display name")).toHaveValue(original); // nothing was written

  await page.getByLabel("Display name").fill("  Bills Mafia 🦬  ");
  await page.getByLabel("Favourite team").selectOption("BUF");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await expect(page.getByRole("status"), "focus moves to the result").toBeFocused();
  await expect(page.getByRole("link", { name: "Bills Mafia 🦬" })).toBeVisible(); // header updated
  // The form shows what was saved (trimmed), not the old values.
  await expect(page.getByLabel("Display name")).toHaveValue("Bills Mafia 🦬");
  await expect(page.getByLabel("Favourite team")).toHaveValue("BUF");

  await page.reload();
  await expect(page.getByLabel("Display name")).toHaveValue("Bills Mafia 🦬");
  await expect(page.getByLabel("Favourite team")).toHaveValue("BUF");
});

test("an expired access token is refreshed by the proxy, and the user stays signed in", async ({ page, context }) => {
  await signIn(page, "refresh");
  const cookies = await authCookies(context);
  // The surgery below assumes the whole session is in one cookie (no .0/.1 chunks).
  expect(cookies, "expected one unchunked session cookie").toHaveLength(1);
  const [session] = cookies;

  // @supabase/ssr stores the session as "base64-" + base64url(JSON). Mark the access token as
  // expired, so the next request must refresh it.
  const json = JSON.parse(Buffer.from(session!.value.replace(/^base64-/, ""), "base64url").toString("utf8"));
  json.expires_at = Math.floor(Date.now() / 1000) - 60;
  await context.addCookies([{ ...session!, value: `base64-${Buffer.from(JSON.stringify(json)).toString("base64url")}` }]);

  const response = await page.goto("/picks");
  expect(response?.status()).toBe(200);
  const setCookie = (await response!.headerValue("set-cookie")) ?? "";
  expect(setCookie).toMatch(/sb-.+-auth-token/);
  expect(setCookie.toLowerCase()).toContain("httponly");
  await expect(page.getByText(/Welcome/)).toBeVisible();
});

test.describe("A11: accessibility", () => {
  test("/login has no serious or critical axe issues and works by keyboard", async ({ page }) => {
    await page.goto("/login");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);

    // Keyboard only: Tab from the top of the page to the field (it must be reachable, with a
    // visible focus ring), type, press Enter.
    const email = page.getByLabel("Email");
    for (let presses = 0; presses < 10 && !(await email.evaluate((el) => el === document.activeElement)); presses++) {
      await page.keyboard.press("Tab");
    }
    await expect(email).toBeFocused();
    expect(await email.evaluate((el) => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none")).toBe(true);
    await page.keyboard.type(uniqueEmail("keyboard"));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status")).toContainText("Check your inbox");
  });

  test("/account has no serious or critical axe issues, including with an error showing", async ({ page }) => {
    await signIn(page, "a11");
    await page.goto("/account");
    await page.getByLabel("Display name").fill("x");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Use at least 2 characters.")).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });
});

test("security headers are on every page, and the pages run under the CSP", async ({ page }) => {
  // Any inline handler or source the policy forgot shows up as a console error.
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) violations.push(message.text());
  });
  for (const path of ["/", "/teams", "/auth/error"]) await page.goto(path);

  const response = await page.goto("/login");
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(violations).toEqual([]);
  const headers = response!.headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toContain("script-src-attr 'none'");
  expect(headers["strict-transport-security"]).toBe("max-age=31536000");
  // Session-dependent HTML streams into this page, so no shared cache may store it.
  expect(headers["cache-control"]).toMatch(/no-store|private/);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["x-powered-by"]).toBeUndefined();
});

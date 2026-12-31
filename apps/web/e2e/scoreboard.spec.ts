import AxeBuilder from "@axe-core/playwright";
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { adminClient } from "./support/db";

// M2b live scoreboard. Ids match PLAN-M2.md. The games are in season 2099, so they never mix
// with seeded or real ones.

const db = adminClient();
const WEEK_URL = "/?season=2099&week=1";
const base = { season: 2099, week: 1, season_type: "regular" };

test.beforeEach(async () => {
  await db.from("games").delete().eq("season", 2099);
  const { error } = await db.from("games").insert([
    { ...base, provider_id: "e2e-1", kickoff_at: "2099-09-13T17:00:00Z", status: "in_progress", home_team_id: "KC", away_team_id: "DEN", home_score: 7, away_score: 3, linescore: { home: [7], away: [3], home_ot: null, away_ot: null } },
    { ...base, provider_id: "e2e-2", kickoff_at: "2099-09-14T00:20:00Z", status: "scheduled", home_team_id: "GB", away_team_id: "CHI", home_score: null, away_score: null, linescore: null },
  ]);
  expect(error).toBeNull();
});
test.afterAll(async () => {
  await db.from("games").delete().eq("season", 2099);
});

const setHomeScore = async (score: number) => expect((await db.from("games").update({ home_score: score }).eq("provider_id", "e2e-1")).error).toBeNull();

test("A8: shows the week by day in the visitor's time zone, and the URL drives the week", async ({ browser }) => {
  const context = await browser.newContext({ timezoneId: "Europe/London", baseURL: "http://localhost:3000" });
  const page = await context.newPage();
  await page.goto(WEEK_URL);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Week 1");
  // 00:20 UTC is still Sunday evening in New York but Monday 1:20 AM in London.
  await expect(page.getByRole("region", { name: "Monday, September 14" }).getByText(/1:20 AM/)).toBeVisible();
  await expect(page.getByRole("article", { name: "Denver Broncos at Kansas City Chiefs" }).getByRole("row", { name: /Chiefs/ })).toContainText("7");

  await page.getByLabel("Week", { exact: true }).selectOption({ label: "Wild Card" });
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL("/?season=2099&week=19");
  await expect(page.getByText("No games are scheduled for Wild Card")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Week 1");
  await expect(page.getByLabel("Week", { exact: true })).toHaveValue("1");
  await context.close();
});

test("A9: a score change in the database appears without a reload", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|hydrat/i.test(message.text())) violations.push(message.text());
  });
  await page.goto(WEEK_URL);
  await expect(page.getByText("Scores update live")).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));

  await setHomeScore(14);
  await expect(page.getByRole("row", { name: /Chiefs/ }).getByRole("cell").last()).toHaveText("14", { timeout: 5_000 });
  await expect(page.getByRole("log")).toHaveText("Broncos 3, Chiefs 14");
  expect(await page.evaluate(() => "sameDocument" in window), "the page must not have reloaded").toBe(true);
  expect(violations).toEqual([]);
});

test("A9: scores arrive in the page's own HTML; without JavaScript there's a notice", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: "http://localhost:3000" });
  const page = await context.newPage();
  const html = await (await page.goto(WEEK_URL))!.text();
  expect(html).toContain("Denver Broncos at Kansas City Chiefs");
  const notice = page.locator("noscript"); // Playwright's text search skips <noscript>
  await expect(notice).toBeVisible();
  expect(await notice.textContent()).toContain("Scores need JavaScript");
  await context.close();
});

test("A10: a lost connection says so within 10 s, then recovers and catches up", async ({ page }) => {
  let blocked = false;
  const sockets: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/realtime\//, (socket) => {
    if (blocked) return void socket.close();
    sockets.push(socket);
    socket.connectToServer();
  });
  await page.goto(WEEK_URL);
  await expect(page.getByText("Scores update live")).toBeVisible({ timeout: 10_000 });

  blocked = true;
  await Promise.all(sockets.map((socket) => socket.close()));
  await expect(page.getByText(/Live updates paused/)).toBeVisible({ timeout: 10_000 });

  await setHomeScore(21); // nobody is listening, so only a refetch can bring this one
  blocked = false;
  await expect(page.getByText(/Live updates paused/)).toBeHidden({ timeout: 20_000 });
  await expect(page.getByRole("row", { name: /Chiefs/ }).getByRole("cell").last()).toHaveText("21");
});

test("A11: a week that can't exist gets an explanation, and the page passes axe", async ({ page }) => {
  await page.goto("/?season=2026&week=99");
  await expect(page.getByRole("heading", { name: "That week doesn't exist" })).toBeVisible();

  await page.goto(WEEK_URL);
  await expect(page.getByText("Scores update live")).toBeVisible({ timeout: 10_000 });
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
});

import { expect, type BrowserContext, type Page } from "@playwright/test";

// Mailpit is the local fake inbox that Supabase sends its emails to.
const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

type MailpitSummary = { ID: string };

/** A fresh address per test, so tests never see each other's emails or users. */
export function uniqueEmail(label: string): string {
  return `e2e-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Waits for the newest email to `email` and returns the sign-in link inside it. */
export async function magicLinkFor(email: string): Promise<string> {
  let message: MailpitSummary | undefined;
  await expect
    .poll(
      async () => {
        const response = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
        const body = (await response.json()) as { messages?: MailpitSummary[] };
        message = body.messages?.[0];
        return Boolean(message);
      },
      { message: `no email for ${email} in Mailpit`, timeout: 15_000 },
    )
    .toBe(true);

  const detail = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${message!.ID}`)).json()) as { HTML: string };
  // The link Supabase puts in the email: /auth/v1/verify?token=…&redirect_to=…
  const href = detail.HTML.match(/href="([^"]*\/auth\/v1\/verify[^"]*)"/)?.[1];
  if (!href) throw new Error(`no sign-in link in the email to ${email}`);
  return href.replaceAll("&amp;", "&");
}

/** Requests a magic link on /login and returns it. Leaves the page on the "check your inbox" state. */
export async function requestMagicLink(page: Page, email: string, path = "/login"): Promise<string> {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("status")).toContainText("Check your inbox");
  return magicLinkFor(email);
}

/** Signs in as a new user and returns the email used. Ends on the page sign-in sent them to. */
export async function signIn(page: Page, label: string, path = "/login"): Promise<string> {
  const email = uniqueEmail(label);
  const link = await requestMagicLink(page, email, path);
  await page.goto(link);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  return email;
}

/** The Supabase session cookie(s): sb-<project>-auth-token, possibly split into .0, .1… chunks. */
export async function authCookies(context: BrowserContext) {
  return (await context.cookies()).filter((cookie) => /^sb-.+-auth-token(\.\d+)?$/.test(cookie.name));
}

// Where to send someone after sign-in. `next` comes from the URL, so an attacker controls it:
// "/auth/callback?next=//evil.example" would bounce a freshly signed-in user to a phishing
// page. Only same-site paths survive; anything else becomes the fallback.
//
// Supabase's sample callback only checks next.startsWith("/"), which lets "//evil.example"
// (a protocol-relative URL) and "/\evil.example" (browsers treat \ as /) through.

const BASE = "http://same-site.invalid";

// A path on this site: one leading slash, and no backslashes or control characters (tabs and
// newlines are stripped by URL parsers, which can turn "/\t/evil.example" into "//evil.example").
function isSitePath(value: string): boolean {
  return value.startsWith("/") && !value.startsWith("//") && !/[\\\u0000-\u001f\u007f]/.test(value);
}

export function safeNext(next: string | null | undefined, fallback = "/"): string {
  if (!next || next.length > 512) return fallback;

  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return fallback; // malformed %-encoding
  }
  if (!isSitePath(next) || !isSitePath(decoded)) return fallback;

  // Normalise with the parser browsers use, then check the result again: removing dot segments
  // can create a new leading "//" ("/.//evil.example" becomes "//evil.example").
  const url = new URL(next, BASE);
  const result = `${url.pathname}${url.search}${url.hash}`;
  return url.origin === BASE && isSitePath(result) ? result : fallback;
}

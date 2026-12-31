import type { NextRequest } from "next/server";
import { isApiPath, passApiRequest } from "@/lib/api/proxy";
import { updateSession } from "@/lib/supabase/proxy";

// Next.js 16 runs this before matching routes (it was called "middleware" before v16).
// The logic lives in lib/supabase/proxy.ts so it can be unit-tested.
export function proxy(request: NextRequest) {
  // The API has no sign-in, and a response a CDN may store must never set a visitor's cookies.
  if (isApiPath(request.nextUrl.pathname)) return passApiRequest(request);
  return updateSession(request);
}

export const config = {
  matcher: [
    // Skip build assets, image optimisation, the favicon and image files: they need no session.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

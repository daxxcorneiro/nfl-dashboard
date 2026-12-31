import { NextResponse, type NextRequest } from "next/server";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/request-id";

export const isApiPath = (pathname: string): boolean => pathname === "/api" || pathname.startsWith("/api/");

/** Gives an API request its id and nothing else: no session, no cookies. The route sends the id back. */
export function passApiRequest(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, resolveRequestId(headers.get(REQUEST_ID_HEADER)));
  headers.delete("cookie");
  return NextResponse.next({ request: { headers } });
}

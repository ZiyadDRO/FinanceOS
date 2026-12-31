import { NextResponse, type NextRequest } from "next/server";
import { isValidToken, SESSION_COOKIE } from "@/lib/session";

// Sends signed-out visitors to the sign-in page. The API checks for itself too (lib/api.ts).

const OPEN = new Set(["/login", "/api/auth/login", "/api/health"]);

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (OPEN.has(pathname)) return NextResponse.next();
  if (await isValidToken(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|sw\\.js|offline\\.html|manifest\\.webmanifest|icon|apple-icon|favicon\\.ico).*)"],
};

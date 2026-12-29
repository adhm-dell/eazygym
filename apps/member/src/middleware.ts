import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const memberRefreshToken = request.cookies.get("member_refresh_token")?.value;
  const isLoginRoute = request.nextUrl.pathname.startsWith("/login");

  // Strictly require member-scoped session cookie (prevents Staff/Coach cookies from opening Member Portal)
  if (!memberRefreshToken && !isLoginRoute) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // If already logged in as member and visiting login page, redirect to /
  if (memberRefreshToken && isLoginRoute) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|manifest.json).*)"],
};


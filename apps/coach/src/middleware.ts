import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const coachRefreshToken = request.cookies.get("coach_refresh_token")?.value;
  const isLoginRoute = request.nextUrl.pathname.startsWith("/login");

  // Strictly require coach-scoped session cookie (prevents Admin/Reception/Member cookies from opening Coach Portal)
  if (!coachRefreshToken && !isLoginRoute) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // If already logged in as coach and visiting login page, redirect to /
  if (coachRefreshToken && isLoginRoute) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};


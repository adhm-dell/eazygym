import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isPublicMarketingRoute =
    pathname === "/landing" || pathname.startsWith("/landing/");

  // Public sales landing & self-subscribe page is ALWAYS accessible without login
  if (isPublicMarketingRoute) {
    return NextResponse.next();
  }

  const staffRefreshToken = request.cookies.get("staff_refresh_token")?.value;
  const staffToken = request.cookies.get("staff_token")?.value;
  const hasAuth = Boolean(staffRefreshToken || staffToken);
  const isLoginRoute = pathname.startsWith("/login");

  // Strictly require staff-scoped session cookie (prevents Coach/Member cookies from opening Staff Portal)
  if (!hasAuth && !isLoginRoute) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // If already logged in as staff and visiting login page, redirect to /
  if (hasAuth && isLoginRoute) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};


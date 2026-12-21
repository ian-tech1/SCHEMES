import { NextRequest, NextResponse } from "next/server";
export function middleware(request: NextRequest) {
  if (request.method === "OPTIONS" && (request.nextUrl.pathname.startsWith("/api/v1/") || request.nextUrl.pathname.startsWith("/v1/"))) {
    return new NextResponse(null, { status: 204 });
  }
  return NextResponse.next();
}
export const config = { matcher: ["/api/v1/:path*", "/v1/:path*"] };

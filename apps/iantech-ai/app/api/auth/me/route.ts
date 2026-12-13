import { NextRequest, NextResponse } from "next/server";
import { userFromRequest } from "@/lib/auth";

export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  try {
    const user = await userFromRequest(request);
    return NextResponse.json({ user: user ? { userId: user.userId, email: user.email, displayName: user.displayName, role: user.role } : null }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ user: null }, { headers: { "cache-control": "no-store" } });
  }
}

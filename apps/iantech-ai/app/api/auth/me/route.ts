import { NextRequest, NextResponse } from "next/server";
import { userFromRequest } from "@/lib/auth";
import { registrationEnabled, smtpConfigured } from "@/lib/local-auth";

export const runtime = "nodejs";

/**
 * Current session user. `role` drives the UI: admins get user/provider
 * management; non-admins get self-service scoped to their own account
 * (own API keys, documents and knowledge collections — enforced server-side
 * by owner checks in those routes, not by hiding UI).
 */
export async function GET(request: NextRequest) {
  try {
    const user = await userFromRequest(request);
    return NextResponse.json({
      user: user ? {
        userId: user.userId,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        status: user.status,
        emailVerified: user.emailVerified,
        isAdmin: user.role === "admin",
        capabilities: user.role === "admin"
          ? ["admin:users", "admin:audit", "admin:providers", "self:keys", "self:documents", "self:knowledge"]
          : ["self:keys", "self:documents", "self:knowledge", "self:account"],
      } : null,
      registrationEnabled: registrationEnabled(),
      emailDeliveryConfigured: smtpConfigured(),
    }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ user: null }, { headers: { "cache-control": "no-store" } });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { runUtilityTool, ToolError, utilityTools } from "@/lib/utility-tools";

export const runtime = "nodejs";

/**
 * Public, key-free utility tools: GET /api/tools?tool=hash&text=hello
 * Pure local computation — no provider, no database, nothing stored.
 * Inputs travel in the query string, so never send secrets here.
 * With no `tool` parameter, returns the tool catalogue.
 */
export async function GET(request: NextRequest) {
  const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  const tool = request.nextUrl.searchParams.get("tool");
  if (!tool) {
    return NextResponse.json(
      {
        service: "IAN TECH AI",
        endpoint: "/api/tools",
        auth: "none (public)",
        usage: "GET /api/tools?tool=<name>&<params>",
        warning: "Parameters travel in the URL query string. Do not send secrets or real passwords.",
        tools: utilityTools,
      },
      { headers },
    );
  }
  try {
    const result = runUtilityTool(tool, request.nextUrl.searchParams);
    return NextResponse.json({ tool, auth: "none (public)", result }, { headers });
  } catch (error) {
    if (error instanceof ToolError) return jsonError(error.message, error.status, "invalid_tool_request", headers);
    return jsonError("Tool failed unexpectedly.", 500, "tool_error", headers);
  }
}

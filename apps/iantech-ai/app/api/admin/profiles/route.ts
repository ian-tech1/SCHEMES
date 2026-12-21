import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { isResponse, requireAdmin } from "@/lib/auth";
import { execute, rows } from "@/lib/db";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { ProfileInputSchema } from "./schema";

export const runtime = "nodejs";


/** Own instruction profiles only (previously listed every admin's profiles). */
export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const data = await rows(
      "SELECT id,name,task_type,identity_text,system_instructions,style_text,response_format,language,subject_rules,curriculum_rules,document_rules,collection_ids,provider_id,model,is_default,created_at,updated_at FROM instruction_profiles WHERE created_by=? ORDER BY is_default DESC,name ASC",
      [user.userId],
    );
    return NextResponse.json({ data }, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("Instruction profiles unavailable.", 503, "service_unavailable");
  }
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (isResponse(user)) return user;
  try {
    const b = ProfileInputSchema.parse(await request.json());
    const id = randomUUID();
    await execute(
      "INSERT INTO instruction_profiles (id,name,task_type,identity_text,system_instructions,style_text,response_format,language,subject_rules,curriculum_rules,document_rules,collection_ids,provider_id,model,is_default,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [id, b.name, b.taskType, b.identityText, b.systemInstructions, b.styleText, b.responseFormat, b.language, b.subjectRules, b.curriculumRules, b.documentRules, JSON.stringify(b.collectionIds), b.providerId, b.model, b.isDefault ? 1 : 0, user.userId],
    );
    if (b.isDefault) {
      // Default is per-owner and per task type, not global.
      await execute(
        "UPDATE instruction_profiles SET is_default=0 WHERE created_by=? AND task_type=? AND id<>?",
        [user.userId, b.taskType, id],
      );
    }
    await audit("profile.created", user.userId, "profile", id, { name: b.name, taskType: b.taskType });
    return NextResponse.json({ id, ok: true }, { status: 201 });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message.slice(0, 500) : "Invalid profile.", 400, "invalid_request");
  }
}

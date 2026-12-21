import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { execute, rows } from "@/lib/db";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { ProfileInputSchema } from "../schema";

export const runtime = "nodejs";

async function authed(request: NextRequest, id: string) {
  if (!z.string().uuid().safeParse(id).success) return { error: jsonError("Invalid profile ID.", 400, "invalid_request") };
  const user = await requireAdmin(request);
  if (isResponse(user)) return { error: user };
  return { user };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await authed(request, id);
  if (error || !user) return error;
  const [profile] = await rows(
    "SELECT id,name,task_type,identity_text,system_instructions,style_text,response_format,language,subject_rules,curriculum_rules,document_rules,collection_ids,provider_id,model,is_default,created_at,updated_at FROM instruction_profiles WHERE id=? AND created_by=? LIMIT 1",
    [id, user.userId],
  ).catch(() => []);
  if (!profile) return jsonError("Instruction profile not found.", 404, "not_found");
  return NextResponse.json({ data: profile }, { headers: { "cache-control": "no-store" } });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await authed(request, id);
  if (error || !user) return error;
  let b: z.infer<typeof ProfileInputSchema>;
  try {
    b = ProfileInputSchema.parse(await request.json());
  } catch (err) {
    return jsonError(err instanceof Error ? err.message.slice(0, 500) : "Invalid profile.", 400, "invalid_request");
  }
  const result = await execute(
    "UPDATE instruction_profiles SET name=?,task_type=?,identity_text=?,system_instructions=?,style_text=?,response_format=?,language=?,subject_rules=?,curriculum_rules=?,document_rules=?,collection_ids=?,provider_id=?,model=?,is_default=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND created_by=?",
    [b.name, b.taskType, b.identityText, b.systemInstructions, b.styleText, b.responseFormat, b.language, b.subjectRules, b.curriculumRules, b.documentRules, JSON.stringify(b.collectionIds), b.providerId, b.model, b.isDefault ? 1 : 0, id, user.userId],
  ).catch(() => null);
  if (!result?.affectedRows) return jsonError("Instruction profile not found.", 404, "not_found");
  if (b.isDefault) {
    await execute(
      "UPDATE instruction_profiles SET is_default=0 WHERE created_by=? AND task_type=? AND id<>?",
      [user.userId, b.taskType, id],
    );
  }
  await audit("profile.updated", user.userId, "profile", id, { name: b.name, taskType: b.taskType });
  return NextResponse.json({ id, ok: true });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await authed(request, id);
  if (error || !user) return error;
  const result = await execute(
    "DELETE FROM instruction_profiles WHERE id=? AND created_by=?",
    [id, user.userId],
  ).catch(() => null);
  if (!result?.affectedRows) return jsonError("Instruction profile not found.", 404, "not_found");
  await audit("profile.deleted", user.userId, "profile", id);
  return NextResponse.json({ ok: true, id });
}

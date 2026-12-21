import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdmin, isResponse, requireUser } from "@/lib/auth";
import { execute, rows } from "@/lib/db";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import {
  canManageCollection, canReadCollection, hasKnowledgeV2, listCollectionShares,
  loadCollection, setCollectionShares,
} from "@/lib/knowledge/store";

export const runtime = "nodejs";

const taskEnum = z.enum(["scheme", "lesson-plan", "notes", "revision", "examination", "marking-scheme", "report", "school-document", "general"]);
const patchSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().max(2000).optional(),
  allowedTasks: z.array(taskEnum).min(1).max(9).optional(),
  visibility: z.enum(["private", "shared"]).optional(),
  sharedWith: z.array(z.string().trim().min(3).max(254)).max(50).optional(),
}).strict();

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  const { id } = await params;
  const collection = await loadCollection(id).catch(() => null);
  if (!collection || !(await canReadCollection(collection, user))) {
    return jsonError("Knowledge collection not found.", 404, "not_found");
  }
  const documents = await rows(
    "SELECT id,filename,mime_type,file_size,sha256,status,error_message,created_at FROM knowledge_documents WHERE collection_id=? ORDER BY created_at DESC",
    [id],
  );
  return NextResponse.json({
    data: {
      ...collection,
      is_owner: collection.created_by === user.userId,
      can_manage: canManageCollection(collection, user),
      shared_with: await listCollectionShares(id),
      documents,
    },
  }, { headers: { "cache-control": "no-store" } });
}

export async function PATCH(request: NextRequest, { params }: Context) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  const { id } = await params;
  const collection = await loadCollection(id).catch(() => null);
  if (!collection) return jsonError("Knowledge collection not found.", 404, "not_found");
  if (!canManageCollection(collection, user)) return jsonError("Only the collection owner or an administrator can change this collection.", 403, "forbidden");
  try {
    const body = patchSchema.parse(await request.json());
    if (body.visibility === "shared" && !isAdmin(user)) {
      return jsonError("Only administrators can publish a collection to everyone. Share it with named users instead.", 403, "forbidden");
    }
    const v2 = await hasKnowledgeV2();
    const sets: string[] = [];
    const values: unknown[] = [];
    if (body.name !== undefined) { sets.push("name=?"); values.push(body.name); }
    if (body.description !== undefined) { sets.push("description=?"); values.push(body.description); }
    if (body.allowedTasks !== undefined) { sets.push("allowed_tasks=?"); values.push(JSON.stringify(body.allowedTasks)); }
    if (body.visibility !== undefined && v2) { sets.push("visibility=?"); values.push(body.visibility); }
    if (sets.length) {
      await execute(`UPDATE knowledge_collections SET ${sets.join(",")},updated_at=CURRENT_TIMESTAMP WHERE id=?`, [...values, id]);
    }
    const sharedWith = body.sharedWith !== undefined && v2
      ? await setCollectionShares(id, user.userId, body.sharedWith)
      : await listCollectionShares(id);
    await audit("knowledge.collection_updated", user.userId, "collection", id, {
      fields: Object.keys(body), visibility: body.visibility, sharedWith: sharedWith.length,
    });
    return NextResponse.json({ ok: true, sharedWith });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Invalid collection update.", 400, "invalid_request");
  }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  const { id } = await params;
  const collection = await loadCollection(id).catch(() => null);
  if (!collection) return jsonError("Knowledge collection not found.", 404, "not_found");
  if (!canManageCollection(collection, user)) return jsonError("Only the collection owner or an administrator can delete this collection.", 403, "forbidden");
  // Documents and chunks cascade via foreign keys.
  await execute("DELETE FROM knowledge_collections WHERE id=?", [id]);
  await audit("knowledge.collection_deleted", user.userId, "collection", id, { name: collection.name, owner: collection.created_by });
  return NextResponse.json({ ok: true });
}

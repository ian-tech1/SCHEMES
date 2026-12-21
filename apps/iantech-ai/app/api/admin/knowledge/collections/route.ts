import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdmin, isResponse, requireUser } from "@/lib/auth";
import { execute, rows } from "@/lib/db";
import { audit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { hasKnowledgeV2, listCollectionShares, readableCollectionSql, setCollectionShares } from "@/lib/knowledge/store";

export const runtime = "nodejs";

/**
 * Knowledge collections. Despite the /admin/ path (kept for compatibility),
 * any signed-in user manages their OWN collections here (self-service);
 * admins see and may manage all collections. Sharing: `visibility:"shared"`
 * publishes read access to every signed-in user / API-key owner (the usual
 * admin-published library), `sharedWith` grants read access to named users
 * (email or user ID). Private collections are owner-only.
 */
const taskEnum = z.enum(["scheme", "lesson-plan", "notes", "revision", "examination", "marking-scheme", "report", "school-document", "general"]);
const schema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().max(2000).default(""),
  allowedTasks: z.array(taskEnum).min(1).max(9).default(["general"]),
  visibility: z.enum(["private", "shared"]).default("private"),
  sharedWith: z.array(z.string().trim().min(3).max(254)).max(50).default([]),
}).strict();

export async function GET(request: NextRequest) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  try {
    const v2 = await hasKnowledgeV2();
    const access = v2
      ? readableCollectionSql(user.userId, isAdmin(user))
      : { sql: "c.created_by=?", params: [user.userId] };
    const data = await rows<Record<string, unknown>>(
      `SELECT c.id,c.name,c.description,c.allowed_tasks,c.created_by,c.created_at,c.updated_at,
              ${v2 ? "c.visibility" : "'private' AS visibility"},
              u.email AS owner_email,u.display_name AS owner_name,
              COUNT(DISTINCT d.id) AS documents,
              COALESCE(SUM(d.file_size),0) AS stored_bytes
         FROM knowledge_collections c
         LEFT JOIN knowledge_documents d ON d.collection_id=c.id
         LEFT JOIN app_users u ON u.user_id=c.created_by
        WHERE ${access.sql}
        GROUP BY c.id,u.email,u.display_name
        ORDER BY c.created_at DESC`,
      access.params,
    );
    const withShares = await Promise.all(data.map(async (collection) => ({
      ...collection,
      is_owner: collection.created_by === user.userId,
      can_manage: isAdmin(user) || collection.created_by === user.userId,
      shared_with: v2 ? await listCollectionShares(String(collection.id)) : [],
    })));
    return NextResponse.json({ data: withShares }, { headers: { "cache-control": "no-store" } });
  } catch {
    return jsonError("Knowledge collections unavailable.", 503, "service_unavailable");
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser(request);
  if (isResponse(user)) return user;
  try {
    const body = schema.parse(await request.json());
    if (body.visibility === "shared" && !isAdmin(user)) {
      return jsonError("Only administrators can publish a collection to everyone. Share it with named users instead.", 403, "forbidden");
    }
    const id = randomUUID();
    const v2 = await hasKnowledgeV2();
    if (v2) {
      await execute(
        "INSERT INTO knowledge_collections (id,name,description,allowed_tasks,created_by,visibility) VALUES (?,?,?,?,?,?)",
        [id, body.name, body.description, JSON.stringify(body.allowedTasks), user.userId, body.visibility],
      );
    } else {
      await execute(
        "INSERT INTO knowledge_collections (id,name,description,allowed_tasks,created_by) VALUES (?,?,?,?,?)",
        [id, body.name, body.description, JSON.stringify(body.allowedTasks), user.userId],
      );
    }
    const sharedWith = v2 && body.sharedWith.length ? await setCollectionShares(id, user.userId, body.sharedWith) : [];
    await audit("knowledge.collection_created", user.userId, "collection", id, {
      name: body.name, visibility: body.visibility, sharedWith: sharedWith.length,
    });
    return NextResponse.json({ id, ok: true, visibility: body.visibility, sharedWith }, { status: 201 });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Invalid collection.", 400, "invalid_request");
  }
}

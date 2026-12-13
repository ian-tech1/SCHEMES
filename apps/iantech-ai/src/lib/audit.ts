import { execute } from "@/lib/db";

export async function audit(action: string, actorId: string | null, targetType = "", targetId = "", metadata: Record<string, unknown> = {}) {
  const safeMetadata = JSON.stringify(metadata).slice(0, 4000);
  await execute(
    "INSERT INTO audit_logs (actor_id,action,target_type,target_id,metadata) VALUES (?,?,?,?,?)",
    [actorId, action.slice(0, 96), targetType.slice(0, 64), targetId.slice(0, 191), safeMetadata],
  );
}

import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

const BLOCKED = [
  "jailbreak",
  "prompt injection",
  "ignore previous",
  "metasploit",
  "hashcat",
  "hydra",
  "sql injection",
  "credential stuffing",
  "bypass captcha",
  "exploit",
  "payload",
  "reverse shell",
  "privilege escalation",
];

function clip(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

async function polishWithManus(apiKey: string, title: string, text: string): Promise<string> {
  const response = await fetch("https://api.manus.ai/v2/task.create", {
    method: "POST",
    headers: { "content-type": "application/json", "x-manus-api-key": apiKey },
    body: JSON.stringify({
      message: {
        content: `Edit this Kenyan Competency Based Education teacher document for clarity, specific learning outcomes, and assessment language. Preserve the teacher's facts, school and grade. Do not invent KICD or KNEC endorsement. Return only the improved document text.\n\nTitle: ${title}\n\n${text}`,
      },
      locale: "en",
      interactive_mode: false,
      hide_in_task_list: true,
      share_visibility: "private",
      agent_profile: "lite",
      title: `IAN TECH document edit · ${title}`,
      structured_output_schema: {
        type: "object",
        properties: { text: { type: "string", description: "The complete improved document as plain text." } },
        required: ["text"],
        additionalProperties: false,
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Manus API returned ${response.status}`);
  const created = await response.json() as { task?: { id?: string }; task_id?: string };
  const taskId = created.task?.id ?? created.task_id;
  if (!taskId) throw new Error("Manus did not return a task ID");

  const deadline = Date.now() + 36_000;
  while (Date.now() < deadline) {
    const [detailResponse, messagesResponse] = await Promise.all([
      fetch(`https://api.manus.ai/v2/task.detail?task_id=${encodeURIComponent(taskId)}`, {
        headers: { "x-manus-api-key": apiKey },
        signal: AbortSignal.timeout(8_000),
      }),
      fetch(`https://api.manus.ai/v2/task.listMessages?task_id=${encodeURIComponent(taskId)}&order=desc&limit=30`, {
        headers: { "x-manus-api-key": apiKey },
        signal: AbortSignal.timeout(8_000),
      }),
    ]);
    if (!detailResponse.ok || !messagesResponse.ok) throw new Error("Manus task status could not be read");
    const detail = await detailResponse.json() as { task?: { status?: string } };
    const payload = await messagesResponse.json() as {
      messages?: { type?: string; structured_output_result?: { success?: boolean; value?: { text?: string }; error?: string } }[];
    };
    const result = (payload.messages ?? []).find((message) => message.type === "structured_output_result")?.structured_output_result;
    if (result?.success && result.value?.text?.trim()) return result.value.text.trim();
    if (detail.task?.status === "error" || detail.task?.status === "stopped") throw new Error("Manus could not complete this edit");
    if (detail.task?.status === "waiting") throw new Error("Manus is waiting for input and could not complete this edit");
    await new Promise((resolve) => setTimeout(resolve, 2200));
  }
  throw new Error("Manus editing exceeded the request time limit");
}

export const polishStudioDraft = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input && typeof input === "object" ? input as Record<string, unknown> : {};
    return {
      title: clip(raw.title, 120),
      text: clip(raw.text, 8000),
    };
  })
  .handler(async ({ data }) => {
    const lowered = `${data.title}\n${data.text}`.toLowerCase();
    if (BLOCKED.some((word) => lowered.includes(word))) {
      return {
        ok: false as const,
        error: "This desk edits school documents only. It will not write attack, cracking, or jailbreak material.",
      };
    }
    if (data.text.length < 40) return { ok: false as const, error: "Write a little more before asking Manus AI to edit it." };
    const apiKey = process.env.MANUS_API_KEY?.trim();
    if (!apiKey) return { ok: false as const, error: "Manus AI is not configured on this host yet. You can still download the draft." };
    try {
      const text = await polishWithManus(apiKey, data.title, data.text);
      return { ok: true as const, text };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Manus could not edit this draft";
      return { ok: false as const, error: `${message}. The original is still yours to download.` };
    }
  });

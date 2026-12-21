import { NextRequest, NextResponse } from "next/server";
import { POST as chatCompletions } from "../chat/completions/route";
import {
  chatToResponsesObject, conversationIdToResponseId, errorToOpenAiResponse,
  parseOpenAiJson, responsesSchema, responsesToChatBody, type ResponsesBody,
} from "@/lib/openai-compat";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * OpenAI Responses API surface, implemented over Chat Completions.
 * previous_response_id continues the stored platform conversation (the
 * response ID encodes its UUID); store is always false.
 */
export async function POST(request: NextRequest) {
  let body: ResponsesBody;
  try {
    body = await parseOpenAiJson(request, responsesSchema);
  } catch (error) {
    return errorToOpenAiResponse(error, 400);
  }
  let chatBody;
  try {
    chatBody = responsesToChatBody(body);
  } catch (error) {
    return errorToOpenAiResponse(error, 400);
  }
  const internal = new NextRequest(new URL("/api/v1/chat/completions", request.url), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(request.headers.get("authorization") ? { authorization: request.headers.get("authorization")! } : {}),
      ...(request.headers.get("x-api-key") ? { "x-api-key": request.headers.get("x-api-key")! } : {}),
    },
    body: JSON.stringify(chatBody),
  });
  const chatResponse = await chatCompletions(internal);
  const requestId = chatResponse.headers.get("x-request-id") || "";
  const headers: Record<string, string> = { "cache-control": "no-store", ...(requestId ? { "x-request-id": requestId } : {}) };

  if (!chatResponse.ok) {
    const text = await chatResponse.text();
    return new Response(text, { status: chatResponse.status, headers: { "content-type": "application/json", ...headers } });
  }
  if (!body.stream) {
    const chat = await chatResponse.json();
    return NextResponse.json(chatToResponsesObject(chat, body), { headers });
  }
  return streamResponses(chatResponse, body, headers);
}

function streamResponses(chatResponse: Response, body: ResponsesBody, headers: Record<string, string>): Response {
  const conversationId = chatResponse.headers.get("x-conversation-id") || "";
  const model = chatResponse.headers.get("x-model") || body.model || "";
  const responseId = conversationId ? conversationIdToResponseId(conversationId) : `resp_${Date.now()}`;
  const itemId = `msg_${responseId.slice(5, 29)}`;
  const encoder = new TextEncoder();
  const reader = chatResponse.body!.getReader();
  const decoder = new TextDecoder();
  let sequence = 0;
  let text = "";
  let usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number } | undefined;
  let partial = "";
  let started = false;

  const baseResponse = (status: string, output: unknown[]) => ({
    id: responseId, object: "response", created_at: Math.floor(Date.now() / 1000), status, model,
    output, parallel_tool_calls: body.parallel_tool_calls ?? true,
    previous_response_id: body.previous_response_id ?? null, store: false,
    temperature: body.temperature ?? null, top_p: body.top_p ?? null,
    max_output_tokens: body.max_output_tokens ?? null,
    text: body.text ?? { format: { type: "text" } },
    tool_choice: body.tool_choice ?? "auto", tools: body.tools ?? [],
    truncation: body.truncation ?? "disabled", metadata: body.metadata ?? {},
    instructions: body.instructions ?? null, reasoning: body.reasoning ?? null,
  });

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const emit = (type: string, payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: sequence++, ...payload })}\n\n`));
      };
      if (!started) {
        started = true;
        emit("response.created", { response: baseResponse("in_progress", []) });
        emit("response.in_progress", { response: baseResponse("in_progress", []) });
        emit("response.output_item.added", { output_index: 0, item: { id: itemId, type: "message", status: "in_progress", role: "assistant", content: [] } });
        emit("response.content_part.added", { item_id: itemId, output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } });
      }
      try {
        const { done, value } = await reader.read();
        if (done) {
          const item = { id: itemId, type: "message", status: "completed", role: "assistant", content: [{ type: "output_text", text, annotations: [] }] };
          emit("response.output_text.done", { item_id: itemId, output_index: 0, content_index: 0, text });
          emit("response.content_part.done", { item_id: itemId, output_index: 0, content_index: 0, part: { type: "output_text", text, annotations: [] } });
          emit("response.output_item.done", { output_index: 0, item });
          emit("response.completed", {
            response: {
              ...baseResponse("completed", [item]),
              output_text: text,
              usage: usage ? {
                input_tokens: usage.prompt_tokens, input_tokens_details: { cached_tokens: 0 },
                output_tokens: usage.completion_tokens, output_tokens_details: { reasoning_tokens: 0 },
                total_tokens: usage.total_tokens,
              } : null,
            },
          });
          controller.close();
          return;
        }
        partial += decoder.decode(value, { stream: true });
        const lines = partial.split("\n");
        partial = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          try {
            const chunk = JSON.parse(data) as { choices?: { delta?: { content?: string } }[]; usage?: typeof usage; error?: { message: string } };
            if (chunk.usage) usage = chunk.usage;
            const delta = chunk.choices?.[0]?.delta?.content || "";
            if (delta) {
              text += delta;
              emit("response.output_text.delta", { item_id: itemId, output_index: 0, content_index: 0, delta });
            }
            if (chunk.error) emit("error", { message: chunk.error.message, code: "stream_error", param: null });
          } catch { /* Ignore keepalives. */ }
        }
      } catch {
        emit("error", { message: "Upstream response stream interrupted.", code: "stream_error", param: null });
        controller.close();
      }
    },
    async cancel() {
      await reader.cancel().catch(() => undefined);
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", ...headers },
  });
}

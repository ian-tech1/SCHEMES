import type { ChatMessage } from "@/lib/provider";

/**
 * Merge stored conversation history with an incoming request.
 * OpenAI-style clients resend full history each turn; append-style clients
 * send only new messages. If the incoming list starts with the stored
 * history verbatim, only the suffix is new. Otherwise every incoming
 * message is treated as new and appended after the stored history, so the
 * model always sees prior turns and nothing is stored twice.
 */
export function mergeConversationHistory(stored: ChatMessage[], incoming: ChatMessage[]): { providerMessages: ChatMessage[]; newMessages: ChatMessage[] } {
  const isPrefix = stored.length > 0 && incoming.length >= stored.length && stored.every((message, index) => incoming[index]?.role === message.role && incoming[index]?.content === message.content);
  if (isPrefix) {
    const newMessages = incoming.slice(stored.length);
    return { providerMessages: incoming, newMessages };
  }
  return { providerMessages: [...stored, ...incoming], newMessages: incoming };
}

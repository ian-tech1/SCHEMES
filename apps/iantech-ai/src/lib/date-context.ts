/** Current-date grounding injected into every chat/document system context. */
export function dateContextLine(now = new Date(), timeZone = process.env.PLATFORM_TIMEZONE || "Africa/Nairobi"): string {
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZoneName: "short" });
  return `Current date and time: ${fmt.format(now)} (${timeZone}). Use this as today's date. Never guess or invent the current date; if asked, answer from this line.`;
}
export function withDateContext<T extends { role: string; content: unknown }>(messages: T[], now = new Date()): T[] {
  const line = dateContextLine(now);
  const idx = messages.findIndex((m) => m.role === "system" && typeof m.content === "string");
  if (idx >= 0) {
    if ((messages[idx].content as string).includes("Current date and time:")) return messages;
    return messages.map((m, i) => i === idx ? { ...m, content: `${line}\n\n${m.content as string}` } : m);
  }
  return [{ role: "system", content: line } as T, ...messages];
}

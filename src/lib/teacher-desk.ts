// Original teacher-desk logic inspired by common Kenyan teacher-workflow
// patterns (document types, class memory, school roles, phone sign-in).
// No third-party content, wording, or data is reproduced here.

export const DOC_KINDS = [
  { id: "scheme", label: "Scheme of work", hint: "Week-by-week strand coverage for the term" },
  { id: "lesson", label: "Lesson plan", hint: "One lesson: outcomes, activities, assessment" },
  { id: "notes", label: "Lesson notes", hint: "Learner-facing notes from your own material" },
  { id: "cat", label: "CAT", hint: "Short continuous assessment with marking guide" },
  { id: "exam", label: "Exam paper", hint: "Full paper with sections and mark allocation" },
  { id: "records", label: "Records of work", hint: "What was taught, when, and remarks" },
  { id: "report-comments", label: "Report comments", hint: "Fair, specific learner report-card comments" },
  { id: "professional", label: "Professional document", hint: "Letters, memos and meeting notes for school" },
] as const;
export type DocKind = (typeof DOC_KINDS)[number]["id"];

export interface DocRequest { kind: DocKind; grade: number; subject: string; strand: string; weeks?: number }
export function docOutline(req: DocRequest): string[] {
  const base = [`Grade ${req.grade} ${req.subject} — ${req.strand}`];
  switch (req.kind) {
    case "scheme": return [...base, ...Array.from({ length: req.weeks ?? 12 }, (_, i) => `Week ${i + 1}: sub-strand, learning outcomes, activities, resources, assessment, reflection`)];
    case "lesson": return [...base, "Learning outcomes", "Introduction", "Lesson development", "Assessment", "Reflection"];
    case "notes": return [...base, "Learning objectives", "Key vocabulary", "Key points", "Worked examples", "Activities", "Assessment (with answer guide)", "Homework", "Summary"];
    case "cat": return [...base, "Instructions (time + total marks)", "Section A: objective questions (50%)", "Section B: short-answer questions (50%)", "Marking scheme with answer + award points for every question"];
    case "exam": return [...base, "Instructions (time + total marks)", "Section A: objective questions (40%)", "Section B: structured questions (40%)", "Section C: extended questions (20%)", "Marking scheme with answer + award points for every question"];
    case "records": return [...base, "Date taught", "Topic covered", "Learner response", "Remarks", "Next lesson"];
    case "report-comments": return [...base, "Strength shown this term", "Evidence from class work", "Area to improve", "Next step for learner and parent", "Class teacher comment", "Head teacher comment"];
    case "professional": return [...base, "Purpose", "Background", "Key points", "Decision / request", "Action owners and dates", "Closing"];
  }
}

// Class memory: tick topics as taught; progress survives on the device and
// can sync later. Pure functions so the UI stays a thin shell.
export interface ClassMemory { classId: string; taught: string[]; updatedAt: string }
export function tickTaught(mem: ClassMemory, topic: string, now = new Date()): ClassMemory {
  const taught = mem.taught.includes(topic) ? mem.taught.filter((t) => t !== topic) : [...mem.taught, topic];
  return { ...mem, taught, updatedAt: now.toISOString() };
}
export function coverage(mem: ClassMemory, topics: string[]): { done: number; total: number; percent: number; next?: string } {
  const done = topics.filter((t) => mem.taught.includes(t)).length;
  return { done, total: topics.length, percent: topics.length ? Math.round((done / topics.length) * 100) : 0, next: topics.find((t) => !mem.taught.includes(t)) };
}

export const PLANS = [
  { id: "free", name: "Free", priceKes: 0, unit: "1 document to try", features: ["1 free document", "Class memory tick-list", "Phone sign-in"] },
  { id: "solo", name: "Solo", priceKes: 250, unit: "per term", features: ["Schemes, lessons, notes, CATs, exams, records", "Class memory for your classes", "Downloads"] },
  { id: "pro", name: "Pro", priceKes: 600, unit: "per term", features: ["Everything in Solo", "More classes and subjects", "Priority generation"] },
  { id: "school", name: "School", priceKes: 300, unit: "per teacher per term", features: ["Head / BOM / SBA oversight views", "Parent progress summaries", "Whole-staff class memory"] },
] as const;

// Phone OTP sign-in idea: normalize Kenyan numbers; sending the code needs an
// SMS provider configured server-side — never fake a sent code in the UI.
export function normalizeKePhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, "");
  const m = digits.match(/^(?:\+?254|0)([17]\d{8})$/);
  return m ? `+254${m[1]}` : null;
}

export const ROLES = {
  teacher: ["create documents", "tick class memory", "view own classes"],
  head: ["view all classes", "approve schemes", "term coverage reports"],
  bom: ["view coverage summaries", "view staffing usage"],
  sba: ["moderate assessments", "view SBA records"],
  parent: ["view child progress summary", "receive term updates"],
} as const;
export type Role = keyof typeof ROLES;
export function can(role: Role, action: string): boolean {
  return (ROLES[role] as readonly string[]).includes(action);
}

// --- Improvements (original): pagination, search, offline download text ---
export function paginate<T>(items: T[], page: number, perPage = 6): { rows: T[]; pages: number; page: number } {
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const safe = Math.min(Math.max(1, page), pages);
  return { rows: items.slice((safe - 1) * perPage, safe * perPage), pages, page: safe };
}
export function searchTopics(topics: string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  return q ? topics.filter((t) => t.toLowerCase().includes(q)) : topics;
}
/** Offline-downloadable outline (Markdown/text) — works with no network. */
export function outlineMarkdown(req: DocRequest, outline: string[]): string {
  const title = DOC_KINDS.find((d) => d.id === req.kind)?.label ?? req.kind;
  return [`# ${title} — Grade ${req.grade} ${req.subject}`, `Strand: ${req.strand}`, "",
    ...outline.map((line, i) => `${i + 1}. ${line}`), "",
    "Generated offline in IAN TECH Schemes Teacher Desk. Check against the current KICD design before use."].join("\n");
}
export function classMemoryKey(classId: string): string {
  return `ian-class-memory:${classId.trim().toLowerCase().replace(/\s+/g, "-") || "my-class"}`;
}

// --- Library + trial (original, device-local; server entitlement stays
// authoritative for paid plans — this only remembers saved outlines and
// whether the free taste was used on this device) ---
export interface LibraryItem { id: string; title: string; kind: DocKind; grade: number; subject: string; savedAt: string; markdown: string }
export function libraryKey(): string { return "ian-teacher-library"; }
export function addToLibrary(items: LibraryItem[], item: LibraryItem, cap = 50): LibraryItem[] {
  return [item, ...items.filter((i) => i.id !== item.id)].slice(0, cap);
}
export function searchLibrary(items: LibraryItem[], query: string): LibraryItem[] {
  const q = query.trim().toLowerCase();
  return q ? items.filter((i) => `${i.title} ${i.subject} grade ${i.grade}`.toLowerCase().includes(q)) : items;
}
export interface TrialState { freeDocumentsUsed: number; startedAt: string }
export function trialStatus(state: TrialState, freeAllowance = 1): { remaining: number; exhausted: boolean } {
  const remaining = Math.max(0, freeAllowance - state.freeDocumentsUsed);
  return { remaining, exhausted: remaining === 0 };
}
export { useFreeDocument as consumeFreeDocument };
export function useFreeDocument(state: TrialState): TrialState {
  return { ...state, freeDocumentsUsed: state.freeDocumentsUsed + 1 };
}

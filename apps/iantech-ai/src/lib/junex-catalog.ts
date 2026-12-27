import { utilityTools } from "./utility-tools-meta";

/**
 * Junex-style API explorer catalogue for IAN TECH AI (original content).
 *
 * Honesty contract — every endpoint carries a status:
 * - "real": the route exists in this app today. Auth says what it needs.
 *   Some real AI routes still need a configured upstream provider before
 *   they can answer; that is stated in `note`, never hidden.
 * - "provider-needed": the route is NOT live. It is a proposed path that
 *   only becomes real once the named kind of licensed/authorized upstream
 *   provider is connected. Calling it today returns 404.
 * - "planned": the route is NOT live and no provider is chosen yet; it is
 *   on the roadmap. Calling it today returns 404.
 *
 * Nothing here copies another service's catalogue, branding or endpoints;
 * categories follow the common bot-API shape (AI, downloader, sticker…)
 * with IAN TECH AI's own routes and wording.
 */

export type JunexStatus = "real" | "provider-needed" | "planned";
export type JunexAuth = "public" | "api-key" | "session";

export type JunexCategory = { id: string; name: string; blurb: string };

export type JunexParam = { name: string; required: boolean; example: string; help?: string };

export type JunexEndpoint = {
  id: string;
  category: string;
  name: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  description: string;
  status: JunexStatus;
  auth: JunexAuth;
  /** Scope for api-key routes, e.g. "chat:completions". */
  scope?: string;
  params?: JunexParam[];
  /** Honest caveat: provider requirement, proposed-path warning, limits. */
  note?: string;
  tags: string[];
};

export const junexCategories: JunexCategory[] = [
  { id: "ai", name: "AI", blurb: "Chat, document generation, embeddings and knowledge-grounded answers." },
  { id: "image", name: "Image", blurb: "Image generation and image processing." },
  { id: "downloader", name: "Downloader", blurb: "Media download helpers for content you own or are licensed to fetch." },
  { id: "tools", name: "Tools", blurb: "Key-free utility tools that run locally on this server." },
  { id: "utility", name: "Utility", blurb: "Health, catalogue, models, usage and platform status." },
  { id: "weather", name: "Weather", blurb: "Forecasts and current conditions." },
  { id: "search", name: "Search", blurb: "Web, image and knowledge search." },
  { id: "social", name: "Social", blurb: "Social platform lookups and profile helpers." },
  { id: "sticker", name: "Sticker", blurb: "Sticker creation for WhatsApp and Telegram-style packs." },
  { id: "text", name: "Text", blurb: "Text transforms, statistics and language helpers." },
  { id: "audio", name: "Audio", blurb: "Speech synthesis, transcription and audio conversion." },
  { id: "convert", name: "Convert", blurb: "Unit, colour, date and document-format conversion." },
  { id: "news", name: "News", blurb: "Headlines and topic news feeds." },
  { id: "entertainment", name: "Entertainment", blurb: "Quotes, jokes, facts and other light content." },
  { id: "whatsapp", name: "WhatsApp", blurb: "Helpers for WhatsApp bots built on IAN TECH AI." },
  { id: "education", name: "Education", blurb: "CBC document types, generation and validation for Kenyan schools." },
];

const q = (name: string, example: string, help?: string, required = true): JunexParam => ({
  name, example, help, required,
});

const PROVIDER_NOTE = "Not live yet — proposed path. Needs a licensed/authorized upstream provider connected first; calling it today returns 404.";
const PLANNED_NOTE = "Not live yet — on the roadmap, no provider chosen. Calling it today returns 404.";
const AI_PROVIDER_NOTE = "Route is live, but it answers only when an upstream AI provider is configured for the platform.";

const toolEndpoints: JunexEndpoint[] = utilityTools.map((tool) => ({
  id: `tools-${tool.name}`,
  category: tool.name === "unit" || tool.name === "color" || tool.name === "timestamp" || tool.name === "date-diff"
    ? "convert"
    : tool.name === "case" || tool.name === "text-stats" || tool.name === "slug" || tool.name === "lorem"
      ? "text"
      : "tools",
  name: tool.name,
  method: "GET",
  path: `/api/tools?tool=${tool.name}`,
  description: tool.description,
  status: "real",
  auth: "public",
  params: tool.params.map((param) => q(param.name, param.example, param.help, param.required)),
  note: "No API key needed. Parameters travel in the URL — do not send secrets.",
  tags: ["utility", tool.name],
}));

export const junexEndpoints: JunexEndpoint[] = [
  // ---- AI (real routes) ----
  { id: "ai-chat", category: "ai", name: "Chat completions", method: "POST", path: "/api/v1/chat/completions", description: "OpenAI-compatible chat completions with streaming and optional knowledge grounding.", status: "real", auth: "api-key", scope: "chat:completions", params: [q("messages", "[{role:user,content:Explain fractions}]", "JSON body")], note: AI_PROVIDER_NOTE, tags: ["chat", "gpt", "assistant"] },
  { id: "ai-responses", category: "ai", name: "Responses", method: "POST", path: "/api/v1/responses", description: "OpenAI Responses-style endpoint for stateful, tool-ready interactions.", status: "real", auth: "api-key", scope: "chat:completions", params: [q("input", "Explain fractions", "JSON body")], note: AI_PROVIDER_NOTE, tags: ["responses", "chat"] },
  { id: "ai-generate", category: "ai", name: "Generate document", method: "POST", path: "/api/v1/generate", description: "Generate a structured educational or professional document (lesson plan, notes, scheme…).", status: "real", auth: "api-key", scope: "generate:documents", params: [q("type", "lesson-plan", "JSON body")], note: AI_PROVIDER_NOTE, tags: ["documents", "generate"] },
  { id: "ai-embeddings", category: "ai", name: "Embeddings", method: "POST", path: "/api/v1/embeddings", description: "Create text embeddings through a configured compatible provider.", status: "real", auth: "api-key", scope: "embeddings:create", params: [q("input", "fractions lesson", "JSON body")], note: AI_PROVIDER_NOTE, tags: ["embeddings", "vectors", "rag"] },
  { id: "ai-knowledge-chat", category: "ai", name: "Knowledge chat", method: "POST", path: "/api/v1/knowledge/chat", description: "Document-grounded chat: cited answers from your knowledge collections.", status: "real", auth: "api-key", scope: "knowledge:search + chat:completions", params: [q("query", "What does the policy say?", "JSON body")], note: AI_PROVIDER_NOTE, tags: ["rag", "knowledge", "citations"] },
  { id: "ai-translate", category: "ai", name: "Translate text", method: "POST", path: "/api/v1/translate", description: "Translate text between languages (including Kiswahili) via the chat provider.", status: "planned", auth: "api-key", scope: "chat:completions", params: [q("text", "Habari yako?", "JSON body"), q("to", "en", "Target language", false)], note: PLANNED_NOTE, tags: ["translate", "language", "swahili"] },
  { id: "ai-summarize", category: "ai", name: "Summarize text", method: "POST", path: "/api/v1/summarize", description: "Summarize a long text or document into key points.", status: "planned", auth: "api-key", scope: "chat:completions", params: [q("text", "Long article…", "JSON body")], note: PLANNED_NOTE, tags: ["summary", "summarize"] },

  // ---- Image ----
  { id: "image-generate", category: "image", name: "Generate image", method: "POST", path: "/api/v1/images/generations", description: "Generate an image from a prompt through a configured compatible provider.", status: "real", auth: "api-key", scope: "images:generate", params: [q("prompt", "A clean classroom infographic", "JSON body")], note: AI_PROVIDER_NOTE, tags: ["image", "generate", "dall-e"] },
  { id: "image-remove-bg", category: "image", name: "Remove background", method: "POST", path: "/api/v1/images/remove-background", description: "Remove the background from an uploaded image.", status: "provider-needed", auth: "api-key", scope: "images:generate", params: [q("image", "https://example.com/photo.jpg", "Image URL you own")], note: PROVIDER_NOTE, tags: ["background", "rembg", "cutout"] },
  { id: "image-upscale", category: "image", name: "Upscale image", method: "POST", path: "/api/v1/images/upscale", description: "Upscale and sharpen an image.", status: "provider-needed", auth: "api-key", scope: "images:generate", params: [q("image", "https://example.com/photo.jpg", "Image URL you own")], note: PROVIDER_NOTE, tags: ["upscale", "enhance", "hd"] },
  { id: "image-ocr", category: "image", name: "OCR — image to text", method: "POST", path: "/api/v1/images/ocr", description: "Extract text from an image or scanned page.", status: "planned", auth: "api-key", scope: "images:generate", params: [q("image", "https://example.com/scan.jpg", "Image URL you own")], note: PLANNED_NOTE, tags: ["ocr", "scan", "text"] },

  // ---- Downloader ----
  { id: "dl-youtube", category: "downloader", name: "YouTube download info", method: "GET", path: "/api/v1/download/youtube", description: "Download links/metadata for a YouTube video you own or are licensed to fetch.", status: "provider-needed", auth: "api-key", params: [q("url", "https://youtube.com/watch?v=…")], note: PROVIDER_NOTE + " Only for content you have rights to.", tags: ["youtube", "video", "mp4", "mp3"] },
  { id: "dl-tiktok", category: "downloader", name: "TikTok download info", method: "GET", path: "/api/v1/download/tiktok", description: "Download info for a TikTok video you own or are licensed to fetch.", status: "provider-needed", auth: "api-key", params: [q("url", "https://tiktok.com/@user/video/…")], note: PROVIDER_NOTE + " Only for content you have rights to.", tags: ["tiktok", "video"] },
  { id: "dl-instagram", category: "downloader", name: "Instagram media info", method: "GET", path: "/api/v1/download/instagram", description: "Media info for a public Instagram post/reel you have rights to use.", status: "provider-needed", auth: "api-key", params: [q("url", "https://instagram.com/reel/…")], note: PROVIDER_NOTE + " Only for content you have rights to.", tags: ["instagram", "reel", "photo"] },
  { id: "dl-facebook", category: "downloader", name: "Facebook video info", method: "GET", path: "/api/v1/download/facebook", description: "Download info for a public Facebook video you have rights to use.", status: "provider-needed", auth: "api-key", params: [q("url", "https://facebook.com/watch?v=…")], note: PROVIDER_NOTE + " Only for content you have rights to.", tags: ["facebook", "video"] },
  { id: "dl-file", category: "downloader", name: "Direct file info", method: "GET", path: "/api/v1/download/file", description: "Size, type and filename for a direct file URL.", status: "planned", auth: "api-key", params: [q("url", "https://example.com/file.pdf")], note: PLANNED_NOTE, tags: ["file", "direct"] },

  // ---- Tools / Text / Convert (real, generated from utilityTools) ----
  ...toolEndpoints,
  { id: "tools-list", category: "tools", name: "List utility tools", method: "GET", path: "/api/tools", description: "Machine-readable list of every key-free utility tool and its parameters.", status: "real", auth: "public", tags: ["utility", "list", "catalogue"] },

  // ---- Utility ----
  { id: "util-health", category: "utility", name: "Health check", method: "GET", path: "/api/v1/health", description: "Service and database readiness.", status: "real", auth: "public", tags: ["health", "status", "ping"] },
  { id: "util-catalogue", category: "utility", name: "API catalogue", method: "GET", path: "/api/catalogue", description: "Machine-readable catalogue of the main IAN TECH AI API.", status: "real", auth: "public", tags: ["catalogue", "docs"] },
  { id: "util-models", category: "utility", name: "List models", method: "GET", path: "/api/v1/models", description: "Configured model IDs and providers, without credentials.", status: "real", auth: "api-key", scope: "models:read", tags: ["models", "providers"] },
  { id: "util-usage", category: "utility", name: "Key usage", method: "GET", path: "/api/v1/usage", description: "Request, token, cost and failure totals for the calling key.", status: "real", auth: "api-key", scope: "usage:read", params: [q("days", "30", "Breakdown window", false)], tags: ["usage", "quota"] },
  { id: "util-ip", category: "utility", name: "IP lookup", method: "GET", path: "/api/v1/ip", description: "Geolocation and network info for an IP address.", status: "provider-needed", auth: "api-key", params: [q("ip", "8.8.8.8", "Defaults to caller IP", false)], note: PROVIDER_NOTE, tags: ["ip", "geo", "location"] },
  { id: "util-shorten", category: "utility", name: "Shorten URL", method: "POST", path: "/api/v1/shorten", description: "Create a short link for a long URL.", status: "planned", auth: "api-key", params: [q("url", "https://example.com/very/long/path", "JSON body")], note: PLANNED_NOTE, tags: ["shorten", "link", "url"] },

  // ---- Weather ----
  { id: "weather-current", category: "weather", name: "Current weather", method: "GET", path: "/api/v1/weather", description: "Current conditions for a town or city.", status: "provider-needed", auth: "api-key", params: [q("q", "Nairobi")], note: PROVIDER_NOTE, tags: ["weather", "forecast", "temperature"] },
  { id: "weather-forecast", category: "weather", name: "7-day forecast", method: "GET", path: "/api/v1/weather/forecast", description: "Daily forecast for the coming week.", status: "provider-needed", auth: "api-key", params: [q("q", "Nakuru"), q("days", "7", "1–14", false)], note: PROVIDER_NOTE, tags: ["weather", "forecast"] },

  // ---- Search ----
  { id: "search-knowledge", category: "search", name: "Knowledge search", method: "POST", path: "/api/v1/knowledge/search", description: "Hybrid semantic + lexical search over your knowledge collections, with citations.", status: "real", auth: "api-key", scope: "knowledge:search", params: [q("query", "fractions lesson", "JSON body")], tags: ["search", "rag", "knowledge"] },
  { id: "search-web", category: "search", name: "Web search", method: "GET", path: "/api/v1/search/web", description: "Search the public web and return ranked results.", status: "provider-needed", auth: "api-key", params: [q("q", "CBC Grade 7 mathematics")], note: PROVIDER_NOTE, tags: ["search", "web", "google"] },
  { id: "search-image", category: "search", name: "Image search", method: "GET", path: "/api/v1/search/image", description: "Search for images by keyword.", status: "provider-needed", auth: "api-key", params: [q("q", "Mount Kenya")], note: PROVIDER_NOTE, tags: ["search", "image", "wallpaper"] },
  { id: "search-youtube", category: "search", name: "YouTube search", method: "GET", path: "/api/v1/search/youtube", description: "Search YouTube videos by keyword.", status: "provider-needed", auth: "api-key", params: [q("q", "CBC lesson")], note: PROVIDER_NOTE, tags: ["search", "youtube", "video"] },
  { id: "search-lyrics", category: "search", name: "Lyrics search", method: "GET", path: "/api/v1/search/lyrics", description: "Find song lyrics by title and artist.", status: "provider-needed", auth: "api-key", params: [q("q", "song title artist")], note: PROVIDER_NOTE + " Lyrics are copyrighted; needs a licensed source.", tags: ["lyrics", "music", "song"] },

  // ---- Social ----
  { id: "social-ig-profile", category: "social", name: "Instagram profile", method: "GET", path: "/api/v1/social/instagram/profile", description: "Public Instagram profile summary.", status: "provider-needed", auth: "api-key", params: [q("username", "iantech")], note: PROVIDER_NOTE, tags: ["instagram", "profile", "stalk"] },
  { id: "social-tt-profile", category: "social", name: "TikTok profile", method: "GET", path: "/api/v1/social/tiktok/profile", description: "Public TikTok profile summary.", status: "provider-needed", auth: "api-key", params: [q("username", "iantech")], note: PROVIDER_NOTE, tags: ["tiktok", "profile"] },
  { id: "social-wa-check", category: "social", name: "WhatsApp number check", method: "GET", path: "/api/v1/social/whatsapp/check", description: "Check whether a phone number is registered on WhatsApp.", status: "planned", auth: "api-key", params: [q("number", "2547…")], note: PLANNED_NOTE, tags: ["whatsapp", "number", "check"] },

  // ---- Sticker ----
  { id: "sticker-create", category: "sticker", name: "Image to sticker", method: "POST", path: "/api/v1/sticker", description: "Convert an image into a WhatsApp-ready WebP sticker.", status: "planned", auth: "api-key", params: [q("image", "https://example.com/photo.jpg", "Image URL you own")], note: PLANNED_NOTE, tags: ["sticker", "webp", "whatsapp"] },
  { id: "sticker-text", category: "sticker", name: "Text sticker (ATTP-style)", method: "GET", path: "/api/v1/sticker/text", description: "Render coloured animated-style text as a sticker image.", status: "planned", auth: "api-key", params: [q("text", "Hello!")], note: PLANNED_NOTE, tags: ["sticker", "text", "attp", "ttp"] },
  { id: "sticker-emoji", category: "sticker", name: "Emoji mix sticker", method: "GET", path: "/api/v1/sticker/emoji-mix", description: "Combine two emojis into one sticker.", status: "provider-needed", auth: "api-key", params: [q("emoji1", "😀"), q("emoji2", "🔥")], note: PROVIDER_NOTE, tags: ["sticker", "emoji", "mix"] },

  // ---- Audio ----
  { id: "audio-tts", category: "audio", name: "Text to speech", method: "POST", path: "/api/v1/audio/speech", description: "Convert text to spoken audio.", status: "provider-needed", auth: "api-key", params: [q("input", "Karibu IAN TECH AI", "JSON body"), q("voice", "default", "Voice id", false)], note: PROVIDER_NOTE, tags: ["tts", "speech", "voice"] },
  { id: "audio-stt", category: "audio", name: "Speech to text", method: "POST", path: "/api/v1/audio/transcriptions", description: "Transcribe an audio file or voice note.", status: "provider-needed", auth: "api-key", params: [q("audio", "https://example.com/voice.ogg", "Audio URL you own")], note: PROVIDER_NOTE, tags: ["stt", "transcribe", "whisper", "voice"] },
  { id: "audio-convert", category: "audio", name: "Audio format convert", method: "POST", path: "/api/v1/audio/convert", description: "Convert audio between mp3, ogg/opus (WhatsApp voice note) and wav.", status: "planned", auth: "api-key", params: [q("audio", "https://example.com/song.mp3"), q("to", "opus")], note: PLANNED_NOTE, tags: ["audio", "convert", "opus", "mp3"] },

  // ---- Convert (extra, beyond the real unit/color/timestamp tools) ----
  { id: "convert-currency", category: "convert", name: "Currency convert", method: "GET", path: "/api/v1/convert/currency", description: "Convert between currencies at live rates (e.g. USD → KES).", status: "provider-needed", auth: "api-key", params: [q("amount", "100"), q("from", "USD"), q("to", "KES")], note: PROVIDER_NOTE + " Rates must come from a live source, never hardcoded.", tags: ["currency", "money", "kes", "usd", "exchange"] },
  { id: "convert-document", category: "convert", name: "Export document", method: "GET", path: "/api/v1/documents/{id}/export", description: "Export a generated document you own as docx, pdf, xlsx, md, txt or csv.", status: "real", auth: "api-key", scope: "generate:documents", params: [q("id", "document-uuid", "In the path"), q("format", "pdf", "Query parameter", false)], tags: ["convert", "export", "pdf", "docx"] },

  // ---- News ----
  { id: "news-headlines", category: "news", name: "Top headlines", method: "GET", path: "/api/v1/news", description: "Top headlines, optionally by country or topic.", status: "provider-needed", auth: "api-key", params: [q("country", "ke", "Country code", false), q("topic", "education", "Topic", false)], note: PROVIDER_NOTE, tags: ["news", "headlines", "kenya"] },
  { id: "news-search", category: "news", name: "News search", method: "GET", path: "/api/v1/news/search", description: "Search recent news articles by keyword.", status: "provider-needed", auth: "api-key", params: [q("q", "CBC curriculum")], note: PROVIDER_NOTE, tags: ["news", "search"] },

  // ---- Entertainment ----
  { id: "fun-quote", category: "entertainment", name: "Random quote", method: "GET", path: "/api/v1/fun/quote", description: "A random motivational or famous quote.", status: "planned", auth: "public", note: PLANNED_NOTE, tags: ["quote", "motivation"] },
  { id: "fun-joke", category: "entertainment", name: "Random joke", method: "GET", path: "/api/v1/fun/joke", description: "A random family-friendly joke.", status: "planned", auth: "public", note: PLANNED_NOTE, tags: ["joke", "funny"] },
  { id: "fun-fact", category: "entertainment", name: "Random fact", method: "GET", path: "/api/v1/fun/fact", description: "A random interesting fact.", status: "planned", auth: "public", note: PLANNED_NOTE, tags: ["fact", "trivia"] },
  { id: "fun-advice", category: "entertainment", name: "Daily advice", method: "GET", path: "/api/v1/fun/advice", description: "A short piece of life advice.", status: "planned", auth: "public", note: PLANNED_NOTE, tags: ["advice"] },

  // ---- WhatsApp ----
  { id: "wa-menu", category: "whatsapp", name: "Bot menu helper", method: "POST", path: "/api/v1/whatsapp/menu", description: "Render a numbered WhatsApp bot menu from a command list.", status: "planned", auth: "api-key", params: [q("commands", "[menu, ai, sticker]", "JSON body")], note: PLANNED_NOTE, tags: ["whatsapp", "bot", "menu"] },
  { id: "wa-link", category: "whatsapp", name: "wa.me link builder", method: "GET", path: "/api/v1/whatsapp/link", description: "Build a click-to-chat wa.me link with a prefilled message.", status: "planned", auth: "public", params: [q("number", "2547…"), q("text", "Hello IAN TECH", "Prefilled message", false)], note: PLANNED_NOTE, tags: ["whatsapp", "link", "wa.me", "chat"] },
  { id: "wa-vcard", category: "whatsapp", name: "Contact card (vCard)", method: "GET", path: "/api/v1/whatsapp/vcard", description: "Build a vCard contact file a bot can send.", status: "planned", auth: "public", params: [q("name", "IAN TECH"), q("number", "2547…")], note: PLANNED_NOTE, tags: ["whatsapp", "vcard", "contact"] },

  // ---- Education ----
  { id: "edu-types", category: "education", name: "Document types", method: "GET", path: "/api/v1/education/types", description: "Public catalogue of CBC document types the platform can generate.", status: "real", auth: "public", tags: ["cbc", "education", "types", "schemes"] },
  { id: "edu-generate", category: "education", name: "Generate CBC document", method: "POST", path: "/api/v1/education/generate", description: "Generate a CBC lesson plan, scheme of work, notes or assessment.", status: "real", auth: "api-key", scope: "generate:documents", params: [q("type", "lesson-plan", "JSON body")], note: AI_PROVIDER_NOTE, tags: ["cbc", "lesson", "scheme", "generate"] },
  { id: "edu-validate", category: "education", name: "Validate CBC document", method: "POST", path: "/api/v1/education/validate", description: "Validate a generated document's structure (lesson counts, marks totals, blueprint).", status: "real", auth: "api-key", scope: "generate:documents", params: [q("document", "{...}", "JSON body")], tags: ["cbc", "validate", "marks"] },
];

export const JUNEX_STATUS_LABEL: Record<JunexStatus, string> = {
  real: "Live",
  "provider-needed": "Provider needed",
  planned: "Planned",
};

export function junexStats(endpoints: JunexEndpoint[] = junexEndpoints) {
  return {
    total: endpoints.length,
    categories: junexCategories.length,
    real: endpoints.filter((e) => e.status === "real").length,
    providerNeeded: endpoints.filter((e) => e.status === "provider-needed").length,
    planned: endpoints.filter((e) => e.status === "planned").length,
    publicReal: endpoints.filter((e) => e.status === "real" && e.auth === "public").length,
  };
}

export type JunexFilter = { query?: string; category?: string; status?: JunexStatus | "all" };

export function searchJunex(filter: JunexFilter = {}, endpoints: JunexEndpoint[] = junexEndpoints): JunexEndpoint[] {
  const query = (filter.query || "").trim().toLowerCase();
  return endpoints.filter((endpoint) => {
    if (filter.category && filter.category !== "all" && endpoint.category !== filter.category) return false;
    if (filter.status && filter.status !== "all" && endpoint.status !== filter.status) return false;
    if (!query) return true;
    const haystack = [
      endpoint.name, endpoint.path, endpoint.method, endpoint.description,
      endpoint.category, endpoint.status, endpoint.scope || "", ...endpoint.tags,
    ].join(" ").toLowerCase();
    return query.split(/\s+/).every((word) => haystack.includes(word));
  });
}

/** Safe to fire from the browser Try panel: live, public, read-only GET. */
export function isTryableInBrowser(endpoint: JunexEndpoint): boolean {
  return endpoint.status === "real" && endpoint.auth === "public" && endpoint.method === "GET";
}

/**
 * Build the concrete URL for an endpoint, filling query params from
 * `values` (falling back to each param's example). Path placeholders like
 * {id} are filled from values too. Existing query strings in `path`
 * (e.g. /api/tools?tool=hash) are preserved.
 */
export function buildEndpointUrl(
  endpoint: JunexEndpoint,
  values: Record<string, string> = {},
): string {
  let path = endpoint.path.replace(/\{(\w+)\}/g, (_, name: string) =>
    encodeURIComponent(values[name] || endpoint.params?.find((param) => param.name === name)?.example || name),
  );
  const queryParams = (endpoint.params || []).filter(
    (param) => !endpoint.path.includes(`{${param.name}}`) && param.help !== "JSON body",
  );
  const search = new URLSearchParams();
  for (const param of queryParams) {
    const value = values[param.name] ?? (param.required ? param.example : "");
    if (value) search.set(param.name, value);
  }
  const qs = search.toString();
  if (qs) path += (path.includes("?") ? "&" : "?") + qs;
  return path;
}

export function buildCurl(endpoint: JunexEndpoint, origin: string, values: Record<string, string> = {}): string {
  const url = `${origin}${buildEndpointUrl(endpoint, values)}`;
  const lines = [`curl -X ${endpoint.method} "${url}"`];
  if (endpoint.auth === "api-key") lines.push(`  -H "Authorization: Bearer $IANTECH_AI_API_KEY"`);
  if (endpoint.auth === "session") lines.push(`  -H "Cookie: <your signed-in session cookie>"`);
  if (["POST", "PATCH"].includes(endpoint.method)) {
    lines.push(`  -H "Content-Type: application/json"`);
    const bodyParams = (endpoint.params || []).filter((param) => param.help === "JSON body");
    const body: Record<string, string> = {};
    for (const param of bodyParams) body[param.name] = values[param.name] || param.example;
    lines.push(`  -d '${JSON.stringify(body)}'`);
  }
  const warning = endpoint.status === "real"
    ? ""
    : `\n# ${JUNEX_STATUS_LABEL[endpoint.status]}: this route is not live yet and will return 404 today.`;
  return lines.join(" \\\n") + warning;
}

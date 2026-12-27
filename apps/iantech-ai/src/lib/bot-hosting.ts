/**
 * Ian Tech AI — Junex-style bot hosting catalogue & deploy-config logic.
 *
 * Original catalogue data and validation written for this app. This module is
 * pure (no network, no storage): the real deployment, pairing and account
 * state live in the IanTech Bot Host panel linked below. Nothing here sends,
 * stores or logs a session/token — see `maskSession` and the deploy summary,
 * which only ever carries the masked form.
 */

/** Real, live IanTech Bot Host panel (Railway). Deploys happen there. */
export const BOT_PANEL_URL = "https://panel-production-0099f922.up.railway.app";

export type BotPlatform = "whatsapp" | "telegram" | "discord";
export type DynoId = "eco" | "basic" | "standard" | "performance";
export type CoinPackId = "starter" | "popular" | "pro" | "studio";

export interface BotTemplate {
  id: string;
  name: string;
  platform: BotPlatform;
  category: string;
  tagline: string;
  description: string;
  features: string[];
  tags: string[];
  defaultPrefix: string;
  recommendedDyno: DynoId;
  /** Whether the panel will ask for a session/token for this template. */
  requiresSession: boolean;
  /** What the panel calls that credential, e.g. "WhatsApp session ID". */
  sessionLabel: string;
  /** Rough first-time setup estimate, in minutes. */
  setupMinutes: number;
  difficulty: "beginner" | "intermediate" | "advanced";
}

export const BOT_TEMPLATES: BotTemplate[] = [
  {
    id: "ian-tech-whatsapp",
    name: "IAN TECH WhatsApp",
    platform: "whatsapp",
    category: "Flagship",
    tagline: "The full IAN TECH WhatsApp bot, ready to pair.",
    description:
      "Ian's flagship WhatsApp bot: group tools, media helpers, menus and owner controls, paired with your own number in the panel.",
    features: ["Pairing-code login in the panel", "Group moderation & welcome messages", "Media download & sticker tools", "Owner-only controls"],
    tags: ["flagship", "groups", "media", "pairing"],
    defaultPrefix: ".",
    recommendedDyno: "standard",
    requiresSession: true,
    sessionLabel: "WhatsApp session ID (from pairing in the panel)",
    setupMinutes: 10,
    difficulty: "intermediate",
  },
  {
    id: "test-bot",
    name: "Test Bot",
    platform: "whatsapp",
    category: "Testing",
    tagline: "A tiny bot to prove your deploy works end to end.",
    description:
      "Deploy this first: it replies to ping/menu commands so you can confirm pairing, dyno and logs before running a bigger bot.",
    features: ["Ping & menu replies", "Minimal memory use", "Fast cold start", "Safe to delete after testing"],
    tags: ["test", "starter", "ping", "pairing"],
    defaultPrefix: ".",
    recommendedDyno: "eco",
    requiresSession: true,
    sessionLabel: "WhatsApp session ID (from pairing in the panel)",
    setupMinutes: 5,
    difficulty: "beginner",
  },
  {
    id: "duka-assistant",
    name: "Duka Assistant",
    platform: "whatsapp",
    category: "Business",
    tagline: "Catalogue, prices and order notes for a small shop.",
    description:
      "Customers browse a price list, ask opening hours and leave order notes that land with the owner number.",
    features: ["Price-list catalogue", "Opening-hours replies", "Order notes to owner", "Broadcast-safe templates"],
    tags: ["shop", "business", "catalogue", "orders"],
    defaultPrefix: "!",
    recommendedDyno: "basic",
    requiresSession: true,
    sessionLabel: "WhatsApp session ID (from pairing in the panel)",
    setupMinutes: 15,
    difficulty: "beginner",
  },
  {
    id: "mwalimu-helper",
    name: "Mwalimu Helper",
    platform: "whatsapp",
    category: "Education",
    tagline: "Class notices, timetable answers and homework reminders.",
    description:
      "A school-friendly WhatsApp bot for class groups: notices, timetable lookups and scheduled reminders.",
    features: ["Class notice board", "Timetable lookup", "Homework reminders", "Parent FAQ replies"],
    tags: ["school", "class", "notices", "timetable"],
    defaultPrefix: ".",
    recommendedDyno: "basic",
    requiresSession: true,
    sessionLabel: "WhatsApp session ID (from pairing in the panel)",
    setupMinutes: 15,
    difficulty: "beginner",
  },
  {
    id: "safari-poll-bot",
    name: "Safari Poll Bot",
    platform: "telegram",
    category: "Community",
    tagline: "Quick polls and RSVPs for Telegram groups.",
    description:
      "Create a poll in seconds, collect RSVPs for trips and events, and export the results when voting closes.",
    features: ["Inline-button polls", "Event RSVPs", "Result export", "Anonymous voting option"],
    tags: ["polls", "events", "groups", "rsvp"],
    defaultPrefix: "/",
    recommendedDyno: "eco",
    requiresSession: true,
    sessionLabel: "Telegram bot token (from BotFather)",
    setupMinutes: 8,
    difficulty: "beginner",
  },
  {
    id: "class-reminder-bot",
    name: "Class Reminder Bot",
    platform: "telegram",
    category: "Education",
    tagline: "Lesson reminders and assignment deadlines on Telegram.",
    description:
      "Students subscribe to a class channel and get reminders before lessons and assignment deadlines.",
    features: ["Per-class subscriptions", "Deadline countdowns", "Daily digest", "Teacher broadcast"],
    tags: ["school", "reminders", "deadlines", "students"],
    defaultPrefix: "/",
    recommendedDyno: "eco",
    requiresSession: true,
    sessionLabel: "Telegram bot token (from BotFather)",
    setupMinutes: 10,
    difficulty: "beginner",
  },
  {
    id: "market-watch-ke",
    name: "Market Watch KE",
    platform: "telegram",
    category: "Business",
    tagline: "Price alerts and a daily market digest for Kenyan traders.",
    description:
      "Track a watchlist, set price-alert thresholds and receive a morning digest — data source keys are added in the panel.",
    features: ["Watchlist & alerts", "Morning digest", "Threshold notifications", "Per-user watchlists"],
    tags: ["market", "alerts", "prices", "digest"],
    defaultPrefix: "/",
    recommendedDyno: "standard",
    requiresSession: true,
    sessionLabel: "Telegram bot token (from BotFather)",
    setupMinutes: 20,
    difficulty: "advanced",
  },
  {
    id: "study-room-guard",
    name: "Study Room Guard",
    platform: "discord",
    category: "Education",
    tagline: "Focus timers, quiet channels and study streaks on Discord.",
    description:
      "Runs pomodoro focus sessions, keeps study channels on-topic and tracks member study streaks.",
    features: ["Pomodoro focus timers", "Quiet-channel rules", "Study streaks", "Session summaries"],
    tags: ["study", "focus", "pomodoro", "students"],
    defaultPrefix: "!",
    recommendedDyno: "basic",
    requiresSession: true,
    sessionLabel: "Discord bot token (from the Developer Portal)",
    setupMinutes: 15,
    difficulty: "intermediate",
  },
  {
    id: "event-herald",
    name: "Event Herald",
    platform: "discord",
    category: "Community",
    tagline: "Announces events, counts RSVPs and pings the right roles.",
    description:
      "Schedule community events, collect RSVPs with reactions and remind attendees before start time.",
    features: ["Scheduled announcements", "Reaction RSVPs", "Role pings", "Start-time reminders"],
    tags: ["events", "announcements", "rsvp", "roles"],
    defaultPrefix: "!",
    recommendedDyno: "eco",
    requiresSession: true,
    sessionLabel: "Discord bot token (from the Developer Portal)",
    setupMinutes: 12,
    difficulty: "beginner",
  },
  {
    id: "community-greeter",
    name: "Community Greeter",
    platform: "discord",
    category: "Community",
    tagline: "Welcomes new members and hands out starter roles.",
    description:
      "Greets joiners with your rules and links, assigns a starter role and answers common questions.",
    features: ["Welcome messages", "Auto starter role", "Rules & links card", "FAQ auto-replies"],
    tags: ["welcome", "roles", "onboarding", "faq"],
    defaultPrefix: "!",
    recommendedDyno: "eco",
    requiresSession: true,
    sessionLabel: "Discord bot token (from the Developer Portal)",
    setupMinutes: 10,
    difficulty: "beginner",
  },
];

export interface DynoTier {
  id: DynoId;
  name: string;
  coinsPerDay: number;
  ramMb: number;
  cpu: string;
  storageMb: number;
  blurb: string;
  features: string[];
}

/** Dyno = one always-on bot worker, billed in coins per day. */
export const DYNO_TIERS: DynoTier[] = [
  {
    id: "eco",
    name: "Eco",
    coinsPerDay: 5,
    ramMb: 256,
    cpu: "Shared",
    storageMb: 512,
    blurb: "For test bots and light group helpers.",
    features: ["1 bot worker", "Shared CPU", "Community support"],
  },
  {
    id: "basic",
    name: "Basic",
    coinsPerDay: 12,
    ramMb: 512,
    cpu: "Shared, higher priority",
    storageMb: 1024,
    blurb: "For an everyday community or class bot.",
    features: ["1 bot worker", "Priority restart", "Log history (3 days)"],
  },
  {
    id: "standard",
    name: "Standard",
    coinsPerDay: 30,
    ramMb: 1024,
    cpu: "1 vCPU",
    storageMb: 2048,
    blurb: "For busy bots with media and many groups.",
    features: ["1 bot worker", "Faster media handling", "Log history (7 days)"],
  },
  {
    id: "performance",
    name: "Performance",
    coinsPerDay: 75,
    ramMb: 2048,
    cpu: "2 vCPU",
    storageMb: 4096,
    blurb: "For heavy, high-traffic bots that must stay snappy.",
    features: ["1 bot worker", "Highest priority", "Log history (30 days)"],
  },
];

export interface CoinPack {
  id: CoinPackId;
  name: string;
  /** Total coins credited, bonus included. */
  coins: number;
  bonusCoins: number;
  priceKes: number;
  note: string;
}

export const COIN_PACKS: CoinPack[] = [
  { id: "starter", name: "Starter", coins: 100, bonusCoins: 0, priceKes: 50, note: "Try an Eco bot for about 20 days." },
  { id: "popular", name: "Popular", coins: 550, bonusCoins: 50, priceKes: 250, note: "Includes 50 bonus coins." },
  { id: "pro", name: "Pro", coins: 1200, bonusCoins: 200, priceKes: 500, note: "Includes 200 bonus coins." },
  { id: "studio", name: "Studio", coins: 2600, bonusCoins: 600, priceKes: 1000, note: "Includes 600 bonus coins — best value per coin." },
];

/** Proposed referral reward, as a share of a referred user's first pack. */
export const REFERRAL_REWARD_RATE = 0.1;

export function getTemplate(id: string): BotTemplate | undefined {
  return BOT_TEMPLATES.find((t) => t.id === id);
}
export function getDyno(id: string): DynoTier | undefined {
  return DYNO_TIERS.find((d) => d.id === id);
}
export function getCoinPack(id: string): CoinPack | undefined {
  return COIN_PACKS.find((p) => p.id === id);
}

export interface TemplateFilter {
  query?: string;
  platform?: BotPlatform | "all";
  category?: string; // "all" or a category name
  sort?: "name" | "setup" | "cheapest";
}

export function templateCategories(): string[] {
  return [...new Set(BOT_TEMPLATES.map((t) => t.category))].sort();
}

export function filterTemplates(filter: TemplateFilter = {}): BotTemplate[] {
  const q = (filter.query ?? "").trim().toLowerCase();
  const rows = BOT_TEMPLATES.filter((t) => {
    if (filter.platform && filter.platform !== "all" && t.platform !== filter.platform) return false;
    if (filter.category && filter.category !== "all" && t.category !== filter.category) return false;
    if (!q) return true;
    const haystack = [t.name, t.tagline, t.description, t.category, t.platform, ...t.tags, ...t.features]
      .join(" ")
      .toLowerCase();
    return q.split(/\s+/).every((word) => haystack.includes(word));
  });
  const sort = filter.sort ?? "name";
  return [...rows].sort((a, b) => {
    if (sort === "setup") return a.setupMinutes - b.setupMinutes || a.name.localeCompare(b.name);
    if (sort === "cheapest") {
      const ca = getDyno(a.recommendedDyno)?.coinsPerDay ?? 0;
      const cb = getDyno(b.recommendedDyno)?.coinsPerDay ?? 0;
      return ca - cb || a.name.localeCompare(b.name);
    }
    return a.name.localeCompare(b.name);
  });
}

/** Whole days a coin balance keeps a dyno running (0 when it cannot cover a day). */
export function estimateRuntimeDays(coins: number, dynoId: DynoId): number {
  const dyno = getDyno(dynoId);
  if (!dyno || !Number.isFinite(coins) || coins <= 0) return 0;
  return Math.floor(coins / dyno.coinsPerDay);
}

export function coinsForDays(days: number, dynoId: DynoId): number {
  const dyno = getDyno(dynoId);
  if (!dyno || !Number.isFinite(days) || days <= 0) return 0;
  return Math.ceil(days) * dyno.coinsPerDay;
}

export function formatKes(amount: number): string {
  return `KES ${amount.toLocaleString("en-KE", { maximumFractionDigits: 0 })}`;
}

export function kesPerCoin(pack: CoinPack): number {
  return pack.coins > 0 ? pack.priceKes / pack.coins : 0;
}

/**
 * Mask a session/token for display. Never returns more than the last 4
 * characters, and returns a fixed placeholder for short values so length
 * and content stay hidden.
 */
export function maskSession(value: string): string {
  const v = value.trim();
  if (!v) return "Not entered";
  if (v.length <= 8) return "••••••••";
  return `••••••••${v.slice(-4)}`;
}

/**
 * Normalise a Kenyan/international owner number to +<digits>, or return null.
 * Accepts 07…, 01…, 2547…, +254… and other +<country> numbers (9–15 digits).
 */
export function normalizeOwnerPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s()-]/g, "");
  if (/^0[17]\d{8}$/.test(cleaned)) return `+254${cleaned.slice(1)}`;
  if (/^254[17]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^\+\d{9,15}$/.test(cleaned)) return cleaned;
  return null;
}

export interface DeployConfigInput {
  templateId: string;
  botName: string;
  ownerName: string;
  ownerPhone: string;
  prefix: string;
  /** Optional on this preview page; the real value is entered in the panel. */
  session?: string;
  dynoId: string;
  coinPackId?: string;
}

export interface DeployConfigResult {
  ok: boolean;
  /** Field name -> human-readable problem. */
  errors: Partial<Record<"templateId" | "botName" | "ownerName" | "ownerPhone" | "prefix" | "session" | "dynoId" | "coinPackId", string>>;
  /** Non-blocking notes, e.g. "add the session in the panel". */
  warnings: string[];
  /** Normalised values, present when the matching field is valid. */
  normalized: {
    botName: string;
    ownerName: string;
    ownerPhone: string | null;
    prefix: string;
    sessionMasked: string;
  };
}

const PREFIX_PATTERN = /^[^\s\w]{1,3}$/u;

export function validateDeployConfig(input: DeployConfigInput): DeployConfigResult {
  const errors: DeployConfigResult["errors"] = {};
  const warnings: string[] = [];

  const template = getTemplate(input.templateId);
  if (!template) errors.templateId = "Choose a bot template.";

  const botName = input.botName.trim();
  if (botName.length < 3 || botName.length > 40) {
    errors.botName = "Bot name must be 3–40 characters.";
  } else if (!/^[\p{L}\p{N}][\p{L}\p{N} _.'-]*$/u.test(botName)) {
    errors.botName = "Use letters, numbers, spaces and . _ ' - only.";
  }

  const ownerName = input.ownerName.trim();
  if (ownerName.length < 2 || ownerName.length > 60) {
    errors.ownerName = "Owner name must be 2–60 characters.";
  }

  const ownerPhone = normalizeOwnerPhone(input.ownerPhone);
  if (!ownerPhone) {
    errors.ownerPhone = "Enter a valid number, e.g. 0712 345 678 or +254712345678.";
  }

  const prefix = input.prefix.trim();
  if (!PREFIX_PATTERN.test(prefix)) {
    errors.prefix = "Prefix must be 1–3 symbols with no spaces or letters, e.g. . ! or /";
  }

  const session = (input.session ?? "").trim();
  if (session && session.length < 8) {
    errors.session = "That session/token looks too short — check you pasted the whole value, or leave it blank and add it in the panel.";
  } else if (!session && template?.requiresSession) {
    warnings.push(
      `No ${template.sessionLabel.split(" (")[0].toLowerCase()} entered here — that's fine: add it in the panel when you deploy. Never share it with anyone.`,
    );
  }

  const dyno = getDyno(input.dynoId);
  if (!dyno) errors.dynoId = "Choose a dyno size.";

  if (input.coinPackId && !getCoinPack(input.coinPackId)) {
    errors.coinPackId = "Choose a valid coin pack.";
  }

  if (template && dyno && dyno.coinsPerDay < (getDyno(template.recommendedDyno)?.coinsPerDay ?? 0)) {
    warnings.push(
      `${template.name} recommends the ${getDyno(template.recommendedDyno)?.name} dyno; ${dyno.name} may feel slow with many groups or media.`,
    );
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    warnings,
    normalized: {
      botName,
      ownerName,
      ownerPhone,
      prefix,
      sessionMasked: maskSession(session),
    },
  };
}

export interface DeploySummary {
  templateName: string;
  platform: BotPlatform;
  botName: string;
  ownerName: string;
  ownerPhone: string | null;
  prefix: string;
  sessionMasked: string;
  dynoName: string;
  coinsPerDay: number;
  packName: string | null;
  packCoins: number;
  packPriceKes: number | null;
  estimatedDays: number;
  panelUrl: string;
}

/** Local-preview summary of a config. Contains no raw session/token, ever. */
export function summarizeDeployConfig(input: DeployConfigInput): DeploySummary | null {
  const template = getTemplate(input.templateId);
  const dyno = getDyno(input.dynoId);
  if (!template || !dyno) return null;
  const pack = input.coinPackId ? getCoinPack(input.coinPackId) : undefined;
  const { normalized } = validateDeployConfig(input);
  return {
    templateName: template.name,
    platform: template.platform,
    botName: normalized.botName,
    ownerName: normalized.ownerName,
    ownerPhone: normalized.ownerPhone,
    prefix: normalized.prefix,
    sessionMasked: normalized.sessionMasked,
    dynoName: dyno.name,
    coinsPerDay: dyno.coinsPerDay,
    packName: pack?.name ?? null,
    packCoins: pack?.coins ?? 0,
    packPriceKes: pack?.priceKes ?? null,
    estimatedDays: pack ? estimateRuntimeDays(pack.coins, dyno.id) : 0,
    panelUrl: BOT_PANEL_URL,
  };
}

/** 0–100 completeness of the local form, for the preview dashboard only. */
export function configCompleteness(input: DeployConfigInput): number {
  const checks = [
    Boolean(getTemplate(input.templateId)),
    input.botName.trim().length >= 3,
    input.ownerName.trim().length >= 2,
    normalizeOwnerPhone(input.ownerPhone) !== null,
    PREFIX_PATTERN.test(input.prefix.trim()),
    Boolean(getDyno(input.dynoId)),
    Boolean(input.coinPackId && getCoinPack(input.coinPackId)),
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

export interface WalletTopUpInput {
  coinPackId: string;
  mpesaPhone: string;
  referralCode?: string;
}

export interface WalletTopUpResult {
  ok: boolean;
  errors: Partial<Record<"coinPackId" | "mpesaPhone" | "referralCode", string>>;
  normalizedPhone: string | null;
  pack: CoinPack | null;
  /** Proposed referral bonus coins for this pack (not yet active). */
  proposedReferralBonusCoins: number;
}

const REFERRAL_PATTERN = /^[A-Za-z0-9-]{4,24}$/;

export function isValidReferralCode(code: string): boolean {
  return REFERRAL_PATTERN.test(code.trim());
}

/**
 * Validate a wallet top-up *request shape*. This does not charge anyone:
 * M-Pesa collection needs Daraja credentials configured on the backend,
 * which the UI states plainly instead of faking an STK push.
 */
export function validateWalletTopUp(input: WalletTopUpInput): WalletTopUpResult {
  const errors: WalletTopUpResult["errors"] = {};
  const pack = getCoinPack(input.coinPackId) ?? null;
  if (!pack) errors.coinPackId = "Choose a coin pack.";
  const normalizedPhone = normalizeOwnerPhone(input.mpesaPhone);
  if (!normalizedPhone) errors.mpesaPhone = "Enter the M-Pesa number, e.g. 0712 345 678.";
  const referral = (input.referralCode ?? "").trim();
  if (referral && !isValidReferralCode(referral)) {
    errors.referralCode = "Referral codes are 4–24 letters, numbers or dashes.";
  }
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    normalizedPhone,
    pack,
    proposedReferralBonusCoins: pack && referral ? Math.floor(pack.coins * REFERRAL_REWARD_RATE) : 0,
  };
}

/** Deterministic local-preview referral code from a bot/owner name. */
export function previewReferralCode(name: string): string {
  const slug = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 16);
  return slug.length >= 2 ? `IAN-${slug}` : "IAN-TECH";
}

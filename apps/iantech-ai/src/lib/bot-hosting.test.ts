import { describe, expect, it } from "vitest";
import {
  BOT_PANEL_URL,
  BOT_TEMPLATES,
  COIN_PACKS,
  DYNO_TIERS,
  coinsForDays,
  configCompleteness,
  estimateRuntimeDays,
  filterTemplates,
  formatKes,
  getTemplate,
  isValidReferralCode,
  kesPerCoin,
  maskSession,
  normalizeOwnerPhone,
  previewReferralCode,
  summarizeDeployConfig,
  templateCategories,
  validateDeployConfig,
  validateWalletTopUp,
  type DeployConfigInput,
} from "@/lib/bot-hosting";

const validConfig: DeployConfigInput = {
  templateId: "ian-tech-whatsapp",
  botName: "IAN TECH Bot",
  ownerName: "Ian",
  ownerPhone: "0712 345 678",
  prefix: ".",
  session: "",
  dynoId: "standard",
  coinPackId: "popular",
};

describe("bot template catalogue", () => {
  it("includes IAN TECH WhatsApp and Test Bot with unique ids", () => {
    const names = BOT_TEMPLATES.map((t) => t.name);
    expect(names).toContain("IAN TECH WhatsApp");
    expect(names).toContain("Test Bot");
    expect(new Set(BOT_TEMPLATES.map((t) => t.id)).size).toBe(BOT_TEMPLATES.length);
  });

  it("covers WhatsApp, Telegram and Discord with valid dyno references", () => {
    for (const platform of ["whatsapp", "telegram", "discord"] as const) {
      expect(BOT_TEMPLATES.some((t) => t.platform === platform)).toBe(true);
    }
    const dynoIds = new Set(DYNO_TIERS.map((d) => d.id));
    for (const t of BOT_TEMPLATES) {
      expect(dynoIds.has(t.recommendedDyno)).toBe(true);
      expect(t.features.length).toBeGreaterThan(0);
      expect(t.setupMinutes).toBeGreaterThan(0);
    }
    expect(templateCategories()).toContain("Education");
  });

  it("searches and filters by platform, category and words", () => {
    expect(filterTemplates({ platform: "telegram" }).every((t) => t.platform === "telegram")).toBe(true);
    expect(filterTemplates({ category: "Education" }).map((t) => t.id)).toContain("mwalimu-helper");
    expect(filterTemplates({ query: "school timetable" }).map((t) => t.id)).toContain("mwalimu-helper");
    expect(filterTemplates({ query: "zzzz-not-a-bot" })).toEqual([]);
    expect(filterTemplates({ platform: "discord", query: "poll" })).toEqual([]);
  });

  it("sorts by setup time and cheapest recommended dyno", () => {
    const bySetup = filterTemplates({ sort: "setup" });
    expect(bySetup[0].setupMinutes).toBeLessThanOrEqual(bySetup[1].setupMinutes);
    const byCost = filterTemplates({ sort: "cheapest" });
    expect(getTemplate(byCost[0].id)?.recommendedDyno).toBe("eco");
  });
});

describe("dynos and coin packs", () => {
  it("has Eco/Basic/Standard/Performance with rising coins/day", () => {
    expect(DYNO_TIERS.map((d) => d.name)).toEqual(["Eco", "Basic", "Standard", "Performance"]);
    const rates = DYNO_TIERS.map((d) => d.coinsPerDay);
    expect([...rates].sort((a, b) => a - b)).toEqual(rates);
  });

  it("prices packs in KES with better value on bigger packs", () => {
    for (const pack of COIN_PACKS) {
      expect(pack.priceKes).toBeGreaterThan(0);
      expect(pack.coins).toBeGreaterThan(pack.bonusCoins);
    }
    expect(kesPerCoin(COIN_PACKS[COIN_PACKS.length - 1])).toBeLessThan(kesPerCoin(COIN_PACKS[0]));
    expect(formatKes(1000)).toBe("KES 1,000");
  });

  it("estimates runtime and coin cost", () => {
    expect(estimateRuntimeDays(100, "eco")).toBe(20);
    expect(estimateRuntimeDays(4, "eco")).toBe(0);
    expect(estimateRuntimeDays(0, "standard")).toBe(0);
    expect(coinsForDays(30, "basic")).toBe(360);
    expect(coinsForDays(0, "basic")).toBe(0);
  });
});

describe("phone normalisation and session masking", () => {
  it("normalises Kenyan and international numbers", () => {
    expect(normalizeOwnerPhone("0712 345 678")).toBe("+254712345678");
    expect(normalizeOwnerPhone("254712345678")).toBe("+254712345678");
    expect(normalizeOwnerPhone("+254-712-345-678")).toBe("+254712345678");
    expect(normalizeOwnerPhone("0110 123 456")).toBe("+254110123456");
    expect(normalizeOwnerPhone("12345")).toBeNull();
    expect(normalizeOwnerPhone("")).toBeNull();
  });

  it("never exposes a session beyond the last 4 characters", () => {
    const secret = "IANTECH-SESSION-abcdef123456";
    const masked = maskSession(secret);
    expect(masked).toBe("••••••••3456");
    expect(masked).not.toContain("abcdef");
    expect(maskSession("short")).toBe("••••••••");
    expect(maskSession("  ")).toBe("Not entered");
  });
});

describe("deploy config validation", () => {
  it("accepts a valid config and warns the session goes in the panel", () => {
    const result = validateDeployConfig(validConfig);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual({});
    expect(result.normalized.ownerPhone).toBe("+254712345678");
    expect(result.warnings.join(" ")).toMatch(/panel/i);
  });

  it("rejects bad template, names, phone, prefix, session and dyno", () => {
    const result = validateDeployConfig({
      templateId: "nope",
      botName: "x",
      ownerName: "",
      ownerPhone: "999",
      prefix: "ab",
      session: "tiny",
      dynoId: "mega",
      coinPackId: "free-forever",
    });
    expect(result.ok).toBe(false);
    expect(Object.keys(result.errors).sort()).toEqual(
      ["botName", "coinPackId", "dynoId", "ownerName", "ownerPhone", "prefix", "session", "templateId"].sort(),
    );
  });

  it("accepts symbol prefixes and warns on an undersized dyno", () => {
    for (const prefix of [".", "!", "/", "#!", ".."]) {
      expect(validateDeployConfig({ ...validConfig, prefix }).ok).toBe(true);
    }
    const undersized = validateDeployConfig({ ...validConfig, dynoId: "eco" });
    expect(undersized.ok).toBe(true);
    expect(undersized.warnings.join(" ")).toMatch(/recommends the Standard dyno/);
  });

  it("summarises without leaking the raw session and links the real panel", () => {
    const summary = summarizeDeployConfig({ ...validConfig, session: "super-secret-session-9876" });
    expect(summary).not.toBeNull();
    expect(summary?.sessionMasked).toBe("••••••••9876");
    expect(JSON.stringify(summary)).not.toContain("super-secret");
    expect(summary?.panelUrl).toBe("https://panel-production-0099f922.up.railway.app");
    expect(BOT_PANEL_URL).toBe(summary?.panelUrl);
    expect(summary?.estimatedDays).toBe(18); // 550 coins / 30 per day
    expect(summarizeDeployConfig({ ...validConfig, templateId: "nope" })).toBeNull();
  });

  it("scores local form completeness", () => {
    expect(configCompleteness(validConfig)).toBe(100);
    expect(
      configCompleteness({ templateId: "", botName: "", ownerName: "", ownerPhone: "", prefix: "", dynoId: "" }),
    ).toBe(0);
  });
});

describe("wallet and referral validation", () => {
  it("validates a top-up shape and proposes a referral bonus", () => {
    const ok = validateWalletTopUp({ coinPackId: "pro", mpesaPhone: "0712345678", referralCode: "IAN-FRIEND" });
    expect(ok.ok).toBe(true);
    expect(ok.normalizedPhone).toBe("+254712345678");
    expect(ok.pack?.priceKes).toBe(500);
    expect(ok.proposedReferralBonusCoins).toBe(120); // 10% of 1200
  });

  it("rejects bad pack, phone and referral code", () => {
    const bad = validateWalletTopUp({ coinPackId: "nope", mpesaPhone: "12", referralCode: "x!" });
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.errors).sort()).toEqual(["coinPackId", "mpesaPhone", "referralCode"].sort());
    expect(bad.proposedReferralBonusCoins).toBe(0);
  });

  it("builds a preview referral code from a name", () => {
    expect(previewReferralCode("IAN TECH Bot")).toBe("IAN-IAN-TECH-BOT");
    expect(previewReferralCode("")).toBe("IAN-TECH");
    expect(isValidReferralCode(previewReferralCode("Ian"))).toBe(true);
    expect(isValidReferralCode("no spaces allowed")).toBe(false);
  });
});

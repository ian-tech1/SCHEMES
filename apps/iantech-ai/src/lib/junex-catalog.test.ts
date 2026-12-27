import { describe, expect, it } from "vitest";
import {
  buildCurl,
  buildEndpointUrl,
  isTryableInBrowser,
  junexCategories,
  junexEndpoints,
  junexStats,
  searchJunex,
} from "@/lib/junex-catalog";
import { evaluateExpression, runUtilityTool, ToolError, utilityTools } from "@/lib/utility-tools";

const params = (query: string) => new URLSearchParams(query);

describe("junex catalogue honesty", () => {
  it("covers the expected categories, each with endpoints", () => {
    const ids = junexCategories.map((category) => category.id);
    for (const expected of [
      "ai", "image", "downloader", "tools", "utility", "weather", "search", "social",
      "sticker", "text", "audio", "convert", "news", "entertainment", "whatsapp", "education",
    ]) {
      expect(ids).toContain(expected);
      expect(junexEndpoints.some((endpoint) => endpoint.category === expected)).toBe(true);
    }
  });

  it("has unique ids and valid category/status/auth on every endpoint", () => {
    expect(new Set(junexEndpoints.map((endpoint) => endpoint.id)).size).toBe(junexEndpoints.length);
    const categoryIds = new Set(junexCategories.map((category) => category.id));
    for (const endpoint of junexEndpoints) {
      expect(categoryIds.has(endpoint.category)).toBe(true);
      expect(["real", "provider-needed", "planned"]).toContain(endpoint.status);
      expect(["public", "api-key", "session"]).toContain(endpoint.auth);
      expect(endpoint.path.startsWith("/")).toBe(true);
      expect(endpoint.description.length).toBeGreaterThan(10);
    }
  });

  it("labels every non-live endpoint as not live, with a 404 warning in cURL", () => {
    for (const endpoint of junexEndpoints.filter((item) => item.status !== "real")) {
      expect(endpoint.note).toMatch(/Not live yet/);
      expect(buildCurl(endpoint, "https://example.test")).toMatch(/not live yet and will return 404/);
    }
  });

  it("only marks browser-tryable endpoints that are live, public GETs", () => {
    const tryable = junexEndpoints.filter(isTryableInBrowser);
    expect(tryable.length).toBeGreaterThan(10);
    for (const endpoint of tryable) {
      expect(endpoint.status).toBe("real");
      expect(endpoint.auth).toBe("public");
      expect(endpoint.method).toBe("GET");
    }
    const health = junexEndpoints.find((endpoint) => endpoint.id === "util-health")!;
    const chat = junexEndpoints.find((endpoint) => endpoint.id === "ai-chat")!;
    const weather = junexEndpoints.find((endpoint) => endpoint.id === "weather-current")!;
    expect(isTryableInBrowser(health)).toBe(true);
    expect(isTryableInBrowser(chat)).toBe(false);
    expect(isTryableInBrowser(weather)).toBe(false);
  });

  it("keeps every utility tool in the catalogue as a live public endpoint", () => {
    for (const tool of utilityTools) {
      const endpoint = junexEndpoints.find((item) => item.path === `/api/tools?tool=${tool.name}`);
      expect(endpoint, tool.name).toBeDefined();
      expect(endpoint!.status).toBe("real");
      expect(endpoint!.auth).toBe("public");
    }
  });

  it("stats add up", () => {
    const stats = junexStats();
    expect(stats.real + stats.providerNeeded + stats.planned).toBe(stats.total);
    expect(stats.total).toBe(junexEndpoints.length);
    expect(stats.publicReal).toBeLessThanOrEqual(stats.real);
  });
});

describe("junex search and URL building", () => {
  it("searches by keyword, category and status", () => {
    expect(searchJunex({ query: "weather" }).every((e) => e.category === "weather" || e.tags.includes("weather"))).toBe(true);
    expect(searchJunex({ category: "sticker" }).length).toBeGreaterThanOrEqual(3);
    expect(searchJunex({ status: "real" }).every((e) => e.status === "real")).toBe(true);
    expect(searchJunex({ query: "hash" }).some((e) => e.path.includes("tool=hash"))).toBe(true);
    expect(searchJunex({ query: "no-such-thing-xyz" })).toHaveLength(0);
  });

  it("builds tool URLs preserving the tool query and filling params", () => {
    const hash = junexEndpoints.find((endpoint) => endpoint.id === "tools-hash")!;
    const url = buildEndpointUrl(hash, { text: "hello world", algo: "sha1" });
    expect(url).toContain("/api/tools?tool=hash");
    expect(url).toContain("text=hello+world");
    expect(url).toContain("algo=sha1");
  });

  it("fills path placeholders and omits JSON-body params from the query", () => {
    const convert = junexEndpoints.find((endpoint) => endpoint.id === "convert-document")!;
    expect(buildEndpointUrl(convert, { id: "abc-123", format: "pdf" })).toBe(
      "/api/v1/documents/abc-123/export?format=pdf",
    );
    const chat = junexEndpoints.find((endpoint) => endpoint.id === "ai-chat")!;
    expect(buildEndpointUrl(chat)).toBe("/api/v1/chat/completions");
    expect(buildCurl(chat, "https://example.test")).toContain("Authorization: Bearer $IANTECH_AI_API_KEY");
  });
});

describe("utility tools", () => {
  it("hashes with known vectors", () => {
    expect(runUtilityTool("hash", params("text=hello")).hash).toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    );
    expect(runUtilityTool("hash", params("text=hello&algo=md5")).hash).toBe("5d41402abc4b2a76b9719d911017c592");
    expect(() => runUtilityTool("hash", params("text=hello&algo=sha999"))).toThrow(ToolError);
    expect(() => runUtilityTool("hash", params(""))).toThrow(/Missing required/);
  });

  it("generates uuids and passwords within bounds", () => {
    const uuids = runUtilityTool("uuid", params("count=3")).uuids as string[];
    expect(uuids).toHaveLength(3);
    for (const uuid of uuids) expect(uuid).toMatch(/^[0-9a-f-]{36}$/);
    expect(() => runUtilityTool("uuid", params("count=99"))).toThrow(ToolError);
    const password = runUtilityTool("password", params("length=20&symbols=false")).password as string;
    expect(password).toHaveLength(20);
    expect(password).toMatch(/^[A-Za-z0-9]+$/);
  });

  it("round-trips base64 and url encoding, including UTF-8", () => {
    const encoded = runUtilityTool("base64", params("text=Habari%20yako%20%F0%9F%91%8B")).result as string;
    expect(runUtilityTool("base64", params(`text=${encodeURIComponent(encoded)}&mode=decode`)).result).toBe("Habari yako 👋");
    expect(runUtilityTool("url", params("text=a%20b%26c")).result).toBe("a%20b%26c");
    expect(() => runUtilityTool("base64", params("text=!!!&mode=decode"))).toThrow(ToolError);
  });

  it("slug, case and text stats", () => {
    expect(runUtilityTool("slug", params("text=My%20Lesson%20Plan!")).slug).toBe("my-lesson-plan");
    const cases = runUtilityTool("case", params("text=helloWorld%20again"));
    expect(cases.camel).toBe("helloWorldAgain");
    expect(cases.snake).toBe("hello_world_again");
    const stats = runUtilityTool("text-stats", params("text=One%20two.%20Three!"));
    expect(stats.words).toBe(3);
    expect(stats.sentences).toBe(2);
  });

  it("builds QR payloads and labels them as payloads, not images", () => {
    const wifi = runUtilityTool("qr-text", params("type=wifi&text=HomeNet&password=p%3Bss"));
    expect(wifi.payload).toBe("WIFI:T:WPA;S:HomeNet;P:p\\;ss;;");
    expect(String(wifi.note)).toMatch(/does not render a QR image/);
    expect(runUtilityTool("qr-text", params("type=geo&text=-1.2921%2C36.8219")).payload).toBe("geo:-1.2921,36.8219");
    expect(() => runUtilityTool("qr-text", params("type=url&text=not-a-url"))).toThrow(ToolError);
    expect(() => runUtilityTool("qr-text", params("type=geo&text=999%2C999"))).toThrow(ToolError);
  });

  it("time and timestamp use the requested timezone", () => {
    const time = runUtilityTool("time", params("tz=Africa/Nairobi"));
    expect(time.timezone).toBe("Africa/Nairobi");
    expect(typeof time.unixSeconds).toBe("number");
    expect(() => runUtilityTool("time", params("tz=Not/AZone"))).toThrow(/Unknown timezone/);
    const stamp = runUtilityTool("timestamp", params("value=0&tz=UTC"));
    expect(stamp.iso).toBe("1970-01-01T00:00:00.000Z");
    expect(stamp.interpretedAs).toBe("seconds");
  });

  it("json, color and unit conversion", () => {
    expect(runUtilityTool("json", params("text=%7B%22a%22%3A1%7D&mode=minify")).result).toBe('{"a":1}');
    expect(() => runUtilityTool("json", params("text=%7Bnope"))).toThrow(/Invalid JSON/);
    const color = runUtilityTool("color", params("hex=%23ff0000"));
    expect(color.rgb).toEqual({ r: 255, g: 0, b: 0 });
    expect(color.hslCss).toBe("hsl(0, 100%, 50%)");
    expect(runUtilityTool("unit", params("value=1&from=km&to=m")).result).toBe(1000);
    expect(runUtilityTool("unit", params("value=100&from=c&to=f")).result).toBe(212);
    expect(() => runUtilityTool("unit", params("value=1&from=km&to=kg"))).toThrow(ToolError);
  });

  it("calc evaluates arithmetic safely and rejects code", () => {
    expect(evaluateExpression("(12+8)*3")).toBe(60);
    expect(evaluateExpression("2^10")).toBe(1024);
    expect(evaluateExpression("-5+3")).toBe(-2);
    expect(() => evaluateExpression("1/0")).toThrow(/Division by zero/);
    expect(() => evaluateExpression("process.exit()")).toThrow(ToolError);
    expect(() => evaluateExpression("2+")).toThrow(ToolError);
  });

  it("date-diff, age and lorem", () => {
    expect(runUtilityTool("date-diff", params("from=2026-01-01&to=2026-01-31")).days).toBe(30);
    expect(() => runUtilityTool("date-diff", params("from=2026-02-30&to=2026-03-01"))).toThrow(ToolError);
    const age = runUtilityTool("age", params("dob=2000-01-01"));
    expect(Number(age.years)).toBeGreaterThanOrEqual(26);
    expect(() => runUtilityTool("age", params("dob=2999-01-01"))).toThrow(/future/);
    const lorem = runUtilityTool("lorem", params("count=5"));
    expect(String(lorem.text).replace(/\.$/, "").split(" ")).toHaveLength(5);
  });

  it("rejects unknown tools and oversized input", () => {
    expect(() => runUtilityTool("nope", params(""))).toThrow(/Unknown tool/);
    expect(() => runUtilityTool("hash", params(`text=${"x".repeat(2001)}`))).toThrow(/too long/);
  });
});

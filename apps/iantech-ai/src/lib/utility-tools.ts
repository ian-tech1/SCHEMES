import { createHash, randomInt, randomUUID } from "node:crypto";

/**
 * Real, key-free utility tools served by GET /api/tools?tool=<name>.
 *
 * Every tool here is a pure local computation: no upstream provider, no
 * database, no API key, and nothing is stored. Inputs arrive in the query
 * string, so callers must not send secrets (query strings can be logged by
 * proxies) — the explorer page says this next to the Try panel.
 */

export const MAX_TOOL_INPUT = 2_000;
export const MAX_JSON_INPUT = 8_000;

export { utilityTools } from "./utility-tools-meta";
export type { UtilityToolDef } from "./utility-tools-meta";

export class ToolError extends Error {
  status = 400;
}

function requireParam(params: URLSearchParams, name: string, max = MAX_TOOL_INPUT): string {
  const value = params.get(name);
  if (value === null || value === "") throw new ToolError(`Missing required parameter: ${name}`);
  if (value.length > max) throw new ToolError(`Parameter ${name} is too long (max ${max} characters).`);
  return value;
}

function optionalInt(params: URLSearchParams, name: string, fallback: number, min: number, max: number): number {
  const raw = params.get(name);
  if (raw === null || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ToolError(`Parameter ${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function formatInTimezone(date: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      hour12: false, timeZoneName: "shortOffset",
    }).format(date);
  } catch {
    throw new ToolError(`Unknown timezone: ${tz}. Use an IANA name such as Africa/Nairobi.`);
  }
}

const HASH_ALGOS = ["sha256", "sha1", "sha512", "md5"] as const;

function wordsOf(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const LOREM = (
  "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor " +
  "incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud " +
  "exercitation ullamco laboris nisi aliquip ex ea commodo consequat"
).split(" ");

/** Safe arithmetic evaluator: numbers, + - * / % ^, parentheses, unary minus. */
export function evaluateExpression(expr: string): number {
  if (expr.length > 200) throw new ToolError("Expression is too long (max 200 characters).");
  let pos = 0;
  const peek = () => expr[pos];
  function skipSpaces() { while (expr[pos] === " ") pos++; }
  function parseExpression(): number {
    let value = parseTerm();
    for (;;) {
      skipSpaces();
      if (peek() === "+") { pos++; value += parseTerm(); }
      else if (peek() === "-") { pos++; value -= parseTerm(); }
      else return value;
    }
  }
  function parseTerm(): number {
    let value = parseFactor();
    for (;;) {
      skipSpaces();
      if (peek() === "*") { pos++; value *= parseFactor(); }
      else if (peek() === "/") { pos++; const d = parseFactor(); if (d === 0) throw new ToolError("Division by zero."); value /= d; }
      else if (peek() === "%") { pos++; const d = parseFactor(); if (d === 0) throw new ToolError("Division by zero."); value %= d; }
      else return value;
    }
  }
  function parseFactor(): number {
    const base = parseUnary();
    skipSpaces();
    if (peek() === "^") { pos++; return base ** parseFactor(); }
    return base;
  }
  function parseUnary(): number {
    skipSpaces();
    if (peek() === "-") { pos++; return -parseUnary(); }
    if (peek() === "+") { pos++; return parseUnary(); }
    return parsePrimary();
  }
  function parsePrimary(): number {
    skipSpaces();
    if (peek() === "(") {
      pos++;
      const value = parseExpression();
      skipSpaces();
      if (peek() !== ")") throw new ToolError("Missing closing parenthesis.");
      pos++;
      return value;
    }
    const match = /^\d+(?:\.\d+)?/.exec(expr.slice(pos));
    if (!match) throw new ToolError(`Unexpected character at position ${pos + 1}.`);
    pos += match[0].length;
    return Number(match[0]);
  }
  const result = parseExpression();
  skipSpaces();
  if (pos !== expr.length) throw new ToolError(`Unexpected character at position ${pos + 1}.`);
  if (!Number.isFinite(result)) throw new ToolError("Result is not a finite number.");
  return result;
}

const UNIT_FAMILIES: Record<string, Record<string, number>> = {
  length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 },
  mass: { g: 0.001, kg: 1, oz: 0.028349523125, lb: 0.45359237 },
  data: { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 },
};

function convertUnit(value: number, from: string, to: string): { result: number; family: string } {
  const temp = ["c", "f", "k"];
  if (temp.includes(from) && temp.includes(to)) {
    const celsius = from === "c" ? value : from === "f" ? ((value - 32) * 5) / 9 : value - 273.15;
    const result = to === "c" ? celsius : to === "f" ? (celsius * 9) / 5 + 32 : celsius + 273.15;
    return { result, family: "temperature" };
  }
  for (const [family, units] of Object.entries(UNIT_FAMILIES)) {
    if (from in units && to in units) return { result: (value * units[from]) / units[to], family };
  }
  throw new ToolError(`Cannot convert from "${from}" to "${to}". Use units from one family: length (mm cm m km in ft yd mi), mass (g kg oz lb), temperature (c f k), data (b kb mb gb tb).`);
}

function parseDate(value: string, name: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ToolError(`Parameter ${name} must be YYYY-MM-DD.`);
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ToolError(`Parameter ${name} is not a real calendar date.`);
  }
  return date;
}

function qrPayload(params: URLSearchParams): Record<string, unknown> {
  const text = requireParam(params, "text", 500);
  const type = (params.get("type") || "text").toLowerCase();
  const escapeWifi = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
  let payload: string;
  switch (type) {
    case "text": payload = text; break;
    case "url": {
      let url: URL;
      try { url = new URL(text); } catch { throw new ToolError("For type=url, text must be a full URL including https://"); }
      if (!["http:", "https:"].includes(url.protocol)) throw new ToolError("Only http/https URLs are supported.");
      payload = url.toString();
      break;
    }
    case "wifi": {
      const password = params.get("password") || "";
      if (password.length > 200) throw new ToolError("Wi-Fi password is too long.");
      payload = `WIFI:T:${password ? "WPA" : "nopass"};S:${escapeWifi(text)};${password ? `P:${escapeWifi(password)};` : ""};`;
      break;
    }
    case "email": payload = `mailto:${text}`; break;
    case "sms": payload = `sms:${text}`; break;
    case "phone": payload = `tel:${text}`; break;
    case "geo": {
      const [lat, lng] = text.split(",").map((part) => Number(part.trim()));
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw new ToolError('For type=geo, text must be "latitude,longitude".');
      }
      payload = `geo:${lat},${lng}`;
      break;
    }
    default:
      throw new ToolError(`Unknown qr-text type: ${type}. Use text, url, wifi, email, sms, phone or geo.`);
  }
  return {
    type,
    payload,
    payloadLength: payload.length,
    note: "This is the exact string to encode in a QR code. This endpoint does not render a QR image; pass payload to any QR library.",
  };
}

export function runUtilityTool(tool: string, params: URLSearchParams): Record<string, unknown> {
  switch (tool) {
    case "hash": {
      const text = requireParam(params, "text");
      const algo = (params.get("algo") || "sha256").toLowerCase();
      if (!HASH_ALGOS.includes(algo as (typeof HASH_ALGOS)[number])) {
        throw new ToolError(`Unknown algo: ${algo}. Use ${HASH_ALGOS.join(", ")}.`);
      }
      return { algo, hash: createHash(algo).update(text, "utf8").digest("hex") };
    }
    case "uuid": {
      const count = optionalInt(params, "count", 1, 1, 20);
      return { count, uuids: Array.from({ length: count }, () => randomUUID()) };
    }
    case "password": {
      const length = optionalInt(params, "length", 16, 8, 64);
      const symbols = (params.get("symbols") || "true").toLowerCase() !== "false";
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789" + (symbols ? "!@#$%^&*()-_=+" : "");
      let password = "";
      for (let i = 0; i < length; i++) password += alphabet[randomInt(alphabet.length)];
      return { password, length, symbols, note: "Generated once with a cryptographic RNG and not stored anywhere." };
    }
    case "base64": {
      const text = requireParam(params, "text");
      const mode = (params.get("mode") || "encode").toLowerCase();
      if (mode === "encode") return { mode, result: Buffer.from(text, "utf8").toString("base64") };
      if (mode === "decode") {
        if (!/^[A-Za-z0-9+/=\s]+$/.test(text)) throw new ToolError("Input is not valid base64.");
        return { mode, result: Buffer.from(text, "base64").toString("utf8") };
      }
      throw new ToolError("mode must be encode or decode.");
    }
    case "url": {
      const text = requireParam(params, "text");
      const mode = (params.get("mode") || "encode").toLowerCase();
      if (mode === "encode") return { mode, result: encodeURIComponent(text) };
      if (mode === "decode") {
        try { return { mode, result: decodeURIComponent(text) }; }
        catch { throw new ToolError("Input is not valid URL encoding."); }
      }
      throw new ToolError("mode must be encode or decode.");
    }
    case "slug": {
      const text = requireParam(params, "text", 500);
      const slug = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);
      return { slug };
    }
    case "case": {
      const text = requireParam(params, "text", 500);
      const words = wordsOf(text);
      const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
      return {
        upper: text.toUpperCase(),
        lower: text.toLowerCase(),
        title: words.map(cap).join(" "),
        sentence: words.length ? cap(words.join(" ")) : "",
        camel: words.map((w, i) => (i === 0 ? w : cap(w))).join(""),
        pascal: words.map(cap).join(""),
        snake: words.join("_"),
        kebab: words.join("-"),
      };
    }
    case "text-stats": {
      const text = requireParam(params, "text");
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      const sentences = (text.match(/[.!?]+(?=\s|$)/g) || []).length;
      return {
        characters: text.length,
        charactersNoSpaces: text.replace(/\s/g, "").length,
        words,
        sentences,
        lines: text.split("\n").length,
        readingTimeMinutes: Math.round((words / 200) * 10) / 10,
      };
    }
    case "qr-text":
      return qrPayload(params);
    case "time": {
      const tz = params.get("tz") || "Africa/Nairobi";
      const now = new Date();
      return {
        iso: now.toISOString(),
        unixSeconds: Math.floor(now.getTime() / 1000),
        unixMilliseconds: now.getTime(),
        timezone: tz,
        formatted: formatInTimezone(now, tz),
      };
    }
    case "timestamp": {
      const raw = requireParam(params, "value", 30);
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new ToolError("value must be a number (Unix seconds or milliseconds).");
      const ms = Math.abs(value) < 1e12 ? value * 1000 : value;
      const date = new Date(ms);
      if (Number.isNaN(date.getTime())) throw new ToolError("value is out of range.");
      const tz = params.get("tz") || "Africa/Nairobi";
      return {
        input: value,
        interpretedAs: Math.abs(value) < 1e12 ? "seconds" : "milliseconds",
        iso: date.toISOString(),
        timezone: tz,
        formatted: formatInTimezone(date, tz),
      };
    }
    case "json": {
      const text = requireParam(params, "text", MAX_JSON_INPUT);
      const mode = (params.get("mode") || "pretty").toLowerCase();
      if (mode !== "pretty" && mode !== "minify") throw new ToolError("mode must be pretty or minify.");
      let parsed: unknown;
      try { parsed = JSON.parse(text); }
      catch (error) { throw new ToolError(`Invalid JSON: ${error instanceof Error ? error.message : "parse error"}`); }
      return { valid: true, mode, result: mode === "pretty" ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed) };
    }
    case "color": {
      const raw = requireParam(params, "hex", 20).trim().replace(/^#/, "");
      const expanded = /^[0-9a-fA-F]{3}$/.test(raw) ? raw.split("").map((c) => c + c).join("") : raw;
      if (!/^[0-9a-fA-F]{6}$/.test(expanded)) throw new ToolError("hex must look like #147565 or #abc.");
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(expanded.slice(i, i + 2), 16));
      const [rn, gn, bn] = [r / 255, g / 255, b / 255];
      const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
      const lightness = (max + min) / 2;
      const delta = max - min;
      const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
      let hue = 0;
      if (delta !== 0) {
        if (max === rn) hue = 60 * (((gn - bn) / delta) % 6);
        else if (max === gn) hue = 60 * ((bn - rn) / delta + 2);
        else hue = 60 * ((rn - gn) / delta + 4);
      }
      if (hue < 0) hue += 360;
      return {
        hex: `#${expanded.toLowerCase()}`,
        rgb: { r, g, b },
        rgbCss: `rgb(${r}, ${g}, ${b})`,
        hsl: { h: Math.round(hue), s: Math.round(saturation * 100), l: Math.round(lightness * 100) },
        hslCss: `hsl(${Math.round(hue)}, ${Math.round(saturation * 100)}%, ${Math.round(lightness * 100)}%)`,
      };
    }
    case "unit": {
      const value = Number(requireParam(params, "value", 30));
      if (!Number.isFinite(value)) throw new ToolError("value must be a number.");
      const from = requireParam(params, "from", 10).toLowerCase();
      const to = requireParam(params, "to", 10).toLowerCase();
      const { result, family } = convertUnit(value, from, to);
      return { value, from, to, family, result: Math.round(result * 1e6) / 1e6 };
    }
    case "calc": {
      const expr = requireParam(params, "expr", 200);
      return { expr, result: evaluateExpression(expr) };
    }
    case "date-diff": {
      const from = parseDate(requireParam(params, "from", 10), "from");
      const to = parseDate(requireParam(params, "to", 10), "to");
      const days = Math.round((to.getTime() - from.getTime()) / 86_400_000);
      return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), days, weeks: Math.round((days / 7) * 10) / 10 };
    }
    case "age": {
      const dob = parseDate(requireParam(params, "dob", 10), "dob");
      const now = new Date();
      if (dob.getTime() > now.getTime()) throw new ToolError("dob is in the future.");
      let years = now.getUTCFullYear() - dob.getUTCFullYear();
      let months = now.getUTCMonth() - dob.getUTCMonth();
      let days = now.getUTCDate() - dob.getUTCDate();
      if (days < 0) {
        months -= 1;
        days += new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).getUTCDate();
      }
      if (months < 0) { years -= 1; months += 12; }
      return { dob: dob.toISOString().slice(0, 10), years, months, days, totalDays: Math.floor((now.getTime() - dob.getTime()) / 86_400_000) };
    }
    case "lorem": {
      const count = optionalInt(params, "count", 20, 1, 200);
      const unit = (params.get("unit") || "words").toLowerCase();
      const pick = () => LOREM[randomInt(LOREM.length)];
      if (unit === "words") {
        const text = Array.from({ length: count }, pick).join(" ");
        return { unit, count, text: text.charAt(0).toUpperCase() + text.slice(1) + "." };
      }
      if (unit === "sentences") {
        const sentences = Array.from({ length: count }, () => {
          const words = Array.from({ length: 6 + randomInt(8) }, pick).join(" ");
          return words.charAt(0).toUpperCase() + words.slice(1) + ".";
        });
        return { unit, count, text: sentences.join(" ") };
      }
      throw new ToolError("unit must be words or sentences.");
    }
    default:
      throw new ToolError(`Unknown tool: ${tool}. Call GET /api/tools for the list.`);
  }
}

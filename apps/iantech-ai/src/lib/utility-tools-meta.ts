/** Client-safe utility tool metadata (no node:crypto). */
export type UtilityToolDef = {
  name: string;
  description: string;
  params: { name: string; required: boolean; example: string; help: string }[];
};

const p = (name: string, example: string, help: string, required = true) => ({
  name,
  required,
  example,
  help,
});

export const utilityTools: UtilityToolDef[] = [
  { name: "hash", description: "Hash text with SHA-256 (default), SHA-1, SHA-512 or MD5.", params: [p("text", "hello", "Text to hash"), p("algo", "sha256", "sha256 | sha1 | sha512 | md5", false)] },
  { name: "uuid", description: "Generate random UUID v4 values.", params: [p("count", "3", "How many (1–20)", false)] },
  { name: "password", description: "Generate a random password with a cryptographic RNG. It is returned once and never stored.", params: [p("length", "16", "Length (8–64)", false), p("symbols", "true", "Include symbols: true | false", false)] },
  { name: "base64", description: "Base64-encode or decode UTF-8 text.", params: [p("text", "hello", "Text to convert"), p("mode", "encode", "encode | decode", false)] },
  { name: "url", description: "URL-encode or decode text.", params: [p("text", "a b&c", "Text to convert"), p("mode", "encode", "encode | decode", false)] },
  { name: "slug", description: "Turn a title into a URL slug.", params: [p("text", "My Lesson Plan!", "Title to slugify")] },
  { name: "case", description: "Convert text between upper, lower, title, sentence, camel, Pascal, snake and kebab case.", params: [p("text", "hello world", "Text to convert")] },
  { name: "text-stats", description: "Word, character, sentence and reading-time statistics for text.", params: [p("text", "The quick brown fox.", "Text to measure")] },
  { name: "qr-text", description: "Build the exact payload string a QR code should encode (plain text, URL, Wi-Fi, email, SMS, phone, geo). This returns the payload, not a QR image — render it with any QR library.", params: [p("text", "https://iantech-ai.vercel.app", "Content to encode"), p("type", "url", "text | url | wifi | email | sms | phone | geo", false), p("password", "", "Wi-Fi password (type=wifi only)", false)] },
  { name: "time", description: "Current time as ISO, Unix seconds/ms, and formatted in a timezone (default Africa/Nairobi).", params: [p("tz", "Africa/Nairobi", "IANA timezone", false)] },
  { name: "timestamp", description: "Convert a Unix timestamp (seconds or milliseconds) to ISO and timezone-formatted dates.", params: [p("value", "1767225600", "Unix seconds or milliseconds"), p("tz", "Africa/Nairobi", "IANA timezone", false)] },
  { name: "json", description: "Validate and pretty-print (or minify) JSON.", params: [p("text", "{\"a\":1}", "JSON text"), p("mode", "pretty", "pretty | minify", false)] },
  { name: "color", description: "Convert a hex colour to RGB and HSL.", params: [p("hex", "#147565", "Hex colour, e.g. #147565 or #abc")] },
  { name: "unit", description: "Convert length, mass, temperature and data-size units.", params: [p("value", "5", "Numeric value"), p("from", "km", "km m cm mm mi yd ft in | kg g lb oz | c f k | b kb mb gb tb"), p("to", "mi", "Target unit in the same family")] },
  { name: "calc", description: "Evaluate a simple arithmetic expression (+ - * / % ^ and parentheses). No variables or functions.", params: [p("expr", "(12+8)*3", "Arithmetic expression")] },
  { name: "date-diff", description: "Days between two dates, plus weeks and a human breakdown.", params: [p("from", "2026-01-01", "Start date (YYYY-MM-DD)"), p("to", "2026-12-31", "End date (YYYY-MM-DD)")] },
  { name: "age", description: "Age in years/months/days from a date of birth, as of today (UTC).", params: [p("dob", "2000-06-15", "Date of birth (YYYY-MM-DD)")] },
  { name: "lorem", description: "Placeholder lorem-ipsum words or sentences.", params: [p("count", "20", "Words (or sentences with unit=sentences), 1–200", false), p("unit", "words", "words | sentences", false)] },
];

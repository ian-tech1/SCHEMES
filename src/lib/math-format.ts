// Maths notation helpers: turn plain AI text into structured tokens so
// fractions, powers, roots and tables render properly instead of "3/4 x^2".
export type MathToken =
  | { kind: "text"; value: string }
  | { kind: "fraction"; numerator: string; denominator: string }
  | { kind: "power"; base: string; exponent: string }
  | { kind: "root"; value: string };

const PATTERN = /\\frac\{([^{}]+)\}\{([^{}]+)\}|(?<![\w/])(\d+)\s*\/\s*(\d+)(?![\w/])|([A-Za-z0-9\)])\^\{?(-?\d+)\}?|√\(([^)]+)\)|sqrt\(([^)]+)\)/g;

export function tokenizeMath(text: string): MathToken[] {
  const tokens: MathToken[] = [];
  let last = 0;
  for (const m of text.matchAll(PATTERN)) {
    const i = m.index ?? 0;
    if (i > last) tokens.push({ kind: "text", value: text.slice(last, i) });
    if (m[1] !== undefined) tokens.push({ kind: "fraction", numerator: m[1], denominator: m[2] });
    else if (m[3] !== undefined) tokens.push({ kind: "fraction", numerator: m[3], denominator: m[4] });
    else if (m[5] !== undefined) tokens.push({ kind: "power", base: m[5], exponent: m[6] });
    else tokens.push({ kind: "root", value: m[7] ?? m[8] ?? "" });
    last = i + m[0].length;
  }
  if (last < text.length) tokens.push({ kind: "text", value: text.slice(last) });
  return tokens.length ? tokens : [{ kind: "text", value: text }];
}

/** Split a markdown-style table block (| a | b | rows) into cells, else null. */
export function parseTable(block: string): string[][] | null {
  const rows = block.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("|") && l.endsWith("|"));
  if (rows.length < 2) return null;
  const cells = rows
    .filter((r) => !/^\|[\s:|-]+\|$/.test(r))
    .map((r) => r.slice(1, -1).split("|").map((c) => c.trim()));
  return cells.length >= 2 && cells.every((r) => r.length === cells[0].length) ? cells : null;
}

export const MATHS_NOTATION_RULES = [
  "MATHEMATICS FORMAT (strict): write fractions as readable numerator/denominator text (for example 3/4), powers as x² or x^2, negative powers as 10⁻³ or 10^-3, roots as sqrt(49), and use × ÷ − ≤ ≥ π ° ² ³ symbols. Never emit raw LaTeX commands or use x as a multiplication sign.",
  "Every worked example: state Given/Find, numbered steps each on its own line starting 'Step 1:' etc., one operation per line, aligned working, units in every line that has them, final line 'Answer: ...' with unit, then a one-line check (substitute back, estimate, or inverse operation).",
  "Include at least one table (markdown | columns |) or clearly described diagram per section where the topic allows (place-value, frequency, coordinates, shapes with labelled sides/angles in words).",
  "Progress examples easy → exam-style; practice questions must cover the exact sub-strand skills, varied contexts (money KSh, measurements, school/farm), no repeated numbers, answers fully worked not just final values.",
  "Name the rule/formula before using it, show substitution before simplifying, never skip the step learners get wrong; common mistakes must show wrong working vs correct working.",
].join(" ");

/** Render common model notation safely in print formats that do not parse TeX. */
export function formatMathForPrint(value: string): string {
  return value
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^{}]+)\}/g, "sqrt($1)")
    .replace(/\\(?:times|cdot)/g, "×")
    .replace(/\\div/g, "÷")
    .replace(/\\(?:leq|le)/g, "≤")
    .replace(/\\(?:geq|ge)/g, "≥")
    .replace(/\\([A-Za-z]+)/g, "$1");
}

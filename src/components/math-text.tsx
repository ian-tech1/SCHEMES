import { parseTable, tokenizeMath } from "@/lib/math-format";

/** Render notes text with proper fractions, powers, roots and tables. */
export function MathText({ text }: { text: string }) {
  const table = parseTable(text);
  if (table) {
    const [head, ...rows] = table;
    return (
      <div className="my-2 overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead><tr>{head.map((c, i) => <th key={i} className="border border-ink/20 bg-ink/5 px-2 py-1 text-left"><InlineMath text={c} /></th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="border border-ink/20 px-2 py-1"><InlineMath text={c} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  return (
    <>
      {text.split("\n").map((line, i) => (
        <span key={i} className="block"><InlineMath text={line} /></span>
      ))}
    </>
  );
}

function InlineMath({ text }: { text: string }) {
  return (
    <>
      {tokenizeMath(text).map((t, i) => {
        if (t.kind === "fraction") return (
          <span key={i} className="mx-0.5 inline-flex flex-col items-center align-middle leading-none" aria-label={`${t.numerator} over ${t.denominator}`}>
            <span className="border-b border-current px-1 pb-0.5 text-[0.85em]">{t.numerator}</span>
            <span className="px-1 pt-0.5 text-[0.85em]">{t.denominator}</span>
          </span>
        );
        if (t.kind === "power") return <span key={i}>{t.base}<sup>{t.exponent}</sup></span>;
        if (t.kind === "root") return <span key={i}>√<span className="border-t border-current px-0.5">{t.value}</span></span>;
        return <span key={i}>{t.value}</span>;
      })}
    </>
  );
}

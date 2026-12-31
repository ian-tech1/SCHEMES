import type { DiagramSpec } from "@/lib/full-notes";
/** Render AI diagram spec as labelled SVG (bar/line/pie/number-line/shape). Print-friendly. */
export function NotesDiagram({ diagram }: { diagram: DiagramSpec }) {
  const values = diagram.values ?? [], labels = diagram.labels ?? [];
  const max = Math.max(...values, 1);
  return (
    <figure className="my-3 rounded-xl border border-line bg-card p-3">
      <figcaption className="mb-2 text-sm font-semibold">{diagram.title}</figcaption>
      <svg viewBox="0 0 320 180" className="w-full" role="img" aria-label={diagram.title}>
        {diagram.kind === "bar" && values.map((v, i) => { const w = 280 / values.length, h = (v / max) * 120; return (<g key={i}><rect x={20 + i * w + 4} y={150 - h} width={w - 8} height={h} fill="#0f766e" /><text x={20 + i * w + w / 2} y={145 - h} textAnchor="middle" fontSize="10">{v}</text><text x={20 + i * w + w / 2} y={165} textAnchor="middle" fontSize="9">{labels[i]}</text></g>); })}
        {diagram.kind === "line" && (<><polyline fill="none" stroke="#0f766e" strokeWidth="2" points={values.map((v, i) => `${20 + i * (280 / Math.max(1, values.length - 1))},${150 - (v / max) * 120}`).join(" ")} />{values.map((v, i) => (<g key={i}><circle cx={20 + i * (280 / Math.max(1, values.length - 1))} cy={150 - (v / max) * 120} r="3" fill="#7f1d1d" /><text x={20 + i * (280 / Math.max(1, values.length - 1))} y={165} textAnchor="middle" fontSize="9">{labels[i]}</text></g>))}</>)}
        {diagram.kind === "number-line" && (<><line x1="20" y1="90" x2="300" y2="90" stroke="#111" />{values.map((v, i) => (<g key={i}><circle cx={20 + (i / Math.max(1, values.length - 1)) * 280} cy="90" r="4" fill="#7f1d1d" /><text x={20 + (i / Math.max(1, values.length - 1)) * 280} y="75" textAnchor="middle" fontSize="10">{labels[i] ?? v}</text></g>))}</>)}
        {diagram.kind === "shape" && diagram.shape === "triangle" && <polygon points="160,25 55,150 265,150" fill="none" stroke="#0f766e" strokeWidth="2" />}
        {diagram.kind === "shape" && diagram.shape === "rectangle" && <rect x="60" y="40" width="200" height="105" fill="none" stroke="#0f766e" strokeWidth="2" />}
        {diagram.kind === "shape" && diagram.shape === "circle" && (<><circle cx="160" cy="90" r="62" fill="none" stroke="#0f766e" strokeWidth="2" /><line x1="160" y1="90" x2="222" y2="90" stroke="#7f1d1d" /></>)}
        {diagram.kind === "shape" && diagram.shape === "cuboid" && (<><rect x="70" y="60" width="160" height="90" fill="none" stroke="#0f766e" strokeWidth="2" /><polygon points="70,60 110,30 270,30 230,60" fill="none" stroke="#0f766e" /><line x1="230" y1="60" x2="270" y2="30" stroke="#0f766e" /><line x1="270" y1="30" x2="270" y2="120" stroke="#0f766e" /><line x1="230" y1="150" x2="270" y2="120" stroke="#0f766e" /></>)}
        {(diagram.annotations ?? []).map((a, i) => <text key={i} x="160" y={168 - i * 0} textAnchor="middle" fontSize="9">{i === 0 ? a : ""}</text>)}
      </svg>
      {diagram.annotations?.length ? <p className="text-xs text-ink/70">{diagram.annotations.join(" · ")}</p> : null}
      {diagram.caption ? <p className="text-xs text-ink/60">{diagram.caption}</p> : null}
    </figure>
  );
}

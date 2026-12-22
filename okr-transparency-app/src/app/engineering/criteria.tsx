import s from "./quarter.module.css";

export type Criteria = { intro: string; parts: { text: string; weight: string }[] };

const tidy = (text: string) => text.replace(/^[\s;；。.,，•]+/, "").replace(/[\s;；。.,，]+$/, "");

// Source documents write weights before "[30%] …" or after "… (30%)" each part, on one line or
// several. Bracketed percentages also mark thresholds, so only a full 100% is treated as weights.
export function splitCriteria(text: string): Criteria | null {
  const marks = [...text.matchAll(/\[(\d+(?:\.\d+)?)%\]|[（(](\d+(?:\.\d+)?)%[)）]/g)];
  if (marks.length < 2) return null;
  const leading = marks.every(m => m[1]);
  if (!leading && marks.some(m => m[1])) return null;
  const weights = marks.map(m => Number(m[1] ?? m[2]));
  if (Math.abs(weights.reduce((a, b) => a + b, 0) - 100) > 0.01) return null;

  let intro = "";
  const parts = marks.map((mark, i) => {
    const after = mark.index + mark[0].length;
    let part = leading ? text.slice(after, marks[i + 1]?.index)
      : text.slice(i ? marks[i - 1].index + marks[i - 1][0].length : 0, mark.index);
    if (!leading && i === 0) {
      const start = Math.max(...["\n", "。", "：", ": ", ". "].map(end => {
        const at = part.trimEnd().lastIndexOf(end);
        return at < 0 ? 0 : at + end.length;
      }));
      intro = part.slice(0, start).trim();
      part = part.slice(start);
    }
    return { text: tidy(part), weight: weights[i] + "%" };
  });
  if (leading) intro = text.slice(0, marks[0].index).trim();
  const last = marks[marks.length - 1];
  const rest = leading ? "" : tidy(text.slice(last.index + last[0].length));
  // Unweighted wording after the final part has no place in the list. Keep the source layout.
  return rest || parts.some(part => !part.text) ? null : { intro, parts };
}

export function CriteriaText({ text, format = value => value }: { text: string; format?: (text: string) => string }) {
  const criteria = splitCriteria(text);
  if (!criteria) return <>{format(text)}</>;
  return <>
    {criteria.intro && <span>{format(criteria.intro)}</span>}
    <span className={s.weights}>
      {criteria.parts.map((part, i) => <span key={i}><span>{format(part.text)}</span><b>{part.weight}</b></span>)}
    </span>
  </>;
}

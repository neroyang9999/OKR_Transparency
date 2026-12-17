import { ChevronDown } from "lucide-react";

// Archive dictionaries hold the counterpart of each original, in either direction.
export function wording(original: string, translation: string | undefined, english: boolean) {
  const sourceIsChinese = /\p{Script=Han}/u.test(original);
  return english === sourceIsChinese && translation?.trim() ? translation : original;
}

export function Wording({ original, translation, english }: {
  original: string; translation?: string; english: boolean;
}) {
  const text = wording(original, translation, english);
  if (text === original) return <span className="whitespace-pre-line">{original}</span>;
  const label = english ? "View original" : "查看原文";
  return <details className="group min-w-0 whitespace-pre-line">
    <summary className="cursor-pointer list-none hover:text-blue-700" title={label}>
      {text}<span className="sr-only"> {label}</span>
      <ChevronDown aria-hidden className="ml-1 inline size-3.5 text-slate-400 group-open:rotate-180"/>
    </summary>
    <div className="mt-1 border-l-2 border-slate-200 pl-3 text-[13px] font-normal leading-5 text-slate-600">
      <span className="mr-2 text-xs text-slate-500">{english ? "Original" : "原文"}</span>{original}
    </div>
  </details>;
}

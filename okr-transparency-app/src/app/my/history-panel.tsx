import { LockKeyhole } from "lucide-react";
import type { ReactNode } from "react";
import s from "./actions.module.css";

export function HistoryPanel({ english, count, children }: { english: boolean; count: number; children: ReactNode }) {
  return <section className={s.panel}>
    <div className={s.toolbar}>
      <h2 className="py-4">{english ? "History" : "历史记录"} <small>{count} {english ? (count === 1 ? "KR" : "KRs") : "条 KR"}</small></h2>
      <span className="inline-flex items-center gap-1.5 text-sm text-slate-500">
        <LockKeyhole size={14}/>{english ? "Read only" : "只读"}
      </span>
    </div>
    {count ? children : <p className="px-5 py-7 text-center text-sm text-muted-foreground">
      {english ? "No KR history for this quarter." : "本季度暂无 KR 历史记录。"}
    </p>}
  </section>;
}

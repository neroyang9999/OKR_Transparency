"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChevronsDown, ChevronsUp } from "lucide-react";

export function ObjectiveList({ children, heading, english, empty }: {
  children: ReactNode; heading: ReactNode; english: boolean; empty: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(true);
  const Icon = open ? ChevronsUp : ChevronsDown;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-white px-4 py-4 shadow-subtle xl:px-5">
        {heading}
        {!empty && <button className="grid h-9 w-9 place-items-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-blue-600"
          title={open ? (english ? "Collapse all" : "全部折叠") : (english ? "Expand all" : "全部展开")}
          onClick={() => {
            list.current?.querySelectorAll<HTMLDetailsElement>(":scope > details").forEach(group => { group.open = !open; });
            setOpen(!open);
          }}>
          <Icon size={16}/>
        </button>}
      </div>
      <div ref={list} onToggle={event => setOpen(!!event.currentTarget.querySelector(":scope > details[open]"))}>
        {children}
      </div>
    </>
  );
}

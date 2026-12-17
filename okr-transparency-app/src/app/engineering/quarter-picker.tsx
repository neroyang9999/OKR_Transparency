"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { quarterLabel, quarterStatus } from "./model";
import { confirmLeave } from "./month-editor";
import s from "./board.module.css";

export type QuarterChoice = { id: string; href: string };

export function QuarterPicker({ current, choices, english, revision }: {
  current: string; choices: QuarterChoice[]; english: boolean; revision?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = english ? "Select quarter" : "选择季度";
  return (
    <div className={s.picker}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}>
      <button ref={trigger} type="button" className={s.outline} aria-expanded={open}
        aria-label={label + " " + quarterLabel(current)} onClick={() => setOpen(!open)}>
        <CalendarDays size={16} />{quarterLabel(current)}<ChevronDown size={14} />
      </button>
      {open && <nav className={s.quarters} aria-label={label}>
        {choices.map(({ id, href }) => (
          <Link key={id} href={href} prefetch={false} aria-current={id === current ? "page" : undefined}
            onNavigate={event => {
              if (id === current || !confirmLeave(english)) {
                event.preventDefault();
                trigger.current?.focus();
              }
              setOpen(false);
            }}>
            <span>{quarterLabel(id)}</span>
            <small>{quarterStatus(id, english, revision)}</small>
            {id === current && <Check size={15} />}
          </Link>
        ))}
      </nav>}
    </div>
  );
}

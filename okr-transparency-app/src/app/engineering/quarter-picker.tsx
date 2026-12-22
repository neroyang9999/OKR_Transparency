"use client";

import {useCalendar} from "@/components/quarter-calendar";
import {actionQuarterCaption,actionQuarterStage} from "../my/quarter";
import Link from "next/link";
import { useRef, useState, useLayoutEffect } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { activePeriod, period, quarterHref, quarterLabel, quarterStatus } from "./model";
import { confirmLeave } from "./month-editor";
import s from "./board.module.css";

type Phase = ReturnType<typeof actionQuarterStage>;
export type QuarterChoice = { id: string; stage?:string; caption?:string; phase?:Phase; href: string };
const phaseOf = (choice: QuarterChoice): Phase => choice.phase ??
  (choice.id === activePeriod ? "active" : choice.id === period ? "planning" : "archived");

export function QuarterPicker({ current, choices, english, revision, onSwitch, compact, status }: {
  current: string; choices: QuarterChoice[]; english: boolean; revision?: boolean; onSwitch?:(id:string)=>void; compact?:boolean;
  /** A more precise phase than the quarter list has, such as closing. Null when the page shows it itself. */
  status?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const menu=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    if(!open||!menu.current)return
    const node=menu.current
    function place(){
      node.style.transform=""
      const bounds=node.getBoundingClientRect()
      const delta=Math.max(10-bounds.left,Math.min(0,document.documentElement.clientWidth-10-bounds.right))
      if(delta)node.style.transform="translateX("+delta+"px)"
    }
    place()
    window.addEventListener("resize",place)
    return ()=>window.removeEventListener("resize",place)
  },[open])
  const trigger = useRef<HTMLButtonElement>(null);
  const {calendar}=useCalendar(open&&!onSwitch)
  if(calendar&&!onSwitch)choices=[...calendar.periods.filter(p=>p.source==="workspace").map(p=>({
    id:p.id,stage:p.status,phase:actionQuarterStage(p),caption:actionQuarterCaption(p,english),href:quarterHref(p.id,english)
  })),...choices.filter(p=>!p.stage&&!calendar.periods.some(row=>row.id===p.id&&row.source==="workspace"))]
  const label = english ? "Select quarter" : "选择季度";
  const selected = choices.find(choice => choice.id === current) ?? { id: current, href: "" };
  const phase = status === null || compact ? null : status ?? selected.caption ?? quarterStatus(current, english, revision);
  return (
    <div className={s.picker} data-compact={compact||undefined}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}>
      <button ref={trigger} type="button" className={s.outline} aria-expanded={open}
        aria-label={onSwitch?(english?"Switch quarter":"切换季度"):label + " " + quarterLabel(current)} onClick={() => setOpen(!open)}>
        <CalendarDays size={16} />{quarterLabel(current)}
        {phase && <small data-phase={phaseOf(selected)}>{phase}</small>}<ChevronDown size={14} />
      </button>
      {open && <nav ref={menu} className={s.quarters} aria-label={label}>
        {choices.map(choice => { const { id, href, caption } = choice; return (
          <Link key={id} href={href} prefetch={false} aria-current={id === current ? "page" : undefined}
            onNavigate={event => {
              if(onSwitch){
                event.preventDefault();
                if(id!==current)onSwitch(id);
                trigger.current?.focus();
              } else if (id === current || !confirmLeave(english)) {
                event.preventDefault();
                trigger.current?.focus();
              }
              setOpen(false);
            }}>
            <span>{quarterLabel(id)}</span>
            {phaseOf(choice) === "archived" ? <span className="sr-only">{caption ?? quarterStatus(id,english,revision)}</span>
              : <small data-phase={phaseOf(choice)}>{caption ?? quarterStatus(id,english,revision)}</small>}
          </Link>
        ); })}
      </nav>}
    </div>
  );
}

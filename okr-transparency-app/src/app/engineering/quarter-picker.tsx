"use client";

import {useCalendar} from "@/components/quarter-calendar";
import {periodCaption} from "@lab/calendar.mjs"
import Link from "next/link";
import { useRef, useState, useLayoutEffect } from "react";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { activePeriod, quarterLabel, quarterStatus } from "./model";
import { confirmLeave } from "./month-editor";
import s from "./board.module.css";

export type QuarterChoice = { id: string; stage?:string; caption?:string; href: string };

export function QuarterPicker({ current, choices, english, revision, onSwitch, compact }: {
  current: string; choices: QuarterChoice[]; english: boolean; revision?: boolean; onSwitch?:(id:string)=>void; compact?:boolean;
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
  if(calendar&&!onSwitch)choices=[...calendar.periods.filter(p=>p.source==="workspace").map(p=>({id:p.id,stage:p.status,href:"/engineering?period="+p.id+(english?"&lang=en":"")})),...choices.filter(p=>!p.stage)]
  const integrated=choices.some(choice=>choice.stage)
  const label = english ? "Select quarter" : "选择季度";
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
        <CalendarDays size={16} />{quarterLabel(current)}<ChevronDown size={14} />
      </button>
      {open && <nav ref={menu} className={s.quarters} aria-label={label}>
        {choices.map(({ id, href, stage, caption }) => (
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
            <small>{caption ?? (stage ? periodCaption({status:stage,source:"workspace"},english) : integrated&&id===activePeriod ? (english?"Report":"工程月报") : quarterStatus(id,english,revision))}</small>
            {id === current && <Check size={15} />}
          </Link>
        ))}
      </nav>}
    </div>
  );
}

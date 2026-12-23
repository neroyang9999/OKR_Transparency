"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MemberDrawer } from "../app/my/member-roster";
import type { MemberPreview } from "../lib/okr/member-preview";
import { useLanguage } from "./language";
import { Badge } from "./ui/badge";

type Selection = {
  source: HTMLButtonElement;
  links: string[];
  index: number;
};

// Follow the visible names in page order without adding people from another team or period.
function selection(source: HTMLButtonElement, href: string): Selection {
  const scope = source.closest("dialog[open]") ?? document;
  const params = new URL(href, location.origin).searchParams;
  const links = new Set<string>();
  for (const button of scope.querySelectorAll<HTMLButtonElement>("button[data-member-href]")) {
    if (!button.getClientRects().length) continue;
    const candidate = button.dataset.memberHref!;
    const query = new URL(candidate, location.origin).searchParams;
    if (query.get("team") === params.get("team") && query.get("period") === params.get("period")) links.add(candidate);
  }
  const ordered = [...links.add(href)];
  return { source, links: ordered, index: ordered.indexOf(href) };
}

export function MemberName({ href, children, className = "member-link" }: {
  href?: string; children: ReactNode; className?: string;
}) {
  const [active, setActive] = useState<Selection | null>(null);
  const id = useId();
  if (!href) return <>{children}</>;
  return <>
    <button type="button" className={className} data-member-href={href}
      aria-haspopup="dialog" aria-expanded={!!active} aria-controls={active ? id : undefined}
      onClick={event => {
        event.stopPropagation();
        setActive(selection(event.currentTarget, href));
      }}>
      {children}
    </button>
    {active && createPortal(
      <Preview id={id} active={active} select={index => setActive({...active, index})}
        dismiss={() => {
          setActive(null);
          active.source.focus({preventScroll:true});
        }}/>,
      active.source.closest("dialog[open]") ?? document.body
    )}
  </>;
}

function Preview({ id, active, select, dismiss }: {
  id: string; active: Selection; select: (index: number) => void; dismiss: () => void;
}) {
  const href = active.links[active.index];
  const [result, setResult] = useState<{href: string; data?: MemberPreview} | null>(null);
  const query = new URL(href, location.origin).searchParams;
  const english = useLanguage().lang === "en";

  useEffect(() => {
    const request = new AbortController();
    fetch("/api/okrs/member-preview" + new URL(href, location.origin).search, {
      signal: request.signal, cache: "no-store"
    }).then(response => {
      if (!response.ok) throw new Error("Member preview unavailable");
      return response.json();
    }).then(data => {
      if (!request.signal.aborted) setResult({href, data});
    }).catch(() => {
      if (!request.signal.aborted) setResult({href});
    });
    return () => request.abort();
  }, [href]);

  const data = result?.href === href ? result.data : undefined;
  const published = !!data?.objectives.length;
  const badge = <Badge tone={published ? "green" : "gray"}>
    {published ? (english ? "Published" : "已发布") : (english ? "Not published" : "未发布")}
  </Badge>;
  return <MemberDrawer id={id} team={data?.team ?? ""} period={data?.period ?? ""} english={english}
    index={active.index} count={active.links.length} select={select} dismiss={dismiss}
    error={result?.href === href && !data}
    member={data && {name:data.name, email:query.get("member")!, href, badge, hasDraft:false, objectives:data.objectives}}/>;
}

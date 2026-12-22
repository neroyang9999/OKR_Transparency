"use client";

import { useEffect, useRef, useState } from "react";
import { monthKey, period, type Entry } from "./model";

export function confirmLeave(english: boolean) {
  return !document.querySelector('[data-okr-dirty="true"]') ||
    window.confirm(english ? "Discard unsaved changes?" : "放弃尚未保存的更改？");
}

export function guardNavigation(english: boolean) {
  return (event: { preventDefault(): void }) => {
    if (!confirmLeave(english)) event.preventDefault();
  };
}

export function useUnsavedWarning(dirty: boolean, english: boolean) {
  useEffect(() => {
    if (!dirty) return;
    function unload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    // Same-document history traversal does not trigger beforeunload.
    const { href } = window.location;
    const state = window.history.state;
    function back(event: PopStateEvent) {
      if (confirmLeave(english)) return;
      event.stopImmediatePropagation();
      window.history.pushState(state, "", href);
    }
    window.addEventListener("beforeunload", unload);
    window.addEventListener("popstate", back, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("popstate", back, true);
    };
  }, [dirty, english]);
}

export function useMonthEntries(id: string, initial: Record<string, Entry>, meeting: boolean, english: boolean, production = false) {
  const [entries, setEntries] = useState(initial);
  const [stale, setStale] = useState(false);
  const revision = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (production && id === period) return;
    let active = true;
    async function refresh() {
      if (document.hidden) return;
      const pending = ++revision.current;
      try {
        const result = await fetch("/api/engineering/month?period=" + id, { cache: "no-store" });
        if (!result.ok) throw Error();
        const data = await result.json();
        if (!active || pending !== revision.current) return;
        setEntries(data.entries);
        setStale(false);
      } catch {
        if (active && pending === revision.current) setStale(true);
      }
    }
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel("okr-month-" + id);
      channel.current.onmessage = refresh;
    }
    void refresh();
    const timer = production && meeting ? window.setInterval(refresh, 30000) : undefined;
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id, meeting, production]);

  async function saveEntry(kr: string, month: number, entry: Entry, previous: Entry | null) {
    const response = await fetch("/api/engineering/month", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({period:id, month, id:kr, entry, simulated:id === period, previous})
    });
    const result = await response.json();
    if (!response.ok) {
      if (!english) throw Error(result.error || "保存失败，请重试。");
      if (response.status === 409) throw Error("This entry has changed. Review the latest version before trying again.");
      if (response.status === 403) throw Error(production ? "You cannot update this KR for the selected month." : "Check your selected owner and whether updates are allowed.");
      if (response.status === 503) throw Error("Several people are saving at once. Try again shortly.");
      throw Error("Unable to save. Check your entry and try again.");
    }
    revision.current++;
    setEntries(result.entries);
    setStale(false);
    channel.current?.postMessage("saved");
    return result.entries[monthKey(kr, month)] as Entry;
  }
  return { entries, saveEntry, stale };
}

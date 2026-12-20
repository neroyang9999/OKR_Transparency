"use client";

import {useCalendar} from "./quarter-calendar";
import Link,{Local} from "@lab/local";
import {useContext} from "react";
import Image from "next/image";
import { usePathname, useSearchParams, type ReadonlyURLSearchParams } from "next/navigation";
import { signIn, signOut, useSession } from "next-auth/react";
import { BarChart3, BriefcaseBusiness, GitBranch, Search, Table2, UserRound, Users } from "lucide-react";
import { useAppIdentity } from "@/components/auth-provider";
import { APP_VERSION } from "@/lib/app-version";
import { activePeriod, quarterLabel } from "@/app/engineering/model";
import { guardNavigation } from "@/app/engineering/month-editor";
import { hrefWithLang, normalizeLang, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import styles from "./preview-nav.module.css";

const defaultBoard = "/engineering?period=" + activePeriod;

export function AppShell({
  children,
  active,
  teamScope,
  hideNavigation = false
}: {
  children: React.ReactNode;
  active: string;
  teamScope?: { team?: string; period: string };
  hideNavigation?: boolean;
}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const ctx=useContext(Local);
  const identity = useAppIdentity();
  const {calendar}=useCalendar(!ctx);
  const requested=teamScope?.period||searchParams.get("period");
  const linked=calendar?.periods.find(p=>p.id===requested&&p.hasBoard);
  const boardHref = ctx ? "/engineering?period="+ctx.period : linked?"/engineering?period="+linked.id:defaultBoard;
  const lang = ctx ? (ctx.english?"en":"zh") : normalizeLang(searchParams.get("lang") ?? undefined);
  const { data: session } = useSession();
  const currentEmail = identity.mode === "iap" ? identity.email : session?.user?.email;
  const preview = identity.preview;
  const engineering = preview || identity.engineering;
  const zh = lang === "zh";
  const onBoard = pathname === "/engineering";
  const boardPeriod = preview && (teamScope?.period ?? searchParams.get("period")) === "2027-q1";
  const inTeamView = pathname === "/" || pathname === "/teams";
  const teamPeriodHint = onBoard && teamScope && teamScope.period !== (searchParams.get("period") || activePeriod)
    ? " · " + quarterLabel(teamScope.period) : "";
  const activeNav = inTeamView || active === "teams" ? "overview" : active;
  const home = hrefWithLang(engineering ? boardHref : "/", lang);
  const report = hrefWithLang(boardHref + "&tab=monthly", lang);
  const accountLabel = ctx?.actor || (preview ? (zh ? "本地预览" : "Local preview") : currentEmail || (zh ? "账户" : "Account"));

  // Only the standalone master has a separate scope. Q1 drill-downs are team pages.
  const scope = new URLSearchParams();
  if (onBoard && teamScope?.period) scope.set("period", teamScope.period);
  if (!onBoard) {
    const team = teamScope ? teamScope.team : searchParams.get("team");
    const period = teamScope?.period ?? searchParams.get("period");
    if (team) scope.set("team", team);
    if (period) scope.set("period", period);
  }
  if(ctx?.tab==="monthly"){scope.set("month",String(ctx.calendarMonth(ctx.month)));scope.set("tab","monthly")}
  const scopedHref = (path: string) => hrefWithLang(`${path}?${scope}`, lang);
  const searchHref = scopedHref("/search");
  const navItems = [
    { href: home, id: "engineering", label: zh ? "工程总表" : "Engineering", icon: Table2 },
    { href: ctx ? scopedHref("/my") : hrefWithLang((identity.localWorkspace)?"/my?period="+(teamScope?.period||searchParams.get("period")||calendar?.periods.find(p=>p.source==="team"&&p.teamStatus==="active")?.id||""):"/my", lang), id: "myActions", label: t(lang, "myActions")+(identity.localWorkspace&&onBoard?teamPeriodHint:""), icon: BriefcaseBusiness },
    { href: scopedHref("/"), id: "overview", label: t(lang, "teamOkrs") + teamPeriodHint, icon: Users },
    { href: scopedHref("/map"), id: "okrMap", label: t(lang, "okrMap"), icon: GitBranch }
  ].filter(item => engineering || item.id !== "engineering");

  // Tabs use history.replaceState on the board. Explicit links back to that route must reset its local state.
  function navigate(href: string) {
    if (!onBoard || (href !== home && href !== report)) return guardNavigation(!zh);
    return (event: { preventDefault(): void }) => {
      // The form's beforeunload handler guards full reloads.
      event.preventDefault();
      window.location.assign(href);
    };
  }

  const workspace = !hideNavigation && (onBoard || pathname === "/" || pathname === "/my");

  return (
    <div className={cn(styles.shell, workspace && styles.workspace)}>
      <header className={cn(styles.header, !onBoard && "sticky top-0 z-20")}>
        <div className={styles.bar}>
          <Link href={home} prefetch={false} onNavigate={navigate(home)} className={styles.brand}>
            <Image src="/unitx-x-logo.png" alt="UnitX" width={40} height={32} unoptimized />
            <span>{t(lang, "brandTitle")}</span>
          </Link>
          {!hideNavigation && (
            <nav aria-label={zh ? "主导航" : "Main navigation"}>
              {navItems.map(({ href, id, label, icon: Icon }) => (
                <Link
                  key={id}
                  href={href}
                  prefetch={false}
                  onNavigate={navigate(href)}
                  aria-current={activeNav === id ? "page" : undefined}
                  aria-label={label}
                  title={label}
                >
                  <Icon size={16} /><span data-label={label}>{label}</span>
                </Link>
              ))}
            </nav>
          )}
          <div className={styles.tools}>
            {!hideNavigation && (
              <>
                {ctx && preview && <button className={styles.indicator} title={zh?"切换模拟身份":"Switch local role"} onClick={()=>ctx.open("identity")}>{zh?"本地预览":"Local"} · {ctx.actor}</button>}
                {ctx && Object.keys(ctx.drafts).length>0 && <button className="text-xs text-blue-700" onClick={()=>ctx.open("drafts")}>{zh?"草稿":"Drafts"} {Object.keys(ctx.drafts).length}</button>}
                {!ctx && preview && <span className={styles.indicator}>
                  {onBoard ? accountLabel
                    : boardPeriod ? (zh ? "Q1 模拟进展" : "Q1 demo")
                    : zh ? "本地示例" : "Local sample"}
                </span>}
                <Link
                  className={styles.search}
                  href={searchHref}
                  prefetch={false}
                  onNavigate={navigate(searchHref)}
                  title={t(lang, "search")}
                  aria-label={t(lang, "search")}
                  aria-current={active === "search" ? "page" : undefined}
                >
                  <Search size={18} />
                </Link>
              </>
            )}
            <LanguageToggle pathname={pathname} searchParams={searchParams} />
            {!hideNavigation && (
              <details
                className={styles.account}
                onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
                onKeyDown={event => { if (event.key === "Escape") event.currentTarget.open = false; }}
              >
                <summary aria-label={preview ? (zh ? "本地预览账户" : "Preview account") : accountLabel} title={accountLabel}><UserRound size={17} /></summary>
                <div>
                  <small>{accountLabel} · v{APP_VERSION}</small>
                  {ctx && [["period","季度管理","Quarters"],...(preview?[["identity","切换模拟身份","Switch local role"]]:[]),...(ctx.manager&&ctx.editable?[["org","组织与交接","Organization"]]:[]),["log","变更历史","History"],["guide","如何填写 OKR","Guide"]].map(([id,cn,en])=><button key={id} onClick={e=>{e.currentTarget.closest("details")?.removeAttribute("open");ctx.open(id)}}>{zh?cn:en}</button>)}
                  {ctx?.manager&&<Link href="/admin" prefetch={false}>{zh?"管理后台":"Admin"}</Link>}
                  {calendar?.defaultId&&!ctx&&<a href={"/engineering?period="+calendar.defaultId+(zh?"":"&lang=en")}>{zh?"返回季度工作区":"Quarter workspace"}</a>}
                  {engineering ? (
                    <Link prefetch={false} href={report} onNavigate={navigate(report)}>{zh ? "工程月报" : "Monthly progress"}</Link>
                  ) : identity.mode === "authjs" && (
                    currentEmail
                      ? <button type="button" onClick={() => void signOut()}>{zh ? "退出登录" : "Sign out"}</button>
                      : <button type="button" onClick={() => void signIn("google")}>{zh ? "登录" : "Sign in"}</button>
                  )}
                </div>
              </details>
            )}
          </div>
        </div>
      </header>
      {!hideNavigation && inTeamView && (
        <nav className={cn(styles.board, styles.teamTabs)} aria-label={zh ? "团队视图" : "Team views"}>
          <Link href={scopedHref("/")} prefetch={false} onNavigate={guardNavigation(!zh)} aria-current={pathname === "/" ? "page" : undefined}>
            <Users size={16} />{zh ? "团队目标" : "Objectives"}
          </Link>
          <Link href={scopedHref("/teams")} prefetch={false} onNavigate={guardNavigation(!zh)} aria-current={pathname === "/teams" ? "page" : undefined}>
            <BarChart3 size={16} />{zh ? "团队统计" : "Statistics"}
          </Link>
        </nav>
      )}
      <main className={workspace
        ? styles.content
        : cn("mx-auto px-5 py-6 short:py-4", active === "okrMap" ? "max-w-none" : "max-w-7xl")}>
        {children}
      </main>
    </div>
  );
}

function LanguageToggle({
  pathname,
  searchParams
}: {
  pathname: string;
  searchParams: URLSearchParams | ReadonlyURLSearchParams;
}) {
  const currentLang = normalizeLang(searchParams.get("lang") ?? undefined);
  const hrefFor = (nextLang: "zh" | "en") => {
    const params = new URLSearchParams(searchParams.toString());
    if (nextLang === "en") params.set("lang", "en");
    else params.delete("lang");
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  };

  return (
    <div
      className="ml-2 inline-flex h-9 shrink-0 items-center rounded-md border border-border bg-white p-0.5 text-sm font-medium shadow-subtle"
      aria-label={t(currentLang, "languageLabel")}
    >
      {(["zh", "en"] as const).map((lang) => (
        <Link
          key={lang} data-locale={lang}
          href={hrefFor(lang)}
          onNavigate={lang === currentLang ? event => event.preventDefault() : guardNavigation(currentLang === "en")}
          prefetch={false}
          className={cn(
            "grid h-7 min-w-9 place-items-center rounded px-2 text-slate-600 hover:bg-slate-100 hover:text-slate-950",
            currentLang === lang && "bg-blue-50 text-blue-700"
          )}
          aria-current={currentLang === lang ? "true" : undefined}
        >
          {lang === "zh" ? t(currentLang, "chinese") : t(currentLang, "english")}
        </Link>
      ))}
    </div>
  );
}

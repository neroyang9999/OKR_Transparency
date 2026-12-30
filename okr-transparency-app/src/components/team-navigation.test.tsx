import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import TeamsPage from "../app/teams/page";
import SearchPage from "../app/search/page";
import { AppShell } from "./app-shell";
import { PeriodSwitcher } from "./period-switcher";
import { TeamSidebar } from "./team-sidebar";

const route = vi.hoisted(() => ({ path: "/", params: new URLSearchParams() }));
type Navigate = (event: { preventDefault(): void }) => void;
const links = vi.hoisted(() => new Map<string, Navigate>());
vi.mock("next/link", () => ({
  default: ({ href, onNavigate, children }: { href: string; onNavigate?: Navigate; children: React.ReactNode }) => {
    if (onNavigate) links.set(href, onNavigate);
    return <a href={href}>{children}</a>;
  }
}));
vi.mock("next/navigation", () => ({
  usePathname: () => route.path, useSearchParams: () => route.params, useRouter: () => ({})
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next-auth/react", () => ({ useSession: () => ({}) }));
const useAppIdentity = vi.hoisted(() => vi.fn((): {preview: boolean; engineering: boolean; mode: string; email: string; localWorkspace?: boolean; admin?: boolean} =>
  ({ preview: true, engineering: false, mode: "iap", email: "test@example.org" })));
vi.mock("@/components/auth-provider", () => ({ useAppIdentity }));
const calendar = vi.hoisted(() => ({ value: null as null | { periods: object[] } }));
vi.mock("./quarter-calendar", async original => ({ ...await original<object>(), useCalendar: () => ({ calendar: calendar.value }) }));
vi.mock("@/lib/app-version", () => ({ APP_VERSION: "test" }));
vi.mock("@/app/engineering/model", () => import("../app/engineering/model"));
vi.mock("@/app/engineering/month-editor", () => import("../app/engineering/month-editor"));
vi.mock("@/components/app-shell", () => import("./app-shell"));
vi.mock("@/components/login-panel", () => ({}));
vi.mock("@/components/okr-record-card", () => import("./okr-record-card"));
vi.mock("@/components/okr-status", () => import("./okr-status"));
vi.mock("@/components/ui/badge", () => import("./ui/badge"));
vi.mock("@/components/ui/card", () => import("./ui/card"));
vi.mock("@/lib/utils", () => import("../lib/utils"));
vi.mock("@/lib/team-colors", () => import("../lib/team-colors"));
vi.mock("@/lib/i18n", () => import("../lib/i18n"));
vi.mock("@/lib/periods", () => import("../lib/periods"));
vi.mock("@/lib/period-stages", () => import("../lib/period-stages"));
vi.mock("@/lib/person-names", () => import("../lib/person-names"));
vi.mock("@/lib/admin/person-names", () => ({
  loadPersonNames: async () => ({ record: () => ({ zh: "测试", en: "Test" }) })
}));
vi.mock("@/lib/okr/types", () => import("../lib/okr/types"));
vi.mock("@/lib/okr/search", () => import("../lib/okr/search"));
vi.mock("@/lib/engineering/preview", () => ({ previewEnabled: () => true }));
vi.mock("@/lib/admin/page-access", () => ({
  getPageAccess: async (period: string) => {
    const id = period === "2027-q1" ? period : "2026-q3";
    return { access: { role: "user", teams: [] }, adminConfig: { defaultPeriodId: id, periods: [{ id }], teams: [], users: [], settings: { defaultLanguage: "zh" } } };
  }
}));
vi.mock("@/lib/okr/drafts", () => ({
  readPeriodSnapshot: async () => ({
    records: Array.from({ length: 26 }, (_, i) => ({
      okr_id: "KR " + i, owner: "Test", objective: "Goal " + i, team: i < 5 ? "QA" : "AI",
      score: 0.4, confidence: i === 25 ? "Green" : "Yellow"
    }))
  })
}));
vi.mock("@/lib/okr/store", () => ({
  toOkrTreeResponse: (snapshot: object) => ({ ...snapshot, stats: { teams: ["QA", "AI"] } })
}));

function visit(path: string, query: string) {
  route.path = path;
  route.params = new URLSearchParams(query);
  return { searchParams: Promise.resolve(Object.fromEntries(route.params)) };
}

describe("team navigation", () => {
  afterEach(() => {
    links.clear();
    useAppIdentity.mockReset();
    calendar.value = null;
    vi.unstubAllGlobals();
  });

  it("shows the live engineering navigation for an IAP account without preview labels", () => {
    visit("/", "team=QA&period=2026-q3");
    useAppIdentity.mockReturnValueOnce({ preview: false, engineering: true, mode: "iap", email: "test@example.org" });
    const html = renderToStaticMarkup(<AppShell active="overview">Test</AppShell>);
    const nav = html.split("<nav")[1].split("</nav>")[0];
    expect(nav).toContain('href="/engineering"');
    expect(html).not.toMatch(/工程月报|tab=monthly/);
    expect(nav).toContain("工程总表");
    expect(html).toContain("test@example.org");
    expect(html).not.toMatch(/本地预览|本地示例|模拟进展|Local preview|Local sample|Q1 demo/);
  });

  it.each([[true, 2], [false, 0], [undefined, 0]])("offers the admin console only to administrators (%s)", (admin, entries) => {
    visit("/", "team=QA&period=2026-q3");
    useAppIdentity.mockReturnValue({ preview: false, engineering: true, mode: "iap", email: "test@example.org", admin });
    const html = renderToStaticMarkup(<AppShell active="overview">Test</AppShell>);
    // One in the bar, one in the account menu for narrow windows.
    expect(html.split('href="/admin"').length - 1).toBe(entries);
  });

  it("leads from every page of the quarter in progress to the one being planned", () => {
    const show = (path: string, period: string, status: string, scope?: { period: string }, hideNavigation = false) => {
      visit(path, period ? "period=" + period : "");
      useAppIdentity.mockReturnValue({ preview: false, engineering: true, mode: "iap", email: "test@example.org", localWorkspace: true });
      calendar.value = { periods: [{ id: "2027-q1", source: "workspace", status }, { id: "2026-q4", source: "engineering", status: "locked" }, { id: "2026-q3", source: "team", teamStatus: "active", hasBoard: true }] };
      return renderToStaticMarkup(<AppShell active="overview" teamScope={scope} hideNavigation={hideNavigation}>Test</AppShell>);
    };
    for (const path of ["/my", "/engineering", "/", "/teams", "/map"]) {
      const html = show(path, "", "setting", { period: "2026-q4" });
      expect(html).toContain("2027 Q1 正在制定，可以填写 OKR 了。");
      expect(html).toContain('href="/my?period=2027-q1"');
    }
    expect(show("/search", "2026-q4", "setting")).toContain("去填写");
    expect(show("/my", "", "active", { period: "2026-q4" })).not.toContain("去填写");
    expect(show("/my", "2026-q3", "setting", { period: "2026-q3" })).not.toContain("去填写");
    expect(show("/my", "", "setting", { period: "2026-q4" }, true)).not.toContain("去填写");
  });

  it("preserves the Q1 drill-down scope across team pages, without editor state", () => {
    visit("/", "team=QA&period=2027-q1&lang=en&mode=edit");
    const html = renderToStaticMarkup(<AppShell active="overview">Test</AppShell>);
    for (const path of ["/", "/teams", "/map", "/search"]) {
      expect(html).toContain(`href="${path}?team=QA&amp;period=2027-q1"`);
    }
  });

  it.each(["2026-q4", "2027-q1", "2026-q2"])("isolates the %s engineering master from team data", period => {
    visit("/engineering", "period=" + period + "&team=QA&lang=en");
    const html = renderToStaticMarkup(<AppShell active="engineering">Test</AppShell>);
    expect(html).toContain('href="/?view=team"');
    expect(html).toContain('href="/engineering"');
    expect(html).not.toContain("Monthly progress");
    for (const path of ["/map", "/search"]) expect(html).toContain(`href="${path}"`);
  });

  it("carries a confirmed shared quarter from engineering without copying the master team", () => {
    visit("/engineering", "period=2026-q3&team=QA&lang=en");
    const html = renderToStaticMarkup(<AppShell active="engineering" teamScope={{period:"2026-q3"}}>Test</AppShell>);
    for (const path of ["/", "/map", "/search"]) expect(html).toContain(`href="${path}?period=2026-q3"`);
  });

  it.each(["/engineering", "/my", "/", "/map"])("keeps the selected quarter across all four links from %s", path => {
    visit(path, "period=2026-q4&lang=en&mode=edit");
    useAppIdentity.mockReturnValue({ ...useAppIdentity(), localWorkspace: true });
    const html = renderToStaticMarkup(<AppShell active="overview" teamScope={{period:"2026-q4"}}>Test</AppShell>);
    const nav = html.split("<nav")[1].split("</nav>")[0];
    for (const target of ["/engineering", "/my", "/", "/map"]) {
      expect(nav).toContain(`href="${target}?period=2026-q4"`);
    }
    expect(nav).not.toMatch(/2026 Q|mode=edit|2026-q3/);
  });

  it("keeps the default team link free of Master, preview and editor parameters", () => {
    visit("/engineering", "tab=monthly&month=11&edit=a&group=Application");
    const html = renderToStaticMarkup(<AppShell active="engineering">Test</AppShell>);
    expect(html).toContain('href="/?view=team"');
    expect(html).not.toContain("master=");
  });

  it.each(["/search", "/map"])("guards %s only for changed forms", href => {
    visit("/engineering", "period=2026-q4&edit=KR1");
    renderToStaticMarkup(<AppShell active="engineering">Test</AppShell>);
    const querySelector = vi.fn().mockReturnValueOnce(null).mockReturnValue({});
    const confirm = vi.fn(() => false);
    vi.stubGlobal("document", { querySelector });
    vi.stubGlobal("window", { confirm });
    const preventDefault = vi.fn();
    links.get(href)!({ preventDefault });
    expect(confirm).not.toHaveBeenCalled();
    links.get(href)!({ preventDefault });
    expect(querySelector).toHaveBeenCalledWith('[data-okr-dirty="true"]');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("keeps member previews on the team page and guards navigation away from unsaved drafts", () => {
    visit("/", "team=QA&period=2026-q3&mode=edit");
    const member = { email: "test@example.org", displayName: { zh:"测试", en:"Test" }, role: "user" };
    const child = { name: "AI", owner: member, color: "blue", members: [] };
    const items = [{ ...child, name: "QA", members: [member], children: [child] }];
    const html = renderToStaticMarkup(<AppShell active="overview">
      <TeamSidebar items={items} selectedTeam="QA" period="2026-q3" lang="zh" />
      <PeriodSwitcher selectedPeriod="2026-q3" selectedTeam="QA" mode="edit" lang="zh" />
    </AppShell>);
    expect(html).toContain('data-member-href="/?team=QA&amp;period=2026-q3&amp;member=test%40example.org"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain('<a href="/?team=QA&amp;period=2026-q3&amp;member=');
    const confirm = vi.fn(() => false);
    vi.stubGlobal("document", { querySelector: () => ({}) });
    vi.stubGlobal("window", { confirm });
    const paths = [
      "/my", "/engineering", "/teams?team=QA&period=2026-q3",
      "/?team=AI&period=2026-q3",
      "/?team=QA&period=2026-q2&mode=edit"
    ];
    for (const path of paths) {
      const preventDefault = vi.fn();
      links.get(path)!({ preventDefault });
      expect(preventDefault).toHaveBeenCalledTimes(1);
    }
    expect(confirm).toHaveBeenCalledTimes(paths.length);
  });

  it("leads from the team pages to someone's own page", () => {
    const team = { name: "QA", owner: null, color: "blue", members: [], children: [] };
    const show = (props: object, lang: "zh" | "en" = "zh") => renderToStaticMarkup(<TeamSidebar items={[team]} selectedTeam="QA" period="2027-q1" lang={lang} {...props}/>);
    expect(show({ mine: ["QA"], self: "Mia" })).toContain("我的 OKR 与进展");
    expect(show({ mine: ["QA"], self: "Mia" }, "en")).toContain("My OKRs and progress");
    // Someone without a team has no page here, and the older quarters pass no name.
    expect(show({ mine: [], self: "Mia" })).not.toContain("我的 OKR");
    expect(show({ mine: ["QA"] })).not.toContain("我的 OKR");
  });

  it.each([["2027-q1", "2027-q1"], ["unknown", "2026-q3"]])("links search results to the resolved period for %s", async (period, resolved) => {
    const html = renderToStaticMarkup(await SearchPage(visit("/search", `team=QA&period=${period}&lang=en`)));
    expect(html).toContain(`href="/okr/KR%200?period=${resolved}"`);
    expect(html).toContain('title="测试">Test</div>');
  });

  it("counts the full queue and folds only the items after the sixth", async () => {
    const html = renderToStaticMarkup(await TeamsPage(visit("/teams", "period=2026-q3")));
    expect(html).toMatch(/需关注项<\/div><div[^>]*>25<\/div>/);
    const queue = html.split("<aside")[1];
    expect(queue.split("<details")[0].match(/<article/g)).toHaveLength(6);
    expect(queue.match(/<article/g)).toHaveLength(25);
    const filtered = renderToStaticMarkup(await TeamsPage(visit("/teams", "period=2026-q3&team=QA&lang=en")));
    expect(filtered).toMatch(/Needs attention<\/div><div[^>]*>5<\/div>/);
    expect(filtered.split("<aside")[1]).not.toContain("<details");
  });
});

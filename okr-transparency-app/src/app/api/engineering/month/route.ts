import { cookies } from "next/headers";
import { activePeriod, period as previewPeriod } from "../../../engineering/model";
import { getPageAccess } from "../../../../lib/admin/page-access";
import { allowsProgressUpdates } from "../../../../lib/period-stages";
import { decemberDue, readLiveMonths, saveLiveMonth } from "../../../../lib/engineering/live-months";
import { MonthError, readMonths, readQ4Months, saveMonth } from "../../../../lib/engineering/month-store";
import { engineeringLive, previewEnabled, q4Plan } from "../../../../lib/engineering/preview";

async function liveRequest(request: Request) {
  const { access, adminConfig } = await getPageAccess();
  if (!access || access.source === "admin-token") return Response.json({ error: "请先登录" }, { status: 401 });
  try {
    if (request.method === "GET" && new URL(request.url).searchParams.get("period") !== activePeriod) {
      return Response.json({ error: "不支持该季度" }, { status: 422 });
    }
    // The workspace asks for this so that December stays visible after the next quarter has started.
    if (request.method === "GET" && new URL(request.url).searchParams.get("due") === "1") {
      const due = await decemberDue(access, adminConfig, q4Plan());
      return Response.json({ mine: due?.mine.length ?? 0, others: due?.others ?? 0 }, { headers: { "Cache-Control": "no-store" } });
    }
    const entries = request.method === "PUT"
      ? await saveLiveMonth(access, adminConfig, q4Plan(), await request.json().catch(() => null))
      : await readLiveMonths(q4Plan());
    return Response.json({ entries }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof MonthError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "月报读写失败，请刷新后核对" }, { status: 500 });
  }
}

function checkPreview(request: Request) {
  const host = request.headers.get("host") ?? "";
  const origin = request.headers.get("origin");
  if (!previewEnabled() || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)) {
    return Response.json({ error: "本地预览未启用" }, { status: 404 });
  }
  if (origin && origin !== "http://" + host && origin !== "https://" + host) {
    return Response.json({ error: "请从本机预览页提交" }, { status: 403 });
  }
}

export async function GET(request: Request) {
  if (engineeringLive()) return liveRequest(request);
  const blocked = checkPreview(request);
  if (blocked) return blocked;
  const id = new URL(request.url).searchParams.get("period");
  if (id !== activePeriod && id !== previewPeriod) return Response.json({ error: "不支持该季度" }, { status: 422 });
  const { access } = id === activePeriod ? await getPageAccess() : await getPageAccess(previewPeriod);
  if (!access) return Response.json({ error: "请先登录" }, { status: 401 });
  const entries = id === activePeriod ? await readQ4Months() : await readMonths();
  return Response.json({ entries }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  if (engineeringLive()) return liveRequest(request);
  const blocked = checkPreview(request);
  if (blocked) return blocked;

  const body = await request.json().catch(() => null);
  const q4 = body?.period === activePeriod;
  const { access, adminConfig } = q4 ? await getPageAccess() : await getPageAccess(previewPeriod);
  if (!access) return Response.json({ error: "请先登录" }, { status: 401 });
  if (q4) {
    if (body.simulated === true) return Response.json({ error: "Q4 不接受模拟进展" }, { status: 422 });
  } else {
    if (body?.period !== previewPeriod) return Response.json({ error: "仅支持 2026 Q4 和 2027 Q1" }, { status: 422 });
    const period = adminConfig.periods.find(p => p.id === body.period);
    // A planning-quarter rehearsal writes only to the local preview's months.json.
    const rehearsal = period?.status === "setting" && body.simulated === true;
    if (!rehearsal && !allowsProgressUpdates(period?.status)) {
      return Response.json({ error: "该季度未开放填报" }, { status: 403 });
    }
  }

  const raw = (await cookies()).get(q4 ? "okr-q4-person" : "okr-preview-person")?.value;
  try {
    const person = raw ? decodeURIComponent(raw) : undefined;
    await saveMonth(person, body.id, body.month, body.entry, body.previous, body.period);
    return Response.json({ entries: q4 ? await readQ4Months() : await readMonths() });
  } catch (error) {
    if (error instanceof URIError) return Response.json({ error: "请重新选择负责人" }, { status: 400 });
    if (error instanceof MonthError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "本机月报读写失败，请刷新后核对" }, { status: 500 });
  }
}

import { notFound, redirect } from "next/navigation";
import { quarterChoices, readArchive } from "@/lib/engineering/archive";
import { engineeringLive, previewEnabled } from "@/lib/engineering/preview";
import { getPageAccess } from "@/lib/admin/page-access";

// Keep links saved before the Master archive moved into the engineering board.
export default async function HistoryPage({ searchParams }: {
  searchParams: Promise<{ quarter?: string; group?: string; lang?: string }>
}) {
  if (!previewEnabled() && !engineeringLive()) notFound();
  if (!(await getPageAccess()).access) notFound();
  const { quarter, group, lang } = await searchParams;
  const archive = await readArchive();
  const choices = quarterChoices(archive, lang === "en", group);
  const target = choices.find(item => item.id === (quarter ?? archive[0]?.period));
  if (!target) notFound();
  redirect(target.href);
}

import { cookies } from "next/headers";
import { validMonth } from "@/app/engineering/model";
import { previewData } from "./projection";
import { previewDefaultOwner } from "./month-store";

export async function previewSession() {
  const [jar, data] = await Promise.all([cookies(),previewData()]);
  const selected = jar.get("okr-preview-person")?.value;
  const person = data.groups.flatMap(g => g.rows).find(kr =>
    kr.owner !== "待确认" && (kr.owner === selected || encodeURIComponent(kr.owner) === selected))?.owner;
  return {data, initialPerson: person || previewDefaultOwner(data.groups), initialMonth: validMonth(jar.get("okr-preview-month")?.value)};
}

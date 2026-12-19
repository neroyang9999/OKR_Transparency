import { translateText, type Lang } from "../i18n";
import type { ProgressNote } from "./progress-notes";
import type { OkrRecord } from "./types";

export function previewObjectives(personal: OkrRecord[], notes: ProgressNote[], periodId: string, lang: Lang) {
  function preview(row: OkrRecord) {
    return {
      id: row.okr_id, score: row.score, confidence: row.confidence,
      title: translateText(row.kr || row.objective, lang, row.kr ? row.localized?.kr : row.localized?.objective),
      risk: translateText(row.risks, lang, row.localized?.risks),
      decision: translateText(row.decisions_needed, lang, row.localized?.decisionsNeeded)
    };
  }

  return personal.filter(row => !row.kr).map(objective => ({
    ...preview(objective),
    results: personal.filter(row => row.kr && row.parent_id === objective.okr_id).map(preview),
    note: notes.find(note => note.periodId === periodId && note.team === objective.team && note.objectiveId === objective.okr_id)?.summary
  }));
}

export type MemberPreview = {
  name: string;
  team: string;
  period: string;
  objectives: ReturnType<typeof previewObjectives>;
};

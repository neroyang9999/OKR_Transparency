export type PersonName = { zh: string; en: string; pinyin?: string };

function compact(text: string) {
  return text.toLowerCase().replace(/[\s.()·-]+/g, "");
}

export function matchesPersonName(name: PersonName, query: string) {
  const needle = compact(query);
  if (!needle) return !query.trim();
  return [name.zh, name.en, name.pinyin].some(value => {
    if (!value) return false;
    const parts = value.split(/\s+/);
    return compact(value).includes(needle) || (parts.length > 1 && compact(parts.reverse().join("")).includes(needle));
  });
}

import { directEngineering } from "../../local/team-structure.mjs";

const teamColors: Record<string, string> = {
  emerald: "#10b981",
  violet: "#8b5cf6",
  amber: "#f59e0b",
  rose: "#f43f5e",
  slate: "#64748b",
  blue: "#3b82f6"
};

/** Resolves an admin-config team color ("emerald" or "bg-emerald-500") to its hex value. */
export function teamColor(color?: string) {
  const key = (color ?? "").replace(/^bg-/, "").replace(/-\d+$/, "");
  return teamColors[key] ?? teamColors.blue;
}

export function teamInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

const engineeringMarks: Record<string, [string, string]> = {
  "Application Team": ["App", "#3566d9"], "System & Infra Team": ["S&I", "#087d91"],
  "QA Team": ["QA", "#b26b10"], "Algorithm Team": ["Alg", "#6554c0"],
  "TPM Team": ["TPM", "#3958b9"], Hardware: ["HW", "#128367"],
  "Advanced Technology": ["AT", "#933da0"], "AP OPS": ["AP", "#b74462"]
};

export function teamMark(name: string, period: string, color?: string) {
  const mark = directEngineering(period) ? engineeringMarks[name] : undefined;
  const override = directEngineering(period) && color && (color !== "blue" || !mark);
  return { initials: mark?.[0] ?? teamInitials(name), color: override ? teamColor(color) : mark?.[1] };
}

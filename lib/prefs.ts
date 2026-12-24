/** 県名と県別ページの URL（/pref/<slug>）。県別の着地ページは 2026-11-05 新設（審査員8） */
export const PREF_SLUG: Record<string, string> = {
  神奈川: "kanagawa",
  静岡: "shizuoka",
  山梨: "yamanashi",
  千葉: "chiba",
  東京: "tokyo",
};
export const PREF_BY_SLUG: Record<string, string> = Object.fromEntries(
  Object.entries(PREF_SLUG).map(([name, slug]) => [slug, name])
);

/** 「東京」→「東京都」、ほかは「◯◯県」。`${pref}県` と書くと「東京県」になる（2026-12-24 再審査で全員が指摘） */
export const prefFull = (pref: string) => (pref === "東京" ? "東京都" : `${pref}県`);

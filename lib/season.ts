/**
 * 営業期間（season）の文を、一覧カードの1行に読みかえる（2026-12-24 審査4）。
 *
 * - 「通年」で始まる → 通年営業（こだわり条件「通年営業」と同じ基準）
 * - 「要確認」で始まる・未確認と書いてある → 営業期間 未確認
 * - 「4月〜11月」のような月の範囲が読める → 営業 4月〜11月（長い文は先頭の範囲だけ）
 * - それ以外 → 季節営業／営業日は詳細で確認（文を推測で読みかえない）
 *
 * 「今月は休業期間」と言ってよいのは certain のときだけ。範囲の外にも営業日があると読める文
 * （「12月〜3月は土日のみ営業」「期間外は要相談」「状況により変動」など）は certain にしない。
 * 今月の判定は閲覧時に行う（components/OffSeasonChip.tsx）。静的サイトなので、ビルド時に判定すると翌月には嘘になる。
 */
export type SeasonInfo =
  | { kind: "yearRound" }
  | { kind: "unknown" }
  | { kind: "range"; from: number; to: number; certain: boolean }
  | { kind: "seasonal" }
  | { kind: "other" };

const RANGE = /(\d{1,2})月[^〜～\-–。（(]{0,12}?[〜～\-–]\s*(\d{1,2})月/;
const NOT_CERTAIN = /のみ|要相談|要問合|問い合わせ|要確認|変動|別途|期間外|予定|貸切|限定/;

export function parseSeason(season: string | undefined | null): SeasonInfo {
  const s = (season ?? "").trim();
  if (!s) return { kind: "unknown" };
  if (s.startsWith("通年")) return { kind: "yearRound" };
  if (s.startsWith("要確認")) return { kind: "unknown" };
  const m = s.match(RANGE);
  if (m) {
    const from = Number(m[1]);
    const to = Number(m[2]);
    if (from >= 1 && from <= 12 && to >= 1 && to <= 12) return { kind: "range", from, to, certain: !NOT_CERTAIN.test(s) };
  }
  if (/通年/.test(s)) return { kind: "yearRound" };
  if (/要確認|未確認|明記|記載なし/.test(s)) return { kind: "unknown" };
  if (/季|シーズン|春|夏|秋|冬|休業|終了/.test(s)) return { kind: "seasonal" };
  return { kind: "other" };
}

/** その月が範囲の中か（11月〜3月のような年またぎも扱う） */
export function inSeason(from: number, to: number, month: number): boolean {
  return from <= to ? month >= from && month <= to : month >= from || month <= to;
}

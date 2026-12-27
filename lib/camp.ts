import type { Campground, OfficialFacts } from "./types";
import data from "../data/campgrounds.json";
import factsDoc from "../data/official-facts-2026-11-05.json";
import watchDoc from "../data/watch-status.json";

/** 公式ページの原文から抜き出した記述を、施設に付ける（元データは書き換えない） */
const FACTS = (factsDoc as { fetchedAt: string; facts: Record<string, OfficialFacts> });
const WATCH = watchDoc as Record<string, { s: string; at: string; min: number; max: number }>;
/** 見張りの結果は、その時の料金のままで、人が確かめた日より後のものだけ使う（料金を直したら自動で消える） */
function watchOf(c: Campground): Campground["priceWatch"] {
  const w = WATCH[c.slug];
  if (!w || c.priceVerified !== true || w.min !== c.priceMin || w.max !== c.priceMax || c.lastVerified >= w.at) return undefined;
  return w.s === "changed" || w.s === "ok" ? { s: w.s, at: w.at } : undefined;
}
export const campgrounds: Campground[] = (data as Campground[]).map((c) => {
  const f = FACTS.facts[c.slug];
  const priceWatch = watchOf(c);
  if (!f && !priceWatch) return c;
  return { ...c, ...(f && { officialFacts: { ...f, fetchedAt: FACTS.fetchedAt } }), ...(priceWatch && { priceWatch }) };
});

export * from "./camp-core";
import { hasEvidence, PLACEHOLDER_VERIFIED_DATE } from "./camp-core";

/**
 * 一覧・地図・件数表示に使う「掲載中」の施設。
 *
 * status が 'active' でないもの（閉鎖・営業状況未確認）は訪問を勧めてはいけないので
 * 一覧から外す。ただし既存リンク対策として詳細ページとサイトマップは残すため、
 * そちら側は素の `campgrounds` を使うこと。
 */
export const activeCampgrounds: Campground[] = campgrounds.filter(
  (c) => c.status === "active"
);

/** 公開根拠が揃う通常掲載。既存の詳細URLは消さず、一覧の既定おすすめだけを分ける。 */
export const evidenceBackedCampgrounds: Campground[] = activeCampgrounds.filter(hasEvidence);
export const evidencePendingCampgrounds: Campground[] = activeCampgrounds.filter((c) => !hasEvidence(c));

export function latestVerifiedDate(camps: Campground[] = campgrounds): string | null {
  const dates = camps
    .map((c) => c.lastVerified)
    .filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d))
    .filter((d) => d !== PLACEHOLDER_VERIFIED_DATE);
  if (dates.length === 0) return null;
  return dates.reduce((a, b) => (a > b ? a : b));
}

export function getCampground(slug: string): Campground | undefined {
  return campgrounds.find((c) => c.slug === slug);
}

export function getAllSlugs(): string[] {
  return campgrounds.map((c) => c.slug);
}

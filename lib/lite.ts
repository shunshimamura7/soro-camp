import type { Campground } from "./types";
import { hasEvidence, isToleratedWildSite, hasUsableCoord } from "./camp-core";
import { cardComment } from "./card-comment";

/**
 * トップ（一覧・地図）に渡す軽い版のレコード（2026-11-05）。
 *
 * 以前はトップの画面コードが data/campgrounds.json（1.17MB）をまるごと読んでいて、
 * 同じデータが HTML と JS の両方に入っていた（審査員9：スマホ回線で表示まで6秒、
 * JS gzip 約385KB）。一覧のカードに要らない長文（設備の根拠文・注意事項・出典）を落とす。
 *
 * **判定が変わらないことをビルド時に確かめる。** 根拠あり／公認なし／地図に出せるかの
 * 3つを、元のレコードと軽い版の両方で計算し、1件でも食い違えばビルドを止める。
 */
const cut = (s: string | undefined | null, n: number) =>
  !s ? s ?? undefined : s.length > n ? s.slice(0, n) + "…" : s;

export function toLite(c: Campground): Campground {
  const hasDirectUrl = Boolean(c.officialUrl || c.reservationUrl);
  const urlSource = hasDirectUrl ? [] : (c.source ?? []).filter((s) => /https?:\/\//.test(s)).slice(0, 1);
  const evidenceCautions =
    c.type === "wild"
      ? c.cautions
      : hasDirectUrl || urlSource.length > 0
        ? undefined
        : (c.cautions ?? []).filter((s) => /https?:\/\//.test(s)).slice(0, 1);
  // 休業の告知が注意書きにしか無い施設（川井など）も、一覧の札と並びで休業と分かるように渡す（2026-12-25）
  const closureCautions = (c.cautions ?? []).filter((s) => /休業|閉鎖|営業は/.test(s) && !evidenceCautions?.includes(s));
  const cautions = closureCautions.length > 0 ? [...(evidenceCautions ?? []), ...closureCautions] : evidenceCautions;
  // 根拠（…Note）のない false は未確認として渡す（一覧・比較で「なし」と出さない）
  const fr = c.features as unknown as Record<string, unknown>;
  const ev = (k: string) => (fr[k] === false && !fr[`${k}Note`] ? undefined : (fr[k] as boolean | undefined));
  const f = { ...c.features, bath: ev("bath"), shower: ev("shower"), carIn: ev("carIn"), wifi: ev("wifi"), bonfire: ev("bonfire"),
    firewood: ev("firewood"), fishing: ev("fishing"), shop: ev("shop"), pet: ev("pet") } as Campground["features"];
  const lite = {
    id: c.id,
    slug: c.slug,
    name: c.name,
    prefecture: c.prefecture,
    area: c.area,
    status: c.status,
    type: c.type,
    wildStatus: c.wildStatus,
    address: c.address,
    lat: c.lat,
    lng: c.lng,
    needsCoord: c.needsCoord,
    priceMin: c.priceMin,
    priceMax: c.priceMax,
    priceVerified: c.priceVerified,
    needsPrice: c.needsPrice,
    priceNote: cut(c.priceNote, 64),
    features: {
      bath: f.bath, shower: f.shower, carIn: f.carIn, wifi: f.wifi, bonfire: f.bonfire,
      bonfireNote: f.bonfire === false ? cut(f.bonfireNote, 40) : undefined,
      firewood: f.firewood, fishing: f.fishing, shop: f.shop, pet: f.pet,
      toilet: f.toilet, reservation: f.reservation,
      nearbyOnsen: cut(f.nearbyOnsen, 30),
      nearbyOnsenMinutes: f.nearbyOnsenMinutes,
    },
    season: c.season,
    scores: c.scores,
    scoresVerified: c.scoresVerified,
    // カードに出す1〜2文だけ（選び方は lib/card-comment.ts。90字で切ると、出したい文が切れて届かなかった。2026-12-25）
    soloComment: cardComment(c.soloComment),
    restrictions: c.restrictions,
    eligibility: c.eligibility,
    needsVerify: c.needsVerify,
    lastVerified: c.lastVerified,
    priceWatch: c.priceWatch?.s === "changed" ? c.priceWatch : undefined,
    officialUrl: c.officialUrl,
    reservationUrl: c.reservationUrl,
    source: urlSource,
    cautions,
    // 一覧の絞り込みとカードに使う分だけ（原文の引用は詳細ページで出す）
    officialFacts: c.officialFacts
      ? Object.fromEntries(
          Object.entries(c.officialFacts)
            .filter(([k]) => k !== "fetchedAt")
            .map(([k, v]) => {
              const f = v as { status: string; in?: string; out?: string; price?: string; kind?: string; surface?: string };
              return [k, { status: f.status, in: f.in, out: f.out, price: f.price, kind: f.kind, surface: f.surface }];
            })
        )
      : undefined,
  } as unknown as Campground;

  if (
    hasEvidence(lite) !== hasEvidence(c) ||
    isToleratedWildSite(lite) !== isToleratedWildSite(c) ||
    hasUsableCoord(lite) !== hasUsableCoord(c)
  ) {
    throw new Error(`toLite で判定が変わった: ${c.slug}`);
  }
  return lite;
}

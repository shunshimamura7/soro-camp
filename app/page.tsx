import { evidenceBackedCampgrounds, evidencePendingCampgrounds, filterByType, hasComparablePrice, latestVerifiedDate } from "@/lib/camp";
import { PREF_SLUG } from "@/lib/prefs";
import { toLite } from "@/lib/lite";
import { SITE_URL } from "@/lib/site";
import HomeClient, { type TopStats } from "@/components/HomeClient";
import type { Metadata } from "next";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/**
 * トップ（2026-11-05 にサーバー側とクライアント側を分けた）。
 *
 * データ（data/campgrounds.json）はここ（ビルド時）でだけ読み、一覧に要る項目だけの軽い版を
 * 画面側に渡す。以前は画面側がデータ全体を import していて、ブラウザ向け JS に丸ごと入っていた。
 */
export default function HomePage() {
  const backed = evidenceBackedCampgrounds.map(toLite);
  const pending = evidencePendingCampgrounds.map(toLite);
  /*
    トップの数字（2026-12-24 審査1）。すべてビルド時にデータから数える（手で書くと更新し忘れる）。
    掲載＝情報源を確認できたキャンプ場（野営地は別。ヒーローの「キャンプ場 ◯件」と同じ数）。
    料金を公式で確認＝そのうち金額がある、または無料と確かめたもの（「要問合せ」は入れない）。
    県の件数は県別ページ（/pref/…）の見出しと同じ数え方。0件の県はタイルを出さない
  */
  const camps = filterByType(evidenceBackedCampgrounds, "campground");
  const stats: TopStats = {
    listed: camps.length,
    priceChecked: camps.filter(hasComparablePrice).length,
    updated: latestVerifiedDate(),
    prefs: Object.entries(PREF_SLUG)
      .map(([name, slug]) => ({ slug, name, count: camps.filter((c) => c.prefecture === name).length }))
      .filter((p) => p.count > 0)
      .sort((a, b) => b.count - a.count),
  };
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "ソロキャン羅針盤",
    url: SITE_URL,
    description: "神奈川・静岡・山梨・千葉・東京のソロキャンプ場ガイド。料金と設備は公式サイトで裏取りしたものだけを掲載。",
    inLanguage: "ja",
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      {/*
        ヒーロー写真の <link rel="preload"> は置かない（2026-12-24）。置くと、ヘッダーの「/」へのリンクが先読みされたときに
        ほかのページでもヒーロー写真（約105KB）を取りに行っていた。写真は HTML の <picture>（fetchPriority="high"）で十分早く見つかる
      */}
      <HomeClient backed={backed} pending={pending} stats={stats} />
    </>
  );
}

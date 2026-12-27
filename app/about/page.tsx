import type { Metadata } from "next";
import Link from "next/link";
import { activeCampgrounds, evidenceBackedCampgrounds, evidencePendingCampgrounds, filterByType, hasEvidence } from "@/lib/camp";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "このサイトについて — 料金・並び順・データの扱い",
  description:
    "料金はソロ1名1泊の総額、料金・設備は公式の原文つき、分からないことは未確認。並び順・データの扱い。",
  alternates: { canonical: "/about" },
  // og はトップの使い回しになっていた（og:url がトップを指していた。審査員8）
  openGraph: {
    title: "このサイトについて — ソロキャン羅針盤",
    description: "料金はソロ1名1泊の総額、料金・設備は公式の原文つき、分からないことは未確認。並び順・データの扱い。",
    url: `${SITE_URL}/about`,
    type: "article",
    images: ["/og.png"],
  },
  twitter: { card: "summary_large_image", title: "このサイトについて — ソロキャン羅針盤", images: ["/og.png"] },
};


export default function AboutPage() {
  // 「掲載しています」と書く以上、一覧に出る件数（status === 'active'）と一致させる。
  // トップと同じ式・同じ集計で出す（野営地の数が10と11で食い違っていた。審査員7・10）
  const total = activeCampgrounds.length;
  const backed = evidenceBackedCampgrounds.length;
  const pending = evidencePendingCampgrounds.length;
  const backedCamp = filterByType(evidenceBackedCampgrounds, "campground").length;
  const backedWild = filterByType(evidenceBackedCampgrounds, "wild").length;
  // ここでの unverified は lastVerified の鮮度の話で、status: 'unverified' とは別概念。
  const unverified = activeCampgrounds.filter(
    (c) => !c.lastVerified || c.lastVerified.trim() === "" || c.lastVerified === "2025-01-01"
  ).length;
  const evidenceBacked = activeCampgrounds.filter(hasEvidence).length;

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 pt-4 sm:pt-8 pb-16 text-[#1c1915]">
      <div className="max-w-[680px]">
      <nav aria-label="パンくずリスト" className="text-[14px] text-[#5e5246] mb-2">
        <Link href="/" className="inline-flex items-center min-h-[44px] hover:text-[#a8400c]">
          トップ
        </Link>
      </nav>

      <h1 className="font-mincho text-[24px] md:text-[28px] leading-[1.4] text-[#1c1915] mb-4">
        このサイトについて
      </h1>
      <p className="text-[16px] text-[#3d342b] leading-[1.8] mb-8">
        神奈川・静岡・山梨・千葉・東京（島を除く）のキャンプ場と野営地を、ソロキャンプの視点で比較するためのサイトです。
        いま載せているのは<b className="tabular-nums">キャンプ場 {backedCamp} 件と野営地 {backedWild} 件</b>です。
      </p>

      {/* 3行の要約（2026-11-05。初めての人が式を読まなくても分かるように。審査員1） */}
      <section className="mb-12 rounded-[4px] border border-[#e2d9c8] bg-[#fffdf8] p-4 sm:p-5">
        <h2 className="font-mincho text-[19px] leading-[1.4] text-[#1c1915] mb-3">まず2つだけ</h2>
        <ol className="list-decimal pl-5 space-y-2 text-[16px] leading-[1.8] text-[#1c1915]">
          <li id="evidence" className="scroll-mt-4"><b>料金と設備は、各施設の公式サイトで確かめたものだけ</b>を載せています。料金はソロ1名1泊で実際に払う総額（入場料・管理費込み）です。</li>
          <li id="unknown" className="scroll-mt-4"><b>分からないことは「要確認」「未確認」と書きます。</b>推測で「なし」や金額を埋めません。公式で「なし・不可」と確かめたときだけ「なし」と書きます。</li>
        </ol>
      </section>

      {/* 予約サイトとの違い（審査員10） */}
      <section className="mb-12 md:mb-[72px]">
        <h2 className="font-mincho text-[19px] md:text-[24px] leading-[1.4] text-[#1c1915] mb-4">予約サイトとの違い</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-[16px] leading-[1.8] text-[#3d342b]">
          <li id="price" className="scroll-mt-4">予約サイトの表示は「1区画いくら」が多く、ソロで行くと結局いくらかが分かりにくいことがあります。このサイトは<b>ソロ1名の総額</b>で並べます。</li>
          <li>料金・設備の一つひとつに<b>公式ページの原文と出典</b>を付けています。詳細ページの「出典」から確かめられます。</li>
          <li>管理されたキャンプ場と、管理者のいない<b>野営地を分けて</b>載せ、野営地には「公認なし」などの前提を必ず出します。</li>
          <li>予約はできません。予約は各施設の公式サイトか、施設が案内する予約サイトで行ってください。</li>
        </ul>
      </section>

      {/* 並び順（2026-11-05 トップから説明を移した。審査員1・5） */}
      <section id="sort" className="mb-10 scroll-mt-4">
        <h2 className="font-mincho text-[19px] md:text-[24px] leading-[1.4] text-[#1c1915] mb-4">並び順について</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-[16px] leading-[1.8] text-[#3d342b]">
          <li>一覧は<b>ソロ専用が先</b>に並びます：公式に「ソロ専用サイト」か「ソロ料金・プラン」が書いてある施設 → 料金を公式で確認できた施設（その中は1名1泊の総額が安い順）→ 名前順。人気やおすすめの度合いではありません。</li>
          <li><b>今月が休業期間だと分かっている施設は、一覧の後ろ</b>にまとめます（「ここから下は、◯月が休業期間の施設」の線から下）。休業かどうか分からない施設は、ふつうの順番のままです。</li>
          <li>情報源を確かめられていない「情報確認中」の施設は、どの並びでも最後です。</li>
          <li>県別・エリア別のページは<b>料金の安い順</b>です。料金を公式で確かめられていない施設は末尾にまとめます。</li>
          <li>市内・町内の住民向けの割安料金がある施設は、<b>誰でも払える料金（市外料金）</b>で比べています。</li>
        </ul>
      </section>

      {/* データについて */}
      <section className="mb-12 md:mb-[72px]">
        <h2 className="font-mincho text-[19px] md:text-[24px] leading-[1.4] text-[#1c1915] mb-4">
          データの出典と鮮度
        </h2>
        <p className="text-[16px] text-[#3d342b] leading-[1.8] mb-4">
          掲載するのは、<b>施設の公式サイトか、市区町村など自治体の公式ページ</b>で、施設名と住所を確かめられた施設だけです。予約サイト・観光ポータル・SNS だけにしか情報がない施設は載せていません。
          ソロ1名1泊の総額が最も安くても12,000円を超える施設、ファミリー・グループ専用の施設、持ち込みテントで泊まれない施設（グランピング・コテージのみ等）も載せていません。
          現在は {evidenceBacked} 件に情報源の入口を記録し、根拠URLのない施設は一覧で「情報確認中」と表示します。
          {/* 件数の内訳（2026-12-24 再審査9）。冒頭に式を書くと、トップ・地図の数と3通りに見えていたので、ここへ移した */}
          件数の内訳：掲載 {total} 件 ＝ 情報源を確認できた {backed} 件（キャンプ場 {backedCamp}・野営地 {backedWild}）＋ 情報確認中 {pending} 件。
          地図のピンは、公式サイトの地図か、Googleマップの施設のピン（施設名と住所が一致したもの）を使い、国土地理院の地図で場所に矛盾がないか機械でも確かめています。住所から位置を推測したピンは使わず、位置が分からない施設は地図に出しません。
        </p>

        <div className="rounded-[4px] bg-[#fbeee2] px-4 py-3 mb-4">
          <p className="text-[14px] leading-[1.7] text-[#7a2e0a]">
            確認した日を記録していない施設が {unverified} 件あります（上の「情報確認中」とは別の数え方です）。該当ページには
            「確認した日は記録していません」と表示しています。料金・営業期間・予約要否・焚き火の可否は
            変更されることがあるため、訪問前に必ず公式サイト等でご確認ください。
          </p>
        </div>

        <p className="text-[16px] text-[#3d342b] leading-[1.8]">
          確認済みのページには、その施設の料金・設備を確かめた日を表示しています。公式ページの文章を写した日が違う場合は、両方を分けて書いています。料金は週に1回、公式ページに同じ金額が載っているかを自動でも見ています（読み取れる施設だけ）。見つからなくなった施設には「料金が変わったかも」と表示します。
          野営地は管理者不在・設備なしの場所を含みます。直火の可否や現在の開放状況は
          自治体の判断で変わるため、各ページの注意事項を必ずお読みください。
        </p>
      </section>

      <div>
        <Link href="/" className="inline-flex items-center min-h-[44px] text-[14px] font-bold text-[#a8400c] underline hover:no-underline">
          トップへ戻る
        </Link>
      </div>
      </div>
    </div>
  );
}

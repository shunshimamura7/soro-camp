import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { evidenceBackedCampgrounds, filterByType } from "@/lib/camp";
import { PREF_BY_SLUG, PREF_SLUG, prefFull } from "@/lib/prefs";
import { SITE_URL } from "@/lib/site";
import CampCard from "@/components/CampCard";
import { AREAS, areaKey } from "@/lib/areas";
import type { Campground } from "@/lib/types";

/**
 * 県別の着地ページ（2026-11-05 新設）。
 *
 * トップはクライアント側の絞り込み1枚だけで、「静岡 ソロキャンプ 安い」のような検索で
 * 着地できるページが無かった（審査員8）。県ごとに、**料金を公式で確認できた施設を安い順**に並べ、
 * 料金が未確認の施設はその後ろに出す（未確認の金額で順位を付けない）。件数・最安値は実データから作る。
 */
export function generateStaticParams() {
  return Object.values(PREF_SLUG).map((pref) => ({ pref }));
}

function campsOf(name: string): { camps: Campground[]; wild: Campground[] } {
  const inPref = evidenceBackedCampgrounds.filter((c) => c.prefecture === name);
  const camps = filterByType(inPref, "campground").sort((a, b) => {
    const pa = a.priceVerified === true && a.priceMin > 0 ? a.priceMin : Infinity;
    const pb = b.priceVerified === true && b.priceMin > 0 ? b.priceMin : Infinity;
    return pa - pb || a.name.localeCompare(b.name, "ja");
  });
  return { camps, wild: filterByType(inPref, "wild") };
}

export async function generateMetadata({ params }: { params: Promise<{ pref: string }> }): Promise<Metadata> {
  const { pref } = await params;
  const name = PREF_BY_SLUG[pref];
  if (!name) return {};
  const { camps } = campsOf(name);
  const priced = camps.filter((c) => c.priceVerified === true && c.priceMin > 0);
  const min = priced.length ? Math.min(...priced.map((c) => c.priceMin)) : null;
  const title = `${prefFull(name)}のソロキャンプ場${camps.length}件【料金の安い順】`;
  const description = `${prefFull(name)}のソロキャンプ場${camps.length}件を、公式サイトで確認したソロ1名1泊の料金が安い順に掲載。${
    min !== null ? `最安は${min.toLocaleString()}円〜。` : ""
  }料金を公式で確認できたのは${priced.length}件。風呂・シャワー・ペット可などの設備も公式で確認したものだけを載せています。`;
  return {
    title,
    description,
    alternates: { canonical: `/pref/${pref}` },
    openGraph: { title, description, url: `${SITE_URL}/pref/${pref}`, images: ["/og.png"] },
    twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
  };
}

export default async function PrefPage({ params }: { params: Promise<{ pref: string }> }) {
  const { pref } = await params;
  const name = PREF_BY_SLUG[pref];
  if (!name) notFound();
  const { camps, wild } = campsOf(name);
  const priced = camps.filter((c) => c.priceVerified === true && c.priceMin > 0);
  const min = priced.length ? Math.min(...priced.map((c) => c.priceMin)) : null;
  const under3000 = priced.filter((c) => c.priceMin <= 3000).length;
  const bath = camps.filter((c) => c.features.bath === true).length;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "トップ", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: `${prefFull(name)}のソロキャンプ場`, item: `${SITE_URL}/pref/${pref}` },
      ],
    },
    // 一覧の並び（料金の安い順）をそのまま ItemList で出す（審査員8）
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: `${prefFull(name)}のソロキャンプ場（料金の安い順）`,
      numberOfItems: camps.length,
      itemListElement: camps.map((c, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE_URL}/camp/${c.slug}`, name: c.name })),
    },
  ];

  return (
    <div className="max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-8 pt-4 sm:pt-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <nav aria-label="パンくずリスト" className="text-[14px] text-[#5e5246] mb-2 flex gap-1 items-center">
        <Link href="/" className="inline-flex items-center min-h-[44px] pr-1 hover:text-[#a8400c]">トップ</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">{prefFull(name)}</span>
      </nav>
      <h1 className="font-mincho text-[24px] md:text-[28px] leading-[1.4] text-[#1c1915]">
        {prefFull(name)}のソロキャンプ場 {camps.length}件<span className="block sm:inline font-sans font-bold text-[16px] text-[#5e5246] sm:ml-2">料金の安い順</span>
      </h1>
      <p className="mt-3 max-w-[680px] text-[16px] leading-[1.8] text-[#3d342b]">
        料金を各施設の公式サイトで確認できたのは{priced.length}件
        {min !== null && <>（ソロ1名1泊の最安 <b className="text-[#1c1915] tabular-nums">{min.toLocaleString()}円〜</b>、3,000円以下は{under3000}件）</>}。
        場内に風呂があるのは{bath}件。料金が公式に載っていない施設は、安い順の後ろに「料金 要確認」として並べています。
      </p>
      <p className="mt-2 text-[14px]">
        {/* 絞り込みは一覧ページ /search（2026-12-17 からトップには一覧が無い）。この県を選んだ状態で開く */}
        <Link href={`/search?pref=${pref}`} className="inline-flex items-center min-h-[44px] font-bold text-[#a8400c] underline hover:no-underline">
          風呂・ペット可・予算などで絞り込む
        </Link>
      </p>
      {/* エリア別ページへ（5件以上のエリアだけ） */}
      <nav aria-label={`${prefFull(name)}のエリア`} className="mt-1 flex flex-wrap gap-2">
        {AREAS.filter((a) => a.pref === name && camps.filter((c) => areaKey(c.area) === a.name).length >= 5).map((a) => (
          <Link key={a.slug} href={`/area/${a.slug}`} className="inline-flex items-center min-h-[44px] px-4 rounded-[8px] border border-[#1c1915] bg-transparent text-[14px] font-bold text-[#1c1915] hover:bg-[#efe7d9]">
            {a.name}（{camps.filter((c) => areaKey(c.area) === a.name).length}）
          </Link>
        ))}
      </nav>
      <nav aria-label="ほかの県" className="mt-2 mb-5 flex flex-wrap gap-2">
        {Object.entries(PREF_SLUG)
          .filter(([n]) => n !== name)
          .map(([n, s]) => (
            <Link key={s} href={`/pref/${s}`} className="inline-flex items-center min-h-[44px] px-4 rounded-[8px] border border-[#e2d9c8] bg-[#fffdf8] text-[14px] font-bold text-[#3d342b] hover:border-[#1c1915]">
              {prefFull(n)}
            </Link>
          ))}
      </nav>

      <section aria-labelledby="pref-list">
        <h2 id="pref-list" className="font-mincho text-[19px] md:text-[24px] leading-[1.4] text-[#1c1915] mb-1">キャンプ場 {camps.length}件（料金の安い順）</h2>
        <p className="m-0 mb-3 text-[12px] text-[#5e5246]">料金はすべて、公式で確かめたひとり1泊の総額</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
          {camps.map((c) => (
            <CampCard key={c.id} camp={c} headingLevel={3} />
          ))}
        </div>
      </section>

      {wild.length > 0 && (
        <section id="wild" className="mt-12 md:mt-[72px] scroll-mt-4">
          <h2 className="font-mincho text-[19px] md:text-[24px] leading-[1.4] text-[#1c1915] mb-2">{prefFull(name)}の野営地 {wild.length}件</h2>
          <p className="text-[14px] text-[#3d342b] mb-3">管理者のいない場所です。注意事項を読んでから使ってください。初めての一人キャンプならキャンプ場をおすすめします。</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
            {wild.map((c) => (
              <CampCard key={c.id} camp={c} headingLevel={3} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

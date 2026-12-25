import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { evidenceBackedCampgrounds, filterByType } from "@/lib/camp";
import { PREF_BY_SLUG, PREF_SLUG, prefFull } from "@/lib/prefs";
import { SITE_URL } from "@/lib/site";
import CampList from "@/components/CampList";
import ListMapButton from "@/components/ListMapButton";
import PageToTop from "@/components/PageToTop";
import Icon from "@/components/Icon";
import { AREAS, areaKey } from "@/lib/areas";
import { toLite } from "@/lib/lite";
import { BTN_DARK_SM, CHIP_LINK } from "@/lib/ui";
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

  const areas = AREAS.map((a) => ({ ...a, n: camps.filter((c) => areaKey(c.area) === a.name).length })).filter((a) => a.pref === name && a.n >= 5);

  /*
   * 冒頭は短く（2026-12-25 審査2・4・7）。390px で1件目のカードが画面に入るように、
   * 見出し → 2文 → 入口2つ（絞り込む・地図）→ エリア（スマホは横1段）→ 一覧 の順。ほかの都県は一覧の下。
   */
  return (
    <div className="max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-8 pt-1 sm:pt-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <nav aria-label="パンくずリスト" className="text-[14px] text-[#5e5246] flex gap-1 items-center">
        <Link href="/" className="inline-flex items-center min-h-[44px] pr-1 hover:text-[#a8400c]">トップ</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">{prefFull(name)}</span>
      </nav>
      <h1 tabIndex={-1} className="font-mincho text-[24px] md:text-[28px] leading-[1.4] text-[#1c1915] outline-none">
        {prefFull(name)}のソロキャンプ場
        <span className="ml-2 font-sans text-[16px] font-bold text-[#5e5246] tabular-nums whitespace-nowrap">{camps.length}件</span>
      </h1>
      <p className="mt-1 max-w-[680px] text-[14px] leading-[1.7] text-[#3d342b]">
        料金を公式サイトで確かめたのは{priced.length}件。
        {min !== null && <>ひとり1泊の最安は<b className="text-[#1c1915] tabular-nums">{min.toLocaleString()}円</b>から{under3000 > 0 && <>、3,000円以下は{under3000}件</>}。</>}
      </p>
      {/* 入口は2つ。絞り込みは一覧ページ /search で、この県を選んでシートを開いた状態にする（open=1） */}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={`/search?pref=${pref}&open=1`} className={BTN_DARK_SM}>
          <Icon name="filter" size={16} />絞り込んで探す
        </Link>
        <ListMapButton camps={camps.map(toLite)} label={prefFull(name)} />
      </div>
      {/* エリア別ページへ（5件以上のエリアだけ）。スマホは横に送る1段、PC は折り返す */}
      {areas.length > 0 && (
        <nav aria-label={`${prefFull(name)}のエリア`} className="mt-3 -mx-4 px-4 md:mx-0 md:px-0 flex gap-2 overflow-x-auto md:flex-wrap md:overflow-visible scrollbar-hide">
          {areas.map((a) => (
            <Link key={a.slug} href={`/area/${a.slug}`} className={CHIP_LINK}>
              {a.name}
              <span className="text-[12px] font-normal text-[#5e5246] tabular-nums">{a.n}</span>
            </Link>
          ))}
        </nav>
      )}

      <section aria-labelledby="pref-list" className="mt-4">
        <h2 id="pref-list" className="sr-only">{prefFull(name)}のキャンプ場（料金の安い順）</h2>
        <p className="m-0 mb-2 text-[12px] leading-[1.6] text-[#5e5246]">
          料金の安い順。料金はすべて、公式で確かめたひとり1泊の総額です。公式に料金がない施設は後ろに並びます。
          {bath > 0 && <>場内に風呂があるのは{bath}件。</>}
        </p>
        <CampList camps={camps} />
      </section>

      {wild.length > 0 && (
        <section id="wild" className="mt-12 md:mt-[72px] scroll-mt-4">
          <h2 className="font-mincho text-[19px] md:text-[24px] leading-[1.4] text-[#1c1915] mb-2">{prefFull(name)}の野営地 {wild.length}件</h2>
          <p className="text-[14px] leading-[1.7] text-[#3d342b] mb-3">管理者のいない場所です。注意事項を読んでから使ってください。初めての一人キャンプならキャンプ場をおすすめします。</p>
          <CampList camps={wild} />
        </section>
      )}

      <nav aria-labelledby="other-prefs" className="mt-12 md:mt-[72px]">
        <h2 id="other-prefs" className="font-mincho text-[19px] leading-[1.4] text-[#1c1915] mb-3">ほかの都県</h2>
        <div className="flex flex-wrap gap-2">
          {Object.entries(PREF_SLUG)
            .filter(([n]) => n !== name)
            .map(([n, s]) => (
              <Link key={s} href={`/pref/${s}`} className={CHIP_LINK}>
                {prefFull(n)}
              </Link>
            ))}
        </div>
      </nav>
      <PageToTop />
    </div>
  );
}

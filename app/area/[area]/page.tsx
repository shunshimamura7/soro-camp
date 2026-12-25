import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { evidenceBackedCampgrounds, filterByType } from "@/lib/camp";
import { PREF_SLUG, prefFull } from "@/lib/prefs";
import { AREAS, areaKey } from "@/lib/areas";
import { SITE_URL } from "@/lib/site";
import CampList from "@/components/CampList";
import ListMapButton from "@/components/ListMapButton";
import PageToTop from "@/components/PageToTop";
import Icon from "@/components/Icon";
import { toLite } from "@/lib/lite";
import { BTN_DARK_SM, CHIP_LINK } from "@/lib/ui";
import type { Campground } from "@/lib/types";

/**
 * エリア別の着地ページ（2026-11-05 新設。審査員8：「朝霧高原 ソロキャンプ」「道志 ソロキャンプ」を受けるページがなかった）。
 * 県別と同じく、料金を公式で確認できた施設を安い順、未確認は後ろ。5件未満のエリアは作らない。
 */
function campsOf(pref: string, name: string): Campground[] {
  return filterByType(
    evidenceBackedCampgrounds.filter((c) => c.prefecture === pref && areaKey(c.area) === name),
    "campground"
  ).sort((a, b) => {
    const pa = a.priceVerified === true && a.priceMin > 0 ? a.priceMin : Infinity;
    const pb = b.priceVerified === true && b.priceMin > 0 ? b.priceMin : Infinity;
    return pa - pb || a.name.localeCompare(b.name, "ja");
  });
}

export function generateStaticParams() {
  return AREAS.filter((a) => campsOf(a.pref, a.name).length >= 5).map((a) => ({ area: a.slug }));
}

function find(slug: string) {
  const a = AREAS.find((x) => x.slug === slug);
  if (!a) return null;
  const camps = campsOf(a.pref, a.name);
  return camps.length >= 5 ? { ...a, camps } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ area: string }> }): Promise<Metadata> {
  const { area } = await params;
  const a = find(area);
  if (!a) return {};
  const priced = a.camps.filter((c) => c.priceVerified === true && c.priceMin > 0);
  const min = priced.length ? Math.min(...priced.map((c) => c.priceMin)) : null;
  const title = `${a.name}（${a.pref}）のソロキャンプ場${a.camps.length}件【料金の安い順】`;
  const description = `${a.pref}・${a.name}のソロキャンプ場${a.camps.length}件。公式で確認したソロ1名1泊の料金が安い順${min !== null ? `（最安${min.toLocaleString()}円〜）` : ""}。チェックイン時刻・直火・バイクの可否も公式の原文つき。`;
  return {
    title,
    description,
    alternates: { canonical: `/area/${area}` },
    openGraph: { title, description, url: `${SITE_URL}/area/${area}`, images: ["/og.png"] },
    twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
  };
}

export default async function AreaPage({ params }: { params: Promise<{ area: string }> }) {
  const { area } = await params;
  const a = find(area);
  if (!a) notFound();
  const prefSlug = PREF_SLUG[a.pref];
  const priced = a.camps.filter((c) => c.priceVerified === true && c.priceMin > 0);
  const min = priced.length ? Math.min(...priced.map((c) => c.priceMin)) : null;
  const n = (fn: (c: Campground) => boolean) => a.camps.filter(fn).length;
  const others = AREAS.filter((x) => x.pref === a.pref && x.slug !== a.slug && find(x.slug));

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "トップ", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: `${prefFull(a.pref)}のソロキャンプ場`, item: `${SITE_URL}/pref/${prefSlug}` },
        { "@type": "ListItem", position: 3, name: `${a.name}のソロキャンプ場`, item: `${SITE_URL}/area/${a.slug}` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: `${a.name}のソロキャンプ場（料金の安い順）`,
      numberOfItems: a.camps.length,
      itemListElement: a.camps.map((c, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE_URL}/camp/${c.slug}`, name: c.name })),
    },
  ];

  // 冒頭の数字は、1件以上あるものだけ（2026-12-25 審査4・8：「直火OK 0件・バイク0件」は、未確認が多いだけなのに「できない地域」に読めた）
  const facts = (
    [
      ["場内に風呂", n((c) => c.features.bath === true)],
      ["直火OK（一部を含む）", n((c) => ["可", "一部可"].includes(c.officialFacts?.jikabi?.status ?? ""))],
      ["バイクで入れる", n((c) => c.officialFacts?.bike?.status === "可")],
    ] as [string, number][]
  ).filter(([, v]) => v > 0);

  return (
    <div className="max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-8 pt-1 sm:pt-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <nav aria-label="パンくずリスト" className="text-[14px] text-[#5e5246] flex gap-1 items-center">
        <Link href="/" className="inline-flex items-center min-h-[44px] pr-1 hover:text-[#a8400c]">トップ</Link>
        <span aria-hidden="true">›</span>
        <Link href={`/pref/${prefSlug}`} className="inline-flex items-center min-h-[44px] px-1 hover:text-[#a8400c]">{prefFull(a.pref)}</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">{a.name}</span>
      </nav>
      <h1 tabIndex={-1} className="font-mincho text-[24px] md:text-[28px] leading-[1.4] text-[#1c1915] outline-none">
        {a.name}のソロキャンプ場
        <span className="ml-2 font-sans text-[16px] font-bold text-[#5e5246] tabular-nums whitespace-nowrap">{a.camps.length}件</span>
      </h1>
      <p className="mt-1 max-w-[680px] text-[14px] leading-[1.7] text-[#3d342b]">
        料金を公式サイトで確かめたのは{priced.length}件。
        {min !== null && <>ひとり1泊の最安は<b className="text-[#1c1915] tabular-nums">{min.toLocaleString()}円</b>から。</>}
        {facts.length > 0 && <>{facts.map(([label, v]) => `${label} ${v}件`).join("、")}。</>}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={`/search?pref=${prefSlug}&open=1`} className={BTN_DARK_SM}>
          <Icon name="filter" size={16} />{prefFull(a.pref)}を絞り込んで探す
        </Link>
        <ListMapButton camps={a.camps.map(toLite)} label={a.name} />
      </div>

      <section aria-labelledby="area-list" className="mt-4">
        <h2 id="area-list" className="sr-only">{a.name}のキャンプ場（料金の安い順）</h2>
        <p className="m-0 mb-2 text-[12px] leading-[1.6] text-[#5e5246]">
          料金の安い順。料金はすべて、公式で確かめたひとり1泊の総額です。公式に料金がない施設は後ろに並びます。
        </p>
        <CampList camps={a.camps} />
      </section>

      <nav aria-labelledby="near-areas" className="mt-12 md:mt-[72px]">
        <h2 id="near-areas" className="font-mincho text-[19px] leading-[1.4] text-[#1c1915] mb-3">{prefFull(a.pref)}のほかのエリア</h2>
        <div className="flex flex-wrap gap-2">
          {others.map((x) => (
            <Link key={x.slug} href={`/area/${x.slug}`} className={CHIP_LINK}>
              {x.name}
            </Link>
          ))}
          <Link href={`/pref/${prefSlug}`} className={CHIP_LINK}>
            {prefFull(a.pref)}のすべて
          </Link>
        </div>
      </nav>
      <PageToTop />
    </div>
  );
}

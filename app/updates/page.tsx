import type { Metadata } from "next";
import Link from "next/link";
import { evidenceBackedCampgrounds } from "@/lib/camp";
import type { Campground, OfficialFactKey } from "@/lib/types";
import { SITE_URL } from "@/lib/site";
import { isConfirmedFree, isPriceInquiry } from "@/lib/camp-core";
import PageToTop from "@/components/PageToTop";
import { CHIP_LINK } from "@/lib/ui";

export const metadata: Metadata = {
  title: "最近確認した施設",
  description: "各施設の公式サイトで料金を確かめた日の新しい順に、キャンプ場を並べています。何を確かめたかも施設ごとに分かります。",
  alternates: { canonical: "/updates" },
  openGraph: { title: "最近確認した施設", url: `${SITE_URL}/updates`, type: "article", images: ["/og.png"] },
};

/**
 * 最近確認した施設（2026-11-05 新設。審査員10「戻ってくる理由」）。
 * lastVerified の新しい順に、確認日ごとにまとめて出す。作り話の「更新内容」は書かず、確認日と料金の結論だけを出す。
 */
/** 公式の原文を写した項目の呼び名（officialFacts のキー）。並びはこの順 */
const FACT_LABEL: [OfficialFactKey, string][] = [
  ["checkin", "チェックイン"], ["jikabi", "直火"], ["bike", "バイク"], ["solo", "ソロ向け"], ["manager", "管理人"],
  ["nightGate", "夜の門"], ["women", "女性向け"], ["toilet", "トイレ"], ["shower", "シャワー"], ["ground", "地面"],
  ["access", "行き方"], ["road", "道"],
];

/**
 * 公式で確かめた項目（2026-12-24 再審査9「料金だけで、何を確認したか分からない」）。
 * データにあるものだけを出す：料金（priceVerified）と、公式の原文を写した項目（officialFacts）。作り話の「更新内容」は書かない
 */
function checkedItems(c: Campground): string[] {
  const out: string[] = [];
  if (c.type !== "wild" && c.priceVerified === true) out.push("料金");
  for (const [k, label] of FACT_LABEL) if (c.officialFacts?.[k]) out.push(label);
  return out;
}

/** 2026-12-24 → 2026年12月24日 */
const jpDate = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${y}年${m}月${day}日`;
};
const shortDate = (d: string) => {
  const [, m, day] = d.split("-").map(Number);
  return `${m}月${day}日`;
};

/** 料金の欄。書き方は一覧のカードと同じ（下限だけ。新しい金額は作らない） */
function priceCell(c: Campground): { text: string; muted: boolean } {
  if (c.type === "wild") return { text: c.priceMin > 0 ? `協力金 ¥${c.priceMin.toLocaleString()}` : "無料", muted: false };
  if (c.priceVerified !== true) return { text: "料金 要確認", muted: true };
  if (isConfirmedFree(c)) return { text: "無料", muted: false };
  if (isPriceInquiry(c)) return { text: "要問合せ", muted: true };
  return { text: `¥${c.priceMin.toLocaleString()}${c.priceMax > c.priceMin ? "〜" : ""}`, muted: false };
}

/**
 * 見た目（2026-12-25 審査2・9）：120個の枠の箱をやめ、日付ごとの罫のリストに。
 * 施設名は2行まで折り返す（「Nature Factory 東京町田（旧 大…」と切れていた）。
 * 「確かめた項目：料金」は全行で同じだったので冒頭に1回だけ書き、料金のほかに原文を控えた項目がある行だけ項目を出す
 */
export default function UpdatesPage() {
  const rows = evidenceBackedCampgrounds
    .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.lastVerified ?? "") && c.lastVerified !== "2025-01-01")
    .sort((a, b) => b.lastVerified.localeCompare(a.lastVerified) || a.name.localeCompare(b.name, "ja"))
    .slice(0, 120);
  const factsDate = evidenceBackedCampgrounds.find((c) => c.officialFacts?.fetchedAt)?.officialFacts?.fetchedAt;
  const byDate = new Map<string, typeof rows>();
  for (const c of rows) byDate.set(c.lastVerified, [...(byDate.get(c.lastVerified) ?? []), c]);
  const dates = [...byDate.keys()];

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 pt-1 sm:pt-8">
      <nav aria-label="パンくずリスト" className="text-[14px] text-[#5e5246] flex gap-1 items-center">
        <Link href="/" className="inline-flex items-center min-h-[44px] pr-1 hover:text-[#a8400c]">トップ</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">最近確認した施設</span>
      </nav>
      <h1 tabIndex={-1} className="font-mincho text-[24px] md:text-[28px] leading-[1.4] text-[#1c1915] outline-none">最近確認した施設</h1>
      <p className="mt-2 max-w-[680px] text-[14px] leading-[1.7] text-[#3d342b]">
        {`各施設の公式サイトで料金を確かめた日の、新しい順です（新しい${rows.length}件）。金額は、その日に公式に載っていたひとり1泊の総額です。`}
        {`料金のほかに公式の文章を控えてある項目（チェックイン・直火など）は、施設名の下に書いています${factsDate ? `（文章を控えた日は${jpDate(factsDate)}）` : ""}。`}
      </p>
      {/* 日付へ飛ぶ（スマホは横に送る1段） */}
      {dates.length > 1 && (
        <nav aria-label="確認した日" className="mt-3 -mx-4 px-4 md:mx-0 md:px-0 flex gap-2 overflow-x-auto md:flex-wrap md:overflow-visible scrollbar-hide">
          {dates.map((d) => (
            <a key={d} href={`#d-${d}`} className={CHIP_LINK}>
              {shortDate(d)}
              <span className="text-[12px] font-normal text-[#5e5246] tabular-nums">{byDate.get(d)!.length}</span>
            </a>
          ))}
        </nav>
      )}
      {dates.map((date) => {
        const camps = byDate.get(date)!;
        return (
          <section key={date} id={`d-${date}`} aria-labelledby={`h-${date}`} className="mt-8 md:mt-12 scroll-mt-4">
            <h2 id={`h-${date}`} className="m-0 flex items-baseline gap-2 border-b border-[#1c1915] pb-2 font-mincho text-[19px] leading-[1.4] text-[#1c1915]">
              <time dateTime={date}>{jpDate(date)}</time>
              <span className="font-sans text-[14px] font-bold text-[#5e5246] tabular-nums">{camps.length}件</span>
            </h2>
            <ul className="m-0 grid list-none grid-cols-1 p-0 sm:grid-cols-2 sm:gap-x-8">
              {camps.map((r) => {
                const price = priceCell(r);
                const items = checkedItems(r).filter((x) => x !== "料金");
                const shown = items.slice(0, 5);
                return (
                  <li key={r.slug} className="border-b border-[#e2d9c8]">
                    <Link href={`/camp/${r.slug}`} className="group flex min-h-[64px] items-start justify-between gap-3 py-3">
                      <span className="min-w-0">
                        <span className="block text-[12px] leading-[1.5] text-[#5e5246]">{r.prefecture}・{r.area}</span>
                        <span className="block font-mincho text-[16px] leading-[1.5] text-[#1c1915] line-clamp-2 group-hover:text-[#a8400c]">{r.name}</span>
                        {shown.length > 0 && (
                          <span className="mt-0.5 block text-[12px] leading-[1.6] text-[#5e5246]">
                            料金のほか：{shown.join("・")}{items.length > shown.length ? ` ほか${items.length - shown.length}項目` : ""}
                          </span>
                        )}
                      </span>
                      <span className={`shrink-0 pt-[18px] text-[14px] font-bold tabular-nums whitespace-nowrap ${price.muted ? "text-[#7a4a10]" : "text-[#1c1915]"}`}>
                        {price.text}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="mt-8 text-[14px] leading-[1.7] text-[#3d342b]">
        ここに無い施設も、確かめた日は各施設のページに書いています。
        <Link href="/search" className="ml-1 font-bold text-[#a8400c] underline underline-offset-4 hover:no-underline">キャンプ場を探す</Link>
      </p>
      <PageToTop />
    </div>
  );
}

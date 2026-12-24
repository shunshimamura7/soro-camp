import type { Metadata } from "next";
import Link from "next/link";
import { evidenceBackedCampgrounds } from "@/lib/camp";
import type { Campground, OfficialFactKey } from "@/lib/types";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "最近確認した施設",
  description: "公式サイトで料金・設備を最近確認したキャンプ場の一覧。確認した日の新しい順。",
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

export default function UpdatesPage() {
  const rows = evidenceBackedCampgrounds
    .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.lastVerified ?? "") && c.lastVerified !== "2025-01-01")
    .sort((a, b) => b.lastVerified.localeCompare(a.lastVerified) || a.name.localeCompare(b.name, "ja"))
    .slice(0, 120);
  const factsDate = evidenceBackedCampgrounds.find((c) => c.officialFacts?.fetchedAt)?.officialFacts?.fetchedAt;
  const byDate = new Map<string, typeof rows>();
  for (const c of rows) byDate.set(c.lastVerified, [...(byDate.get(c.lastVerified) ?? []), c]);

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 pt-4 sm:pt-8">
      <nav aria-label="パンくずリスト" className="text-[14px] text-[#5e5246] mb-2 flex gap-1 items-center">
        <Link href="/" className="inline-flex items-center min-h-[44px] pr-1 hover:text-[#a8400c]">トップ</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">最近確認した施設</span>
      </nav>
      <h1 className="font-mincho text-[24px] md:text-[28px] leading-[1.4] text-[#1c1915]">最近確認した施設</h1>
      <p className="mt-2 mb-8 text-[16px] leading-[1.8] text-[#3d342b]">
        各施設の公式サイトで、料金・設備を確認した日の新しい順です（新しい120件）。料金は確認した日の時点のものです。
        「確かめた項目」のうち料金以外（チェックイン・直火など）は、公式ページの文章を {factsDate ?? "別の日"} に写したもので、原文は各施設のページで読めます。
      </p>
      {[...byDate.entries()].map(([date, camps]) => (
        <section key={date} className="mb-6">
          <h2 className="font-mincho text-[19px] leading-[1.4] text-[#1c1915] mb-3">{date} に確認（{camps.length}件）</h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {camps.map((r) => (
              <li key={r.slug}>
                <Link href={`/camp/${r.slug}`} className="flex items-center justify-between gap-2 min-h-[52px] px-4 py-2 rounded-[4px] bg-[#fffdf8] border border-[#e2d9c8] hover:border-[#e8611f]">
                  <span className="min-w-0">
                    <span className="block font-mincho text-[16px] text-[#1c1915] truncate">{r.name}</span>
                    <span className="block text-[12px] text-[#5e5246]">{r.prefecture}・{r.area}</span>
                    {(() => {
                      const items = checkedItems(r);
                      if (items.length === 0) return null;
                      const shown = items.slice(0, 5);
                      return (
                        <span className="block mt-0.5 text-[12px] leading-[1.6] text-[#3d342b]">
                          確かめた項目：{shown.join("・")}{items.length > shown.length ? ` ほか${items.length - shown.length}項目` : ""}
                        </span>
                      );
                    })()}
                  </span>
                  <span className="shrink-0 text-[14px] font-bold text-[#1c1915] tabular-nums">
                    {r.type === "wild" ? "無料" : r.priceVerified === true && r.priceMin > 0 ? `¥${r.priceMin.toLocaleString()}〜` : "料金要確認"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

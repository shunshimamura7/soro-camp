import type { Campground } from "@/lib/types";
import CampCard from "@/components/CampCard";
import MoreCards from "@/components/MoreCards";
import { CARD_GRID } from "@/lib/ui";

/** 県・エリアページで最初に出す件数。続きは同じ数ずつ「さらに表示」 */
export const LIST_FIRST = 30;

/**
 * 県・エリアページのカードの並び（2026-12-25）。最初の30件だけ開いて出し、続きは30件ずつ <details> の中へ。
 * 全件のカード（リンク）は HTML に入ったまま（components/MoreCards.tsx）
 */
export default function CampList({ camps, headingLevel = 3 }: { camps: Campground[]; headingLevel?: 2 | 3 }) {
  const groups: Campground[][] = [];
  for (let i = LIST_FIRST; i < camps.length; i += LIST_FIRST) groups.push(camps.slice(i, i + LIST_FIRST));
  // 端数が少ない最後の束（5件以下）は、前の束にまとめる（「さらに3件」のためにもう一度押させない）
  if (groups.length >= 2 && groups[groups.length - 1].length <= 5) groups[groups.length - 2].push(...groups.pop()!);
  const grid = (list: Campground[]) => (
    <div className={CARD_GRID}>
      {list.map((c) => (
        <CampCard key={c.id} camp={c} headingLevel={headingLevel} />
      ))}
    </div>
  );
  return (
    <>
      {grid(camps.slice(0, LIST_FIRST))}
      <MoreCards chunks={groups.map((g) => <div key={g[0].id} className="mt-4">{grid(g)}</div>)} counts={groups.map((g) => g.length)} />
    </>
  );
}

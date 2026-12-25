"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { closedOn, type SeasonSource } from "@/lib/season";
import Icon from "@/components/Icon";

/*
  「いま休業期間か」を閲覧時の日付で判定して出す部品（2026-12-25 審査1・4・9）。
  静的サイトなので、ビルド時に判定すると翌日には嘘になる。サーバー（静的書き出し）では何も出さず、
  画面が開いてから端末の日付で判定する。判定そのものは lib/season.ts の closedOn（一覧の並びと同じ）。
*/
const noop = () => () => {};
/** 閲覧時の日付（"2026-12-25"）。日付が変わらない限り同じ文字列を返す */
const getDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const getServerDay = () => "";

function useClosed(src: SeasonSource) {
  const day = useSyncExternalStore(noop, getDay, getServerDay);
  if (!day) return null;
  const [y, m, d] = day.split("-").map(Number);
  return closedOn(src, new Date(y, m - 1, d));
}

/** 帯の括弧の中。「3月12日まで」→「〜3月12日」。それ以外（営業は4月から・3月上旬に再開予定）はそのまま */
const bandNote = (until: string) => (until.endsWith("まで") ? `〜${until.slice(0, -2)}` : until);

/** 詳細ページの第一画面の帯。休業中と確実に分かる時だけ出る */
export function ClosedBand({ src }: { src: SeasonSource }) {
  const c = useClosed(src);
  if (!c) return null;
  return (
    <a
      href="#season"
      data-closed-band
      role="status"
      className="mt-2 flex items-center gap-2 min-h-[44px] rounded-[2px] bg-[#f6ead6] px-3 py-2 text-[14px] font-bold leading-[1.6] text-[#7a4a10] hover:bg-[#f1e0c4]"
    >
      <Icon name="warning" size={16} className="shrink-0" />
      <span className="min-w-0">いまは休業期間です{c.until && `（${bandNote(c.until)}）`}</span>
      <span className="sr-only">（営業期間の節へ）</span>
    </a>
  );
}

/**
 * 要点マスの「営業期間」。休業中なら「休業中（〜3/12）」、そうでなければ渡された中身（短い営業期間か、別の確認済み項目）。
 * 見た目は page.tsx の KeyCell と同じ。
 */
export function SeasonKeyCell({ src, label, unknown = false, children }: { src: SeasonSource; label: string; unknown?: boolean; children: ReactNode }) {
  const c = useClosed(src);
  return (
    <div className="bg-[#fffdf8] px-3.5 py-3 min-w-0">
      <div className="text-[12px] text-[#5e5246]">{c ? "営業期間" : label}</div>
      {c ? (
        <div data-closed-cell className="text-[16px] font-bold leading-[1.5] text-[#7a4a10]">
          休業中{c.short && <span className="tabular-nums">（{c.short}）</span>}
        </div>
      ) : (
        <div className={`text-[16px] font-bold leading-[1.5] ${unknown ? "text-[#5e5246]" : "text-[#1c1915]"}`}>{children}</div>
      )}
    </div>
  );
}

/**
 * 一覧カード用の札「休業中（〜3/12）」。日付で判定するので、月だけの OffSeasonChip では出ない
 * 冬期休業（3月中旬〜12月中旬の施設の12月21日以降など）にも出る。
 */
export function ClosedChip({ src }: { src: SeasonSource }) {
  const c = useClosed(src);
  if (!c) return null;
  return (
    <span data-closed-chip className="shrink-0 rounded-[2px] bg-[#f6ead6] px-2 py-0.5 text-[12px] font-bold text-[#7a4a10]">
      休業中{c.short && <span className="tabular-nums">（{c.short}）</span>}
    </span>
  );
}

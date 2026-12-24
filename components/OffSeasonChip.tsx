"use client";

import { useSyncExternalStore } from "react";
import { inSeason } from "@/lib/season";

const noop = () => () => {};
/** 閲覧時の月。サーバー（静的書き出し）では 0 にして何も出さない */
const getMonth = () => new Date().getMonth() + 1;
const getServerMonth = () => 0;

/**
 * 「12月は休業期間」の札（2026-12-24 審査4）。今月が営業期間の外だと確実に言えるときだけ出す。
 * 月は閲覧時の端末の日付で決める（ビルド時に決めると、翌月には嘘になる）。
 * 同じ行の中に出るので、出ても高さは変わらない。
 */
export default function OffSeasonChip({ from, to }: { from: number; to: number }) {
  const month = useSyncExternalStore(noop, getMonth, getServerMonth);
  if (!month || inSeason(from, to, month)) return null;
  return (
    <span className="shrink-0 rounded-[2px] bg-[#f6ead6] px-2 py-0.5 text-[12px] font-bold text-[#7a4a10]">{month}月は休業期間</span>
  );
}

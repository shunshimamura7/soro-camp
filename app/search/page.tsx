import { evidenceBackedCampgrounds, evidencePendingCampgrounds } from "@/lib/camp";
import { toLite } from "@/lib/lite";
import HomeClient from "@/components/HomeClient";
import type { Metadata } from "next";

/**
 * 一覧ページ（2026-12-17）。トップの絞り込みで「◯件を表示」を押すとここへ移る。
 * 条件は URL のクエリ（tab / pref / f / budget / sort）で受け取り、画面側で復元する。
 * 中身はトップと同じ HomeClient の mode="results"（バーと一覧だけ）
 */
export const metadata: Metadata = {
  title: "ソロキャンプ場を探す",
  alternates: { canonical: "/search" },
  robots: { index: false, follow: true },
};

export default function SearchPage() {
  const backed = evidenceBackedCampgrounds.map(toLite);
  const pending = evidencePendingCampgrounds.map(toLite);
  return <HomeClient backed={backed} pending={pending} mode="results" />;
}

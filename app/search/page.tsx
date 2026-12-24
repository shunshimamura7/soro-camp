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
  return (
    <>
      {/*
        条件つき（?pref=… など）で開いたら、一覧を描く前に <html data-restoring> を付ける（2026-12-24 審査10）。
        条件の復元が終わると HomeClient が外す。画面側の JS が動かなかったときのため、8秒で自動で外す
        （遅い回線で JS の読み込みが3秒を超えても全件が一瞬出ないよう、審査の「3秒」より長くした）
      */}
      <script
        dangerouslySetInnerHTML={{
          __html:
            "(function(){if(!location.search)return;var h=document.documentElement;h.setAttribute('data-restoring','1');setTimeout(function(){h.removeAttribute('data-restoring')},8000)})();",
        }}
      />
      <HomeClient backed={backed} pending={pending} mode="results" />
    </>
  );
}

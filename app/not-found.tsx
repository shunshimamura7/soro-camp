import Link from "next/link";
import type { Metadata } from "next";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/lib/ui";

export const metadata: Metadata = {
  title: "ページが見つかりません",
  robots: { index: false, follow: true },
};

/**
 * 404（2026-12-17 点検で追加）。それまでは Next 既定の英語「This page could not be found.」だけで、戻る道が無かった。
 * 掲載をやめた施設のページに古いリンクから来る人がいるので、探し直せる入口を置く
 */
export default function NotFound() {
  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 py-12 text-[#1c1915]">
      <p className="m-0 text-[12px] tracking-[0.2em] text-[#5e5246]">404</p>
      <h1 className="font-mincho mt-2 text-[24px] sm:text-[28px] leading-[1.4]">ページが見つかりません</h1>
      <p className="mt-3 text-[16px] leading-[1.8] text-[#3d342b]">
        アドレスが変わったか、掲載をやめた施設のページかもしれません。下から探し直せます。
      </p>
      {/* ボタンの決まり（2026-12-24 再審査2）：主＝ember 地＋炭文字、副＝透明地＋炭の枠。角丸8px。見た目は app/error.tsx と同じ */}
      <div className="mt-6 flex flex-col sm:flex-row gap-3">
        <Link href="/search" className={BTN_PRIMARY}>キャンプ場を探す</Link>
        <Link href="/" className={BTN_SECONDARY}>トップへ</Link>
      </div>
    </div>
  );
}

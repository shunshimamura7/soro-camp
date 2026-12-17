import Link from "next/link";
import type { Metadata } from "next";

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
    <div className="max-w-4xl mx-auto px-4 md:px-8 py-12 text-[#24201b]">
      <p className="m-0 text-[12px] tracking-[0.2em] text-[#6a6156]">404</p>
      <h1 className="font-mincho mt-2 text-[26px] sm:text-[34px] font-extrabold leading-[1.4]">ページが見つかりません</h1>
      <p className="mt-3 text-[14px] leading-relaxed text-[#4a3f35]">
        アドレスが変わったか、掲載をやめた施設のページかもしれません。下から探し直せます。
      </p>
      <div className="mt-6 flex flex-col gap-3">
        <Link href="/search" className="inline-flex items-center justify-center min-h-[52px] rounded-full bg-[#24201b] text-[#fffcf5] text-[15px] font-bold">
          キャンプ場を探す
        </Link>
        <Link href="/" className="inline-flex items-center justify-center min-h-[48px] rounded-full border border-[#e2d9c8] bg-[#fffcf5] text-[15px] font-bold text-[#24201b]">
          トップへ
        </Link>
      </div>
    </div>
  );
}

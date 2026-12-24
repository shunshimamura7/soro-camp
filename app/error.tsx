"use client";

import Link from "next/link";
import { useEffect } from "react";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/lib/ui";

/**
 * 予期しないエラーの画面（2026-12-24 再審査9）。それまでは Next 既定の英語の画面だった。
 * 404（app/not-found.tsx）と同じ見た目で、再読み込みとトップへの道を置く
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 py-12 text-[#1c1915]">
      <p className="m-0 text-[12px] tracking-[0.2em] text-[#5e5246]">エラー</p>
      <h1 className="font-mincho mt-2 text-[24px] sm:text-[28px] leading-[1.4]">ページを表示できませんでした</h1>
      <p className="mt-3 text-[16px] leading-[1.8] text-[#3d342b]">
        通信が不安定だったか、ページの読み込み中に問題が起きました。もう一度読み込むと表示できることがあります。
      </p>
      <div className="mt-6 flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={() => {
            // reset だけでは読み込みに失敗した JS が戻らないことがあるので、ページごと読み直す
            reset();
            window.location.reload();
          }}
          className={BTN_PRIMARY}
        >
          もう一度読み込む
        </button>
        <Link href="/" className={BTN_SECONDARY}>トップへ</Link>
      </div>
    </div>
  );
}

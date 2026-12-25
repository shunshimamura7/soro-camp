"use client";
/**
 * 長いページの「一番上へ」ボタン（2026-12-25 審査7）。
 * 一覧は 12,000px 超、県ページは 44,000px あり、Android には上端タップで戻る操作が無い。
 *
 * 使い方：長いページの中に <ToTop /> を1つ置くだけ（どこに置いても右下に固定で出る）。
 * - 画面2枚分より下へ進んだら出る（screens で変えられる）。押すと一瞬で先頭へ戻り、フォーカスは本文の頭（#main）へ移す
 * - 44px の丸。右 16px・下 16px＋端末の下の余白。下に固定のバーがあるページは bottom で持ち上げる（例：<ToTop bottom={88} />）
 * - 地図（MapModal）を開いている間は、呼ぶ側で出さないこと（地図の現在地ボタンと同じ右下になる）
 * - 絞り込みのシート（z-50）より下、貼りつくバー（z-30）より下の z-20
 */
import { useEffect, useState } from "react";
import Icon from "@/components/Icon";

type Props = {
  /** 画面何枚分より下で出すか（既定 2） */
  screens?: number;
  /** 画面の下からの距離（px。既定 16）。端末の下の余白（safe-area）は自動で足す */
  bottom?: number;
};

export default function ToTop({ screens = 2, bottom = 16 }: Props) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let raf = 0;
    const check = () => {
      raf = 0;
      setShow(window.scrollY > window.innerHeight * screens);
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [screens]);

  if (!show) return null;
  return (
    <button
      type="button"
      data-testid="to-top"
      aria-label="一番上へ"
      onClick={() => {
        // 何万pxも流れるのを見せない（html の scroll-behavior: smooth を通さず一瞬で戻す）
        window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
        document.getElementById("main")?.focus({ preventScroll: true });
      }}
      style={{ bottom: `calc(${bottom}px + env(safe-area-inset-bottom))` }}
      className="fixed right-4 z-20 inline-flex items-center justify-center w-11 h-11 rounded-full border border-[#1c1915] bg-[#f5f0e6] text-[#1c1915] hover:bg-[#efe7d9] transition-colors"
    >
      <Icon name="chevronDown" size={20} strokeWidth={1.8} className="rotate-180" />
    </button>
  );
}

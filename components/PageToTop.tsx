"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icon";

/**
 * 長いページの「一番上へ」（2026-12-25 審査7：県ページは4万px超で、Android には上端タップで戻る操作が無い）。
 * 画面2枚分より下へ進んだら右下に出す。48×48・生成りの不透明な地・1px 炭の枠（影なし）。
 * 県・エリア・最近確認した施設のページ用。全体共通の components/ToTop.tsx ができたら、そちらに置き換える
 */
export default function PageToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let ticking = false;
    const on = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        setShow(window.scrollY > window.innerHeight * 2);
      });
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  if (!show) return null;
  return (
    <button
      type="button"
      aria-label="一番上へ"
      onClick={() => {
        // 長い距離をなめらかに流すと数秒かかるので、すぐ移す
        window.scrollTo({ top: 0, behavior: "instant" });
        document.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
      }}
      className="fixed right-4 z-30 inline-flex h-12 w-12 items-center justify-center rounded-full border border-[#1c1915] bg-[#f5f0e6] text-[#1c1915] hover:bg-[#efe7d9]"
      style={{ bottom: "calc(16px + env(safe-area-inset-bottom, 0px))" }}
    >
      <Icon name="chevronDown" size={20} className="rotate-180" />
    </button>
  );
}

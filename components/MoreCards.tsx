"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { BTN_SECONDARY } from "@/lib/ui";

/**
 * 県・エリアページの「さらに表示」（2026-12-25 審査4・7：静岡の県ページは143件を一度に出して約44,000px）。
 *
 * 最初の30件のあとは、30件ずつ <details> に入れる。**閉じていても中のカードは HTML にある**ので、
 * JavaScript なしでも開けるし、検索エンジンにも全件のリンクが渡る（件数を減らさない）。
 * カードを押して詳細へ行くときに「開いた段数・押したカード・そのカードの画面上の高さ」を sessionStorage に置き、
 * 「戻る」で帰ってきたら同じだけ開き直して、押したカードを同じ高さに戻す（やり方は一覧ページ HomeClient と同じ。
 * カードは画面外の描画を省くので、スクロール量の数字ではなくカードの位置で合わせる）。
 */
const KEY = "soro:more-open";
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** open はページ内の一覧ごと（キャンプ場・野営地）の開いた段数。並びは文書の順 */
type Saved = { path: string; open: number[]; href: string; top: number };
const ROOT = "[data-more-root]";

/** 「戻る／進む」で来たかどうか。ふつうのリンクで来たときは、前の位置に戻さない */
let cameByHistory = false;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    cameByHistory = true;
  });
  const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (nav?.type === "back_forward") cameByHistory = true;
}

function Level({ chunks, counts, index }: { chunks: ReactNode[]; counts: number[]; index: number }) {
  const ref = useRef<HTMLDetailsElement>(null);
  // 戻ってきたとき：前に開いていた段まで、描く前に開く
  useIsoLayoutEffect(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem(KEY) || "null") as Saved | null;
      const el = ref.current;
      if (!el || !cameByHistory || !v || v.path !== window.location.pathname) return;
      const mine = [...document.querySelectorAll(ROOT)].indexOf(el.closest(ROOT)!);
      if ((v.open?.[mine] ?? 0) > index) el.open = true;
    } catch {
      /* ストレージが使えない環境では何もしない */
    }
  }, [index]);
  if (index >= chunks.length) return null;
  const remaining = counts.slice(index).reduce((a, b) => a + b, 0);
  return (
    <details
      ref={ref}
      data-more-level={index}
      className="mt-4"
      onToggle={(e) => {
        const el = e.currentTarget;
        // 自分で開いたとき（summary にフォーカスがあった）は、開いた先頭のカードへフォーカスを移す（summary は消えるので）
        if (el.open && el.contains(document.activeElement) && document.activeElement?.tagName === "SUMMARY") {
          el.querySelector<HTMLElement>("article a")?.focus({ preventScroll: true });
        }
      }}
    >
      <summary className={`${BTN_SECONDARY} w-full cursor-pointer list-none [&::-webkit-details-marker]:hidden [[open]>&]:hidden`}>
        さらに{counts[index]}件を表示
        <span className="text-[14px] font-normal text-[#5e5246]">（残り{remaining}件）</span>
      </summary>
      {chunks[index]}
      <Level chunks={chunks} counts={counts} index={index + 1} />
    </details>
  );
}

export default function MoreCards({ chunks, counts }: { chunks: ReactNode[]; counts: number[] }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 置いてあった位置は、開き直したあと（子の layout effect のあと）に読んで捨てる
    let saved: Saved | null = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY) || "null") as Saved | null;
      sessionStorage.removeItem(KEY);
    } catch {
      /* 何もしない */
    }
    const back = cameByHistory;
    cameByHistory = false;
    let stop = false;
    if (back && saved && saved.path === window.location.pathname && saved.href) {
      const t = saved;
      const card = () => document.querySelector(`article a[href="${CSS.escape(t.href)}"]`)?.closest("article");
      // 位置がずれなくなるまで（最大40フレーム、3フレーム続けて動かなければ終わり）合わせ続ける
      let frames = 0, still = 0, last = NaN;
      const end = () => {
        stop = true;
        delete document.documentElement.dataset.listRestore;
      };
      const loop = () => {
        if (stop) return;
        const c = card();
        if (c) window.scrollTo({ top: c.getBoundingClientRect().top + window.scrollY - t.top, behavior: "instant" });
        const now = card()?.getBoundingClientRect().top ?? NaN;
        still = Math.abs(now - last) < 1 ? still + 1 : 0;
        last = now;
        if (++frames < 40 && still < 3) requestAnimationFrame(loop);
        else end();
      };
      // 合わせている間はカードの描画の省略を止める（globals.css の html[data-list-restore]）
      document.documentElement.dataset.listRestore = "1";
      requestAnimationFrame(() => requestAnimationFrame(loop));
      // 自分で動かし始めたら、合わせるのをやめる
      window.addEventListener("wheel", end, { once: true, passive: true });
      window.addEventListener("touchstart", end, { once: true, passive: true });
    }
    // ページ内のカード（詳細へのリンク）を押した瞬間に、開いている段数とカードの位置を置く
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href^='/camp/']");
      const card = a?.closest("article");
      if (!a || !card) return;
      const open = [...document.querySelectorAll(ROOT)].map((r) => r.querySelectorAll("details[open]").length);
      try {
        const v: Saved = { path: window.location.pathname, open, href: a.getAttribute("href") || "", top: card.getBoundingClientRect().top };
        sessionStorage.setItem(KEY, JSON.stringify(v));
      } catch {
        /* 何もしない */
      }
    };
    document.addEventListener("click", onClick, true);
    return () => {
      stop = true;
      delete document.documentElement.dataset.listRestore;
      document.removeEventListener("click", onClick, true);
    };
  }, []);
  return (
    <div ref={root} data-more-root="">
      <Level chunks={chunks} counts={counts} index={0} />
    </div>
  );
}

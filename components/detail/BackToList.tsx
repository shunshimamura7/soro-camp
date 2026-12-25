"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";

/*
  「一覧へ戻る」（2026-12-25 審査1）。絞り込んだ一覧から来た時は、ブラウザの「戻る」と同じ動きにして
  条件とスクロール位置を保つ。検索などから直接このページに来た時は一覧ページ（/search）を開く。
  直前のページがこのサイトの一覧かどうかは Navigation API で確かめる（使えない端末では /search を開く）。
*/
const LIST_PATH = /^\/($|search|pref\/|area\/|saved)/;

type Nav = { currentEntry?: { index: number }; entries?: () => { url?: string | null }[] };

export default function BackToList({ className, children }: { className?: string; children: ReactNode }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    try {
      const nav = (window as unknown as { navigation?: Nav }).navigation;
      const i = nav?.currentEntry?.index ?? -1;
      const prev = i > 0 ? nav?.entries?.()[i - 1]?.url : null;
      if (prev && LIST_PATH.test(new URL(prev).pathname)) {
        e.preventDefault();
        window.history.back();
      }
    } catch {
      /* 判定できない時はふつうのリンクとして /search を開く */
    }
  };
  return (
    <Link href="/search" onClick={onClick} className={className}>
      {children}
    </Link>
  );
}

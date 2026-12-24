'use client';
/**
 * ヘッダーの中身の幅を、そのページの本文の幅にそろえる（2026-12-24 総点検）。
 * 一覧（/search・/pref・/area・/saved）は lg で 6xl、詳細（/camp）は 1080px、それ以外（トップ・about 等）は 4xl。
 * 1280px で一覧の左端とヘッダーの左端がずれていた（リニューアル D1 の報告）。
 */
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

export default function HeaderWidth({ children }: { children: ReactNode }) {
  const p = usePathname() || '/';
  const width = /^\/(search|pref|area|saved)(\/|$)/.test(p)
    ? 'max-w-4xl lg:max-w-6xl px-4 md:px-8'
    : /^\/camp\//.test(p)
      ? 'max-w-[1080px] px-5 lg:px-8'
      : 'max-w-4xl px-4 md:px-8';
  return <div className={`${width} mx-auto h-14 flex items-center gap-2`}>{children}</div>;
}

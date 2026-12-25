'use client';
/**
 * ヘッダーとフッターの中身の幅（2026-12-25 審査2）。
 * 以前はページごとに本文の幅へ合わせていたため、1280px でロゴの左端が 96px（一覧・県・エリア・保存）／132px（詳細）／224px（トップ・about・更新）と
 * 移動のたびに横へ飛び、フッターは常に 224px で一覧の本文（96px）と 128px ずれていた。
 * いまは**トップ以外は全ページ同じ幅**（lg で 6xl ＝ 1280px で左端 96px）。本文の左端は globals.css の「本文の左端をそろえる」で同じ位置にしている。
 * トップ（/）だけは今の形で確定なので、写真の列（4xl）に合わせたまま変えない。
 */
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

function useWidth(): string {
  const p = usePathname() || '/';
  return p === '/' ? 'max-w-4xl' : 'max-w-4xl lg:max-w-6xl';
}

export default function HeaderWidth({ children }: { children: ReactNode }) {
  const width = useWidth();
  return <div className={`${width} px-4 md:px-8 mx-auto h-14 flex items-center gap-2`}>{children}</div>;
}

/** フッターの中身。左右の余白はスマホだけ 20px（今までどおり） */
export function FooterWidth({ children }: { children: ReactNode }) {
  const width = useWidth();
  return <div className={`${width} px-5 md:px-8 mx-auto`}>{children}</div>;
}

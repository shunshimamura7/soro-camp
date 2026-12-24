'use client';
import { useSyncExternalStore } from 'react';
import Icon from '@/components/Icon';

const KEY = 'soro-favs';
/** 同じページ内の他のボタンに変更を伝えるためのイベント。storage イベントは別タブにしか飛ばない */
const CHANGE_EVENT = 'soro-favs-change';

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * スナップショットは localStorage の生文字列にする。
 * ここで配列を返すと呼ばれるたびに新しい参照になり、useSyncExternalStore が
 * 変化し続けていると判断して無限に再レンダリングする。
 */
function getSnapshot() {
  try {
    return localStorage.getItem(KEY) ?? '[]';
  } catch {
    return '[]';
  }
}

/** 静的エクスポート時は localStorage を触れない。空として描き、マウント後に実値へ入れ替わる */
function getServerSnapshot() {
  return '[]';
}

function parse(raw: string): string[] {
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

/** 保存したキャンプ場の slug 一覧。トップの「保存済みだけ表示」でも使う */
export function useFavorites(): string[] {
  const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return parse(raw);
}

/** 保存から外す（保存ページの「外す」で使う） */
export function removeFavorite(slug: string) {
  const next = parse(getSnapshot()).filter((s) => s !== slug);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ストレージが使えない環境では何もしない */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * 保存ボタン。
 * 2026-11-05：🔥 から ☆／★ に変更（🔥 は「焚き火OK」に読まれていた。審査員1・5）。
 * 2026-12-24：絵文字をやめ、しおりの線アイコンに（components/Icon.tsx）。保存済みは塗りつぶし。
 * 一覧カードは variant="icon"（右上のアイコンだけ。見本 List.dc.html）、詳細などは文字つき。
 */
export default function FavoriteButton({
  slug,
  name,
  variant = 'label',
}: {
  slug: string;
  name?: string;
  /**
   * label＝しおり＋「保存」の文字（既定）／icon＝一覧カード右上のしおりだけ（44px）
   * round＝詳細ページ下の固定バー用の枠つき丸ボタン（48px）／wide＝詳細ページ右欄の横長ボタン
   */
  variant?: 'label' | 'icon' | 'round' | 'wide';
}) {
  const favs = useFavorites();
  const fav = favs.includes(slug);

  const toggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const current = parse(getSnapshot());
    const next = fav ? current.filter((s) => s !== slug) : [...current, slug];
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* ストレージが使えない環境では保存しない */
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
    // 押した結果をページに1つの読み上げ領域（layout の #fav-status）で伝える（カードごとに置くと40個になる。審査員6）
    const live = document.getElementById('fav-status');
    if (live) live.textContent = fav ? `${name ?? ''}を保存から外しました（${next.length}件）` : `${name ?? ''}を保存しました（${next.length}件）`;
  };

  // ラベルは固定し、状態は aria-pressed だけで伝える（ラベルと状態が食い違って読まれていた。審査員6）
  const label = `${name ? `${name}を` : ''}保存`;
  if (variant === 'round' || variant === 'wide') {
    const wide = variant === 'wide';
    return (
      <button
        type="button"
        onClick={toggle}
        aria-pressed={fav}
        aria-label={label}
        title={label}
        className={`inline-flex items-center justify-center gap-2 h-12 rounded-full border border-[#1c1915] text-[#1c1915] text-[14px] font-bold transition-colors hover:bg-[#efe7d9] ${
          wide ? 'w-full px-4' : 'w-12 shrink-0'
        }`}
      >
        <Icon name={fav ? 'bookmarkFilled' : 'bookmark'} size={20} className={fav ? 'text-[#e8611f]' : undefined} />
        {wide && <span>{fav ? '保存済み' : '保存する'}</span>}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={fav}
      aria-label={label}
      title={label}
      className={`relative z-10 inline-flex items-center justify-center gap-1 min-w-[44px] h-11 ${variant === 'icon' ? 'px-0' : 'px-2'} rounded-full text-[12px] font-bold transition-colors ${
        fav ? 'text-[#a8400c]' : 'text-[#1c1915] hover:text-[#a8400c]'
      }`}
    >
      <Icon name={fav ? 'bookmarkFilled' : 'bookmark'} size={20} strokeWidth={1.6} />
      {variant === 'label' && <span>{fav ? '保存済み' : '保存'}</span>}
    </button>
  );
}

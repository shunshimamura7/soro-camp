"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * 絞り込みシート・地図・地図のピンのシートを「戻る」で閉じる（2026-12-24 審査3・6・7）。
 *
 * 以前は開いても履歴が増えず、スマホの戻る（Android の戻るボタン・戻るジェスチャ）や
 * ブラウザの戻るで、シートが閉じるのではなくページごと前へ戻っていた。
 *
 * - 開いたら URL を変えずに `history.pushState({ overlays: [...今の分, key] })` で1つ積む。
 *   Next の router は pushState を横取りして自分の印（__NA）を写すので、戻る・進むでページは作り直されない。
 * - 戻る（popstate）で今の履歴から key が消えたら閉じる。
 * - ×・背景・Esc・「◯件を表示」で閉じるときは `release()` で積んだ分を戻して消す（2回押さないと離れない、を防ぐ）。
 * - 地図の上にピンのシートを重ねると overlays は ["map", "pin"]。1回目の戻るでピン、2回目で地図が閉じる。
 */
export type OverlayHistoryState = { overlays?: string[]; pin?: string };

export function overlayState(): OverlayHistoryState {
  if (typeof window === "undefined") return {};
  const s = window.history.state as OverlayHistoryState | null;
  return {
    overlays: Array.isArray(s?.overlays) ? s.overlays : [],
    ...(typeof s?.pin === "string" ? { pin: s.pin } : {}),
  };
}

export function overlaysInHistory(): string[] {
  return overlayState().overlays ?? [];
}

/**
 * key の分まで履歴を戻す。key より上に積んだ分（地図の上のピンなど）もまとめて消す。
 * 戻った先の位置は自分で戻すので、ブラウザのスクロール復元はさせない（開いたときに manual にしてある）
 */
function goBackPast(key: string) {
  const cur = overlaysInHistory();
  const i = cur.lastIndexOf(key);
  if (i < 0) return;
  window.history.go(-(cur.length - i));
}

export function useOverlayHistory(
  key: string,
  open: boolean,
  onPop: () => void,
  /** 閉じている間に「進む」でこの履歴に戻ってきたとき（任意） */
  onReenter?: () => void,
) {
  const pushedRef = useRef(false);
  const openRef = useRef(open);
  const onPopRef = useRef(onPop);
  const onReenterRef = useRef(onReenter);
  useEffect(() => {
    onPopRef.current = onPop;
    onReenterRef.current = onReenter;
    openRef.current = open;
  });

  useEffect(() => {
    if (!open || pushedRef.current) return;
    const cur = overlaysInHistory();
    // 詳細から戻ってきて開き直したときは、履歴がもう積んである
    if (!cur.includes(key)) {
      // 戻った先（積む前の履歴）でブラウザが勝手にスクロール位置を戻さないようにする。
      // 閉じたときの位置はシート側で戻す（「◯件を表示」で一覧の頭へ飛ぶのが打ち消されていた）
      try { window.history.scrollRestoration = "manual"; } catch { /* 古い環境 */ }
      window.history.pushState({ ...overlayState(), overlays: [...cur, key] }, "");
      try { window.history.scrollRestoration = "auto"; } catch { /* 古い環境 */ }
    }
    pushedRef.current = true;
  }, [open, key]);

  useEffect(() => {
    const onPopState = () => {
      const inHistory = overlaysInHistory().includes(key);
      if (pushedRef.current && !inHistory) {
        pushedRef.current = false;
        onPopRef.current();
      } else if (!pushedRef.current && inHistory && !openRef.current && onReenterRef.current) {
        pushedRef.current = true;
        onReenterRef.current();
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [key]);

  /** ×・背景・Esc で閉じるとき。積んだ履歴を戻して消す */
  const release = useCallback(() => {
    if (!pushedRef.current) return;
    pushedRef.current = false;
    goBackPast(key);
  }, [key]);

  /** 履歴を戻さずに手放す（トップの「◯件を表示」は router.replace で積んだ分を上書きする） */
  const forget = useCallback(() => {
    pushedRef.current = false;
  }, []);

  return { release, forget };
}

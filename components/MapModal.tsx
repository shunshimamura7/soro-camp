"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState, useCallback } from "react";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { useOverlayHistory, overlayState } from "@/lib/useOverlayHistory";
import { hasEvidence, hasUsableCoord, hasVerifiedScores, isToleratedWildSite } from "@/lib/camp-core";
import { nearbyBathUrl, nearbyShoppingUrl } from "@/lib/maps";
import { createPortal } from "react-dom";
import maplibregl from "maplibre-gl";
import type { Campground } from "@/lib/types";
import {
  MAP_STYLE,
  addCampPinLayers,
  toPinFeatures,
  setSelectedPin,
  setMapTheme,
  bindPinCursor,
  pinAt,
} from "@/lib/map-style";

function buildTags(camp: Campground): string[] {
  const t: string[] = [];
  if (camp.features.bonfire) t.push("🔥 焚き火OK");
  if (camp.features.reservation === "不要") t.push("📋 予約不要");
  if (camp.features.soloPlan) t.push("🏕 ソロ向けプランあり");
  if (camp.features.bath) t.push("♨ 風呂あり");
  if (camp.features.shower) t.push("🚿 シャワーあり");
  if (camp.features.wifi) t.push("📶 Wi-Fi");
  return t;
}

// ── Types ─────────────────────────────────────────────────────────────────────
type Props = { camps: Campground[]; onClose: () => void };

// ── Main component ────────────────────────────────────────────────────────────
export default function MapModal({ camps, onClose }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const readyRef = useRef(false);

  const [selected, setSelected] = useState<Campground | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);

  /**
   * クリックハンドラは初期化時に1度だけ登録するので ref 経由で最新を参照する。
   * 代入はレンダー中ではなくエフェクトで行う（react-hooks/refs）。
   * このエフェクトを先に宣言し、マウント時に地図初期化より先に走らせる。
   */
  const campsRef = useRef(camps);
  useEffect(() => {
    campsRef.current = camps;
  }, [camps]);

  // 昼夜切り替え
  const toggleTheme = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const next = !isDark;
    setIsDark(next);
    setMapTheme(map, next);
  }, [isDark]);

  const openPanel = useCallback((camp: Campground) => {
    setSelected(camp);
    setPanelOpen(true);
  }, []);

  /** 戻るで閉じたとき（履歴はもう戻っている） */
  const closePanelByBack = useCallback(() => {
    setPanelOpen(false);
    setTimeout(() => setSelected(null), 260);
  }, []);

  /**
   * 端末・ブラウザの「戻る」（2026-12-24 審査6・7）。地図を開いたら1つ、ピンのシートを開いたらもう1つ積む。
   * 1回目の戻るでピンのシート、2回目で地図が閉じる。以前は地図ごとページを離れていた
   */
  const mapHistory = useOverlayHistory("map", true, onClose);
  const pinHistory = useOverlayHistory("pin", panelOpen, closePanelByBack);
  const releasePin = pinHistory.release;
  const releaseMap = mapHistory.release;
  /** ×・地図の空いた所・Esc でピンのシートを閉じる。積んだ履歴も消す */
  const closePanel = useCallback(() => {
    releasePin();
    closePanelByBack();
  }, [releasePin, closePanelByBack]);
  /** ×・Esc で地図を閉じる。ピンの分もまとめて履歴を消す */
  const closeMap = useCallback(() => {
    releaseMap();
    onClose();
  }, [releaseMap, onClose]);

  // 選んだピンを履歴に覚えておく（詳細を見て戻ったら、同じピンのシートを開き直す）
  useEffect(() => {
    if (!panelOpen || !selected) return;
    const st = overlayState();
    if (st.overlays?.[st.overlays.length - 1] === "pin" && st.pin !== selected.slug) {
      window.history.replaceState({ ...st, pin: selected.slug }, "");
    }
  }, [panelOpen, selected]);

  // ESC: パネル→閉、モーダル→閉
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (panelOpen) closePanel();
      else closeMap();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [panelOpen, closePanel, closeMap]);

  // 開いたらダイアログへフォーカスを入れ、中で Tab を循環させる（審査員6）
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true);
  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>(".map-modal-close-btn")?.focus();
  }, []);

  // Body scroll lock
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  /**
   * 選択中のピンをハイライト。
   * 旧実装は保持していた div の style を直接書き換えていたが、
   * circle レイヤでは専用レイヤのフィルタを差し替えるだけで済む。
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    setSelectedPin(map, selected?.slug ?? null);
  }, [selected]);

  // Map init (once on mount)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [138.8, 35.45],
      zoom: 8.0,
      attributionControl: { compact: true },
      cooperativeGestures: false,
      touchZoomRotate: true,
      touchPitch: false,
      dragPan: true,
      dragRotate: false,
      scrollZoom: true,
      boxZoom: false,
      doubleClickZoom: true,
    });

    mapRef.current = map;

    map.dragPan.enable({ deceleration: 1200, maxSpeed: 2000 });

    // コンテナサイズ確定後にリサイズして位置ズレを解消
    setTimeout(() => mapRef.current?.resize(), 100);

    // canvas の英語ラベル 'Map' を日本語にし、ピンがキーボードで選べないことを伝える（審査員6）
    map.getCanvas().setAttribute("aria-label", "地図（ピンはキーボードでは選べません。施設は閉じた後の一覧から選べます）");
    map.once("load", () => {
      // 東端が 140.0 で千葉（房総は東経 140.9 まで）が切れ、千葉のピンの大半に行けなかった（2026-12-17 しゅん指摘）。
      // 4県が全部入る範囲にする。スマホの縦長画面では、南北に余裕が無いと4県全体を見られるところまで引けない
      map.setMaxBounds([
        [135.5, 33.0],
        [142.0, 37.5],
      ]);

      addCampPinLayers(map, campsRef.current);

      // 開いたときは、いま出しているピンが全部見える範囲に合わせる（千葉で絞ったら房総が見える）
      const pts = toPinFeatures(campsRef.current).features.map((f) => f.geometry.coordinates as [number, number]);
      if (pts.length > 0) {
        const lngs = pts.map((p) => p[0]);
        const lats = pts.map((p) => p[1]);
        map.fitBounds(
          [
            [Math.min(...lngs), Math.min(...lats)],
            [Math.max(...lngs), Math.max(...lats)],
          ],
          { padding: { top: 70, bottom: 40, left: 30, right: 30 }, maxZoom: 11, duration: 0 }
        );
      }
      bindPinCursor(map);
      readyRef.current = true;

      // 詳細から戻ってきたら、見ていたピンのシートを開き直す（履歴に印が残っている）
      const st = overlayState();
      if (st.overlays?.includes("pin") && st.pin) {
        const camp = campsRef.current.find((c) => c.slug === st.pin);
        if (camp) {
          openPanel(camp);
          setSelectedPin(map, camp.slug);
        }
      }

      /**
       * 旧実装はマーカーの div に touchstart/touchmove/touchend を自前で張り、
       * MapLibre のパン処理と競合していた。circle レイヤなら MapLibre 自身が
       * ドラッグとタップを判別してから click を発火するので、その競合が無くなる。
       */
      map.on("click", (e) => {
        const slug = pinAt(map, e.point);
        if (!slug) return;
        const camp = campsRef.current.find((c) => c.slug === slug);
        if (camp) openPanel(camp);
      });
    });

    return () => {
      readyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── 昼夜ボタンスタイル ────────────────────────────────────────────────────
  const themeBtnStyle: React.CSSProperties = {
    position: "absolute",
    top: 10,
    left: 10,
    zIndex: 9,
    background: isDark ? "rgba(14,13,11,0.9)" : "rgba(255,255,255,0.9)",
    color: isDark ? "#e8c89a" : "#333",
    border: "1px solid rgba(0,0,0,0.2)",
    // タップ領域の下限 44px。絵文字＋短い語だと 30px 台になって指で押しにくい
    minHeight: 44,
    padding: "6px 12px",
    borderRadius: "4px",
    fontSize: "12px",
    cursor: "pointer",
    fontFamily: "inherit",
    lineHeight: 1.4,
    userSelect: "none",
  };

  const content = (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="キャンプ場の地図"
      tabIndex={-1}
      // パネルが開いている間は、地図の×をパネルの外へずらす（globals.css .map-modal-root.panel-is-open。2026-12-24 審査6）
      className={`map-modal-root${panelOpen ? " panel-is-open" : ""}`}
      style={{ position: "fixed", inset: 0, zIndex: 100, background: "#0e0d0b" }}
    >
      {/* Map canvas */}
      <div
        ref={containerRef}
        style={{ position: "absolute", inset: 0, minWidth: 0, display: "block", touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
      />

      {/* 昼夜切り替えボタン（左上） */}
      <button style={themeBtnStyle} onClick={toggleTheme}>
        {isDark ? "☀️ 昼モード" : "🌙 夜モード"}
      </button>

      {/* × モーダル閉じるボタン（右上） */}
      <button
        onClick={closeMap}
        className="map-modal-close-btn"
        aria-label="地図を閉じる"
      >
        ✕
      </button>

      {/* パネル外クリックでパネルを閉じる透明backdrop */}
      {panelOpen && (
        <div
          style={{ position: "absolute", inset: 0, zIndex: 6 }}
          onClick={closePanel}
          aria-hidden="true"
        />
      )}

      {/* 詳細パネル */}
      <div
        className={`map-modal-panel${panelOpen ? " panel-open" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        {selected && <CampDetailPanel camp={selected} onClose={closePanel} />}
      </div>
    </div>
  );

  return createPortal(content, document.body);
}

// ── 詳細パネルコンテンツ ──────────────────────────────────────────────────────
function CampDetailPanel({
  camp,
  onClose,
}: {
  camp: Campground;
  onClose: () => void;
}) {
  const tags = buildTags(camp);

  return (
    <div className="panel-inner">
      <div className="panel-header">
        <button onClick={onClose} className="panel-close-btn" aria-label="パネルを閉じる">
          ✕
        </button>
      </div>

      <p className="panel-area">
        {camp.prefecture}&nbsp;·&nbsp;{camp.area}
      </p>

      <h2 className="panel-name">{camp.name}</h2>

      <p style={{ margin: "5px 0 8px", fontSize: "11px", lineHeight: 1.45, color: hasEvidence(camp) ? "#64748b" : "#a16207" }}>
        {hasEvidence(camp)
          ? camp.type === "wild"
            ? "場所・注意点を記録"
            : "情報源あり"
          : "情報確認中"}
        {isToleratedWildSite(camp) && " ・ 公認なし"}
        {camp.type !== "wild" && ` ・ ${camp.priceVerified === true ? "料金確認済み" : "料金 要確認"}`}
        {!hasVerifiedScores(camp) && " ・ 評価確認中"}
      </p>

      {tags.length > 0 && (
        <div className="panel-tags">
          {tags.map((t) => (
            <span key={t} className="panel-tag">{t}</span>
          ))}
        </div>
      )}

      <a href={`/camp/${camp.slug}`} className="panel-detail-link">
        詳細を見る →
      </a>
      {/* 場所を特定できていない施設には出さない（hasUsableCoord）。URL は lib/maps.ts */}
      {hasUsableCoord(camp) && (
        <a
          href={nearbyShoppingUrl(camp)}
          target="_blank"
          rel="noopener noreferrer"
          style={{ display: "block", marginTop: "6px", fontSize: "11px", color: "#e8611f", textDecoration: "none" }}
        >
          🛒 周辺の買い物を探す
        </a>
      )}
      {hasUsableCoord(camp) && (
        <a
          href={nearbyBathUrl(camp)}
          target="_blank"
          rel="noopener noreferrer"
          style={{ display: "block", marginTop: "6px", fontSize: "11px", color: "#e8611f", textDecoration: "none" }}
        >
          ♨️ 周辺の温泉を探す
        </a>
      )}
    </div>
  );
}

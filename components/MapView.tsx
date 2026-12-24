"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState, useCallback } from "react";
import { hasEvidence, hasUsableCoord, hasVerifiedScores, isToleratedWildSite } from "@/lib/camp-core";
import { nearbyBathUrl, nearbyShoppingUrl } from "@/lib/maps";
import maplibregl from "maplibre-gl";
import Icon from "@/components/Icon";
import type { Campground } from "@/lib/types";
import {
  MAP_STYLE,
  addCampPinLayers,
  setPinData,
  setMapTheme,
  bindPinCursor,
  pinAt,
} from "@/lib/map-style";

type Props = { camps: Campground[]; height?: number };

function popupHtml(camp: Campground): string {
  // 場所を特定できていない施設には買い物リンクを出さない（判定は hasUsableCoord に一本化）。
  const hasCoord = hasUsableCoord(camp);
  const shop = nearbyShoppingUrl(camp);
  const bath = nearbyBathUrl(camp);
  // 野営地に公式サイトは無い。「情報源あり」と書かず、確かめた中身を書く。
  // 公認されていない場所は、地図の吹き出しでも必ず分かるようにする。
  const isWild = camp.type === 'wild';
  const trust = [
    hasEvidence(camp) ? (isWild ? '場所・注意点を記録' : '情報源あり') : '情報確認中',
    isToleratedWildSite(camp) ? '公認なし' : '',
    isWild ? '' : camp.priceVerified === true ? '料金確認済み' : '料金 要確認',
    !hasVerifiedScores(camp) ? '評価確認中' : '',
  ].filter(Boolean).join(' · ');
  return (
    `<a href="/camp/${camp.slug}" class="camp-popup-link">` +
      `<span class="camp-popup-name">${camp.name}</span>` +
    `</a>` +
    `<p style="margin:5px 0 0;font-size:10px;line-height:1.45;color:${hasEvidence(camp) ? '#64748b' : '#a16207'};">${trust}</p>` +
    (hasCoord
      ? `<a href="${shop}" target="_blank" rel="noopener noreferrer" ` +
        `style="display:block;margin-top:6px;font-size:11px;color:#e8611f;text-decoration:none;">` +
        `周辺の買い物を探す</a>` +
        `<a href="${bath}" target="_blank" rel="noopener noreferrer" ` +
        `style="display:block;margin-top:4px;font-size:11px;color:#e8611f;text-decoration:none;">` +
        `周辺の温泉を探す</a>`
      : '')
  );
}

export default function MapView({ camps, height = 520 }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const readyRef = useRef(false);
  const [isDark, setIsDark] = useState(false);

  /**
   * クリックハンドラは初期化時に1度だけ登録するので、
   * そのままだと初回レンダー時の camps を握り続ける。
   * 絞り込み後の一覧を見せるために ref 経由で最新を参照する。
   *
   * 代入はレンダー中ではなくエフェクトで行う（react-hooks/refs）。
   * このエフェクトを先に宣言しておくことで、マウント時に
   * 地図初期化より先に走ることを保証する。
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

  // ── Map init (once) ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [139.55, 35.55],
      zoom: 7.35,
      cooperativeGestures: false,
      attributionControl: { compact: true },
    });

    map.touchZoomRotate.enable();
    map.touchPitch.disable();
    map.dragPan.enable();

    mapRef.current = map;

    const popup = new maplibregl.Popup({
      offset: 14,
      closeButton: false,
      maxWidth: "200px",
    });
    popupRef.current = popup;

    map.once("load", () => {
      map.setMaxBounds([
        [136.5, 34.2],
        [141.2, 36.3],
      ]);

      addCampPinLayers(map, campsRef.current);
      bindPinCursor(map);
      readyRef.current = true;

      /**
       * 旧実装はマーカーの div に touchstart/touchmove/touchend を自前で張り、
       * MapLibre がタッチをパンとして横取りするのと競合していた（「たまに反応しない」）。
       * circle レイヤなら MapLibre 自身がドラッグとタップを判別したうえで
       * click を発火するので、その競合自体が無くなる。
       */
      map.on("click", (e) => {
        const slug = pinAt(map, e.point);
        if (!slug) {
          popup.remove();
          return;
        }
        const camp = campsRef.current.find((c) => c.slug === slug);
        if (!camp) return;
        popup.setLngLat([camp.lng, camp.lat]).setHTML(popupHtml(camp)).addTo(map);
      });
    });

    return () => {
      popupRef.current?.remove();
      popupRef.current = null;
      readyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // ── 絞り込みの反映 ────────────────────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    setPinData(map, camps);
    // 絞り込みで消えた施設のポップアップが残らないように閉じる
    popupRef.current?.remove();
  }, [camps]);

  // ── 昼夜ボタンのスタイル（isDark で切り替え） ────────────────────────────
  const btnStyle: React.CSSProperties = {
    position: "absolute",
    top: 10,
    left: 10,
    zIndex: 1,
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

  return (
    <div
      className="relative w-full rounded-2xl overflow-hidden"
      style={{ height, minWidth: 0 }}
    >
      {/* MapLibre canvas */}
      <div
        ref={containerRef}
        style={{ position: "absolute", inset: 0 }}
      />
      {/* 昼夜切り替えボタン */}
      <button style={btnStyle} onClick={toggleTheme} aria-pressed={isDark}>
        <Icon name={isDark ? "sun" : "moon"} size={16} style={{ verticalAlign: "-3px", marginRight: 4 }} />
        {isDark ? "昼モード" : "夜モード"}
      </button>
    </div>
  );
}

"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import "./map-modal.css";
import { useEffect, useLayoutEffect, useRef, useState, useCallback } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import maplibregl from "maplibre-gl";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { useOverlayHistory, overlayState } from "@/lib/useOverlayHistory";
import {
  hasEvidence,
  hasUsableCoord,
  isConfirmedFree,
  isPriceInquiry,
  isToleratedWildSite,
  FEATURE_FILTER_KEYS,
  DEFAULT_FILTERS,
} from "@/lib/camp-core";
import type { Filters, FeatureFilterKey, TypeTab } from "@/lib/camp-core";
import type { Campground } from "@/lib/types";
import { MAP_STYLE, TILE_SOURCE_ID, setMapTheme } from "@/lib/map-style";
import { addClusterSource, createPinMarkers, pinPriceLabel } from "@/lib/map-cluster";
import { useFavorites } from "@/components/FavoriteButton";
import Icon from "@/components/Icon";

/**
 * 地図（2026-12-24 リニューアル D3。見本 Map.dc.html・審査6〜9）。
 *
 * - 上に不透明のバー：[戻る（閉じる）][県・件数・条件の要約][絞り込み]
 * - 初めの表示で、出しているピンが全部入る（fitBounds。maxBounds は十分広く）
 * - 密集地はまとめる（lib/map-cluster.ts）。ピンには公式で確かめた料金の札
 * - ピンを押すと下（PC は右）にカード。透明の幕は敷かないので、開いたまま地図を動かせる。
 *   別のピンを押すと中身だけ替わる。選んだピンがカードに隠れる時だけ、見える所へ寄せる
 * - 戻る1回目でカード、2回目で地図が閉じる（lib/useOverlayHistory.ts）。詳細から戻るとカードごと開き直す
 * - 地図タイルが読めない時は、黒い画面のまま黙らず、再読み込みと「一覧で見る」を出す
 *
 * 2026-12-25（審査1・3・6・7・9）
 * - まとまりを押すと中身が全部入る所まで寄る／札は重ねず、近すぎるピンは「N件」の丸→一覧から選ぶ（lib/map-cluster.ts）
 * - 件数は「全部で何件、うち位置が分かる何件」と正直に。説明は切らさない
 * - 条件を変えて戻ったとき、結果が画面の外にあれば「画面の外に◯件。全体を表示」。0件なら地図の上で言う
 * - カードに「経路」。スマホは下へなでて閉じる
 * - 1280px 以上は左に「この範囲の◯件」の一覧（名前・料金。押すとそのピンを選ぶ）
 */

/** 条件の要約に使う短い名前（文字だけ。絵文字は使わない） */
const FILTER_LABEL: Record<FeatureFilterKey, string> = {
  bath: "風呂",
  pet: "ペット可",
  shop: "売店",
  shower: "シャワー",
  carIn: "車横付け",
  firewood: "薪",
  westernToilet: "洋式トイレ",
  wifi: "Wi-Fi",
  noReservation: "予約不要",
  fishing: "釣り",
  nearbyOnsen: "温泉15分以内",
  warmToilet: "温水洗浄トイレ",
  yearRound: "通年営業",
  priceChecked: "料金確認済み",
  bikeOk: "バイク可",
  jikabiOk: "直火OK",
  womenOnly: "女性専用あり",
  managerNight: "管理人 夜も常駐",
  nightSafe: "夜も安心",
  soloSite: "ソロ専用・ソロ料金",
};

type Props = {
  camps: Campground[];
  onClose: () => void;
  /** 今の条件（バーの要約に使う）。無ければ「条件なし」 */
  filters?: Filters;
  typeTab?: TypeTab;
  /** バーの左に出す名前（保存ページなど、県で絞らない地図） */
  label?: string;
  /** 「絞り込み」を押した時。地図を閉じてから呼ぶ。無ければボタンを出さない */
  onOpenFilters?: () => void;
  /** 0件のときの「条件を戻す」。渡された時だけボタンを出す（地図は開いたまま、camps が変わるのを待つ） */
  onResetFilters?: () => void;
};

type Status = "loading" | "ready" | "error";

/**
 * 地図の中心・倍率（2026-12-24 審査6・7）。詳細を見て戻ったとき・地図の「絞り込み」から戻ったときに同じ所で開き直す。
 * 県や種類（key）が変わったら使わない。地図を自分で閉じたら捨てる（次に開いたときは全件が入る範囲から）
 */
const VIEW_KEY = "soro:map-view";
/** cond は絞り込み条件。前と違っていたら「条件を変えて戻ってきた」と分かる */
type SavedView = { key: string; cond?: string; lng: number; lat: number; zoom: number };
function readView(key: string): SavedView | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) || "null") as SavedView | null;
    return v && v.key === key && Number.isFinite(v.lng) && Number.isFinite(v.lat) && Number.isFinite(v.zoom) ? v : null;
  } catch {
    return null;
  }
}
/** PC の一覧に出す行の上限（それ以上は「地図を寄せると出ます」） */
const LIST_MAX = 200;
/** PC の一覧を出す幅 */
const WIDE_QUERY = "(min-width: 1280px)";

/** Google マップの経路（公式の Maps URLs。行き先は施設名＋住所。出発地は Google 側で現在地になる） */
function routeUrl(camp: Pick<Campground, "name" | "address">): string {
  return "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(`${camp.name} ${camp.address ?? ""}`.trim());
}

function clearView() {
  try {
    sessionStorage.removeItem(VIEW_KEY);
  } catch {
    /* ストレージが使えない環境では何もしない */
  }
}

export default function MapModal({ camps, onClose, filters, typeTab = "campground", label, onOpenFilters, onResetFilters }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<ReturnType<typeof createPinMarkers> | null>(null);
  const geoRef = useRef<maplibregl.GeolocateControl | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const [selected, setSelected] = useState<Campground | null>(null);
  /** 近すぎて1つの丸にまとめたピン（「この付近の3件」）。カードに一覧で出して選ぶ */
  const [group, setGroup] = useState<Campground[] | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  /** いま地図に映っている範囲の施設（PC の一覧・「画面の外に◯件」に使う） */
  const [inView, setInView] = useState<Campground[]>([]);
  /** 条件を変えて、前の位置・倍率のまま戻ってきた（画面の外に結果があれば知らせる） */
  const [noticeOn, setNoticeOn] = useState(false);
  /** 1280px 以上（左に一覧を出す） */
  // 初めから正しい幅で地図を作る（後から幅を変えると、地図が古い幅のまま範囲を計算することがあった）
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(WIDE_QUERY).matches);
  const [isDark, setIsDark] = useState(false);
  const [status, setStatus] = useState<Status>("loading");
  /** 「もう一度読み込む」で地図を作り直す */
  const [reloadKey, setReloadKey] = useState(0);
  /** ピンを貼り終えたか（地図タイルより先に貼る。貼るまで「読み込み中」を残す） */
  const [pinsReady, setPinsReady] = useState(false);
  /** 現在地が使えなかった時の一言 */
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  /** 中心・倍率を覚えておく単位。県・種類・見出し（保存ページ）が同じ間だけ同じ所で開き直す */
  const viewKey = `${typeTab}|${filters?.prefecture ?? ""}|${label ?? ""}`;
  const viewKeyRef = useRef(viewKey);
  /** 絞り込み条件（位置・倍率と一緒に覚える。違っていたら条件が変わっている） */
  const condKey = JSON.stringify([FEATURE_FILTER_KEYS.filter((k) => filters?.[k]), filters?.budgetMax ?? null]);
  const condKeyRef = useRef(condKey);
  /** 「絞り込み」で閉じるときは、中心・倍率を捨てない（戻ったら同じ所で開く） */
  const keepViewRef = useRef(false);

  /** クリックハンドラは地図を作る時に1度だけ登録するので ref 経由で最新を参照する */
  const campsRef = useRef(camps);
  /** いま映っている範囲を数え直す（動かすたび・施設が変わるたび） */
  const refreshInView = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const b = map.getBounds();
    setInView(campsRef.current.filter((c) => hasUsableCoord(c) && b.contains([c.lng, c.lat])));
  }, []);
  /** 出しているピンが全部入る範囲に合わせる。上はバー、左右は札の幅ぶん空ける */
  const fitAll = useCallback((duration = 0) => {
    const map = mapRef.current;
    if (!map) return;
    const pts = campsRef.current.filter(hasUsableCoord);
    if (pts.length === 0) return;
    const lngs = pts.map((c) => c.lng);
    const lats = pts.map((c) => c.lat);
    map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: { top: 40, bottom: 40, left: 40, right: 40 }, maxZoom: 11, duration }
    );
  }, []);
  const firstCampsRef = useRef(true);
  useEffect(() => {
    const before = campsRef.current.filter(hasUsableCoord).length;
    campsRef.current = camps;
    markersRef.current?.setData(camps);
    if (firstCampsRef.current) {
      firstCampsRef.current = false;
      return;
    }
    // 開いたまま施設が変わった（0件から「条件を戻す」など）。0件から増えた時は全部が入る範囲へ
    if (before === 0) fitAll();
    refreshInView();
  }, [camps, fitAll, refreshInView]);

  useEffect(() => {
    const mq = window.matchMedia(WIDE_QUERY);
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // 一覧の出し入れで地図の幅が変わったら、地図にも伝える
  useEffect(() => {
    mapRef.current?.resize();
  }, [wide]);

  const pinned = camps.filter(hasUsableCoord).length;
  const unpinned = camps.length - pinned;
  const outside = Math.max(pinned - inView.length, 0);

  // ── 戻る（端末・ブラウザ）。地図で1つ、カードでもう1つ積む ──────────────
  const openPanel = useCallback((camp: Campground) => {
    setSelected(camp);
    // 「この付近の3件」から選んだ時は、その一覧へ戻れるように残す。別のピンを押した時は捨てる
    setGroup((g) => (g && g.some((c) => c.slug === camp.slug) ? g : null));
    setPanelOpen(true);
  }, []);
  /** 近すぎるピンをまとめた丸を押した：カードに「この付近の3件」を並べる */
  const openGroup = useCallback((list: Campground[]) => {
    if (list.length === 0) return;
    if (list.length === 1) {
      openPanel(list[0]);
      return;
    }
    setGroup(list);
    setSelected(null);
    setPanelOpen(true);
  }, [openPanel]);
  /** 戻るで閉じたとき（履歴はもう戻っている） */
  const closePanelByBack = useCallback(() => {
    setPanelOpen(false);
    setSelected(null);
    setGroup(null);
  }, []);
  /** 戻るで地図が閉じたとき。自分で閉じたので、中心・倍率は捨てる */
  const onCloseByBack = useCallback(() => {
    if (!keepViewRef.current) clearView();
    onClose();
  }, [onClose]);
  const mapHistory = useOverlayHistory("map", true, onCloseByBack);
  const pinHistory = useOverlayHistory("pin", panelOpen, closePanelByBack);
  const releasePin = pinHistory.release;
  const releaseMap = mapHistory.release;
  /** ×・地図の空いた所・Esc でカードを閉じる。積んだ履歴も消す */
  const closePanel = useCallback(() => {
    releasePin();
    closePanelByBack();
  }, [releasePin, closePanelByBack]);
  /** 戻るボタン・Esc で地図を閉じる。カードの分もまとめて履歴を消す */
  const closeMap = useCallback(() => {
    if (!keepViewRef.current) clearView();
    releaseMap();
    onClose();
  }, [releaseMap, onClose]);

  /** 「絞り込み」：地図を閉じ、履歴が戻りきってから絞り込みを開く（先に開くと、戻る処理に消される） */
  const openFilters = useCallback(() => {
    if (!onOpenFilters) return;
    let fired = false;
    const fire = () => {
      if (fired) return;
      fired = true;
      window.removeEventListener("popstate", fire);
      onOpenFilters();
    };
    window.addEventListener("popstate", fire);
    keepViewRef.current = true;
    closeMap();
    setTimeout(fire, 500);
  }, [onOpenFilters, closeMap]);

  // 選んだピンを履歴に覚えておく（詳細を見て戻ったら、同じピンのカードを開き直す）
  useEffect(() => {
    if (!panelOpen || !selected) return;
    const st = overlayState();
    if (st.overlays?.[st.overlays.length - 1] === "pin" && st.pin !== selected.slug) {
      window.history.replaceState({ ...st, pin: selected.slug }, "");
    }
  }, [panelOpen, selected]);

  // Esc：カード→閉、地図→閉
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (panelOpen) closePanel();
      else closeMap();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [panelOpen, closePanel, closeMap]);

  // 開いたらダイアログへフォーカスを入れ、中で Tab を循環させる
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true);
  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>(".mm-back")?.focus();
  }, []);

  // 後ろのページを動かさない
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // 選んだピンを大きく
  useEffect(() => {
    markersRef.current?.setSelected(selected?.slug ?? null);
  }, [selected]);

  // PC の一覧：ピンで選んだ施設の行を見える所へ
  useEffect(() => {
    if (!wide || !selected) return;
    dialogRef.current?.querySelector<HTMLElement>(`.mm-list-row[data-slug="${selected.slug}"]`)?.scrollIntoView({ block: "nearest" });
  }, [wide, selected, inView]);

  /**
   * 選んだピンがカード（スマホは下、PC は右）やバーに隠れる時だけ、見える所の真ん中へ寄せる。
   * easeTo の padding は地図に残り続けて、後の「まとまりを押して寄る」の中心までずれるので、
   * 同じ効果を offset（中心からのずらし）で出す
   */
  useLayoutEffect(() => {
    const map = mapRef.current;
    const card = cardRef.current;
    if (!map || !card || !selected || !panelOpen || !hasUsableCoord(selected)) return;
    const w = map.getContainer().clientWidth;
    const h = map.getContainer().clientHeight;
    const desktop = window.matchMedia("(min-width: 768px)").matches;
    const cardH = card.offsetHeight;
    const p = map.project([selected.lng, selected.lat]);
    const margin = 40;
    const freeRight = desktop ? w - 360 - 32 : w;
    const freeBottom = desktop ? h : h - cardH - 16;
    const hidden = p.x < margin || p.x > freeRight - margin || p.y < margin || p.y > freeBottom - margin;
    if (!hidden) return;
    map.easeTo({
      center: [selected.lng, selected.lat],
      offset: desktop ? [-(360 + 32) / 2, 0] : [0, -(cardH + 16) / 2],
      duration: 300,
    });
  }, [selected, panelOpen]);

  // ── 地図を作る（「もう一度読み込む」で作り直す）────────────────────────
  useEffect(() => {
    if (!containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [139.3, 35.4],
      zoom: 7,
      // 4県＋東京がどの画面の縦横比でも全部入るところまで引けるよう、十分広くとる（390px で千葉東部・静岡西部が切れていた）
      maxBounds: [
        [128, 26],
        [150, 46],
      ],
      attributionControl: false,
      cooperativeGestures: false,
      touchPitch: false,
      dragRotate: false,
      boxZoom: false,
    });
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    // 出典（地理院タイル）は左上。下のカードにも右のカードにも隠れない
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "top-left");
    // 現在地。ボタンは自前（右下の丸）で、押した時だけ位置の許可を求める
    try {
      const geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: false }, trackUserLocation: false });
      map.addControl(geo, "bottom-right");
      geoRef.current = geo;
      // 拒否・取れない・範囲外のときに黙らず一言出す（2026-12-24 審査6）
      geo.on("error", (e: { code?: number }) =>
        setGeoMsg(e?.code === 1 ? "現在地を使えません。ブラウザの設定で位置情報を許可してください" : "現在地を取得できませんでした")
      );
      geo.on("outofmaxbounds", () => setGeoMsg("現在地が地図の範囲の外です"));
      geo.on("geolocate", () => setGeoMsg(null));
    } catch {
      geoRef.current = null;
    }
    map.getCanvas().setAttribute("aria-label", "地図。ピンとまとまりはボタンとして選べます");

    // 地図タイルが読めたか。8秒たっても1枚も読めない、または失敗が続いたら知らせる
    let tilesOk = 0;
    let tileErrors = 0;
    let failed = false;
    const fail = () => {
      if (failed || tilesOk > 0) return;
      failed = true;
      setStatus("error");
    };
    map.on("data", (e) => {
      const ev = e as unknown as { dataType?: string; sourceId?: string; tile?: unknown };
      if (ev.dataType === "source" && ev.sourceId === TILE_SOURCE_ID && ev.tile) {
        tilesOk++;
        if (!failed) setStatus("ready");
      }
    });
    map.on("error", (e) => {
      const ev = e as unknown as { sourceId?: string };
      if (ev.sourceId === TILE_SOURCE_ID || ev.sourceId === undefined) {
        tileErrors++;
        if (tileErrors >= 4) fail();
      }
    });
    const timer = window.setTimeout(fail, 8000);

    // 押したピン → カード。開いていれば中身だけ替わる
    const pick = (slug: string) => {
      const camp = campsRef.current.find((c) => c.slug === slug);
      if (camp) openPanel(camp);
    };

    /**
     * ピンを貼る。地図タイルの読み込み完了（load）は待たない（2026-12-24 審査6：タイルが遅いと、件数だけ出てピンが無かった）。
     * 地図の見た目の定義は手元にあるので style.load はすぐ来る。来なかった時のために load でも呼ぶ（2回目は何もしない）
     */
    let inited = false;
    const init = () => {
      if (inited) return;
      inited = true;
      addClusterSource(map, campsRef.current);
      const markers = createPinMarkers(map, pick, campsRef.current, (slugs) =>
        openGroup(slugs.map((s) => campsRef.current.find((c) => c.slug === s)).filter((c): c is Campground => !!c))
      );
      markersRef.current = markers;

      // 前に見ていた所（詳細から戻った・絞り込みから戻った）。その範囲に1件もピンが無ければ使わない
      const pts = campsRef.current.filter(hasUsableCoord).map((c) => [c.lng, c.lat] as [number, number]);
      const saved = readView(viewKeyRef.current);
      let restored = false;
      if (saved) {
        map.jumpTo({ center: [saved.lng, saved.lat], zoom: saved.zoom });
        const b = map.getBounds();
        restored = pts.some((p) => b.contains(p));
        // 条件を変えて戻ってきた：前の位置のままなので、画面の外に結果があれば知らせる（下の「画面の外に◯件」）
        if (restored && saved.cond !== undefined && saved.cond !== condKeyRef.current) setNoticeOn(true);
      }
      // 開いた時は、いま出しているピンが全部入る範囲に合わせる
      if (!restored) fitAll();
      refreshInView();

      // 詳細から戻ってきたら、見ていたピンのカードを開き直す（履歴に印が残っている）
      const st = overlayState();
      if (st.overlays?.includes("pin") && st.pin) {
        const camp = campsRef.current.find((c) => c.slug === st.pin);
        if (camp) openPanel(camp);
      }
      markers.update();
      setPinsReady(true);
      // 動かすたびに中心・倍率を覚える（詳細へ行って戻ったときに使う）
      const save = () => {
        const c = map.getCenter();
        try {
          sessionStorage.setItem(
            VIEW_KEY,
            JSON.stringify({ key: viewKeyRef.current, cond: condKeyRef.current, lng: c.lng, lat: c.lat, zoom: map.getZoom() })
          );
        } catch {
          /* ストレージが使えない環境では覚えない */
        }
      };
      map.on("moveend", save);
      map.on("moveend", refreshInView);
      save();
    };
    map.once("style.load", init);
    map.once("load", init);
    if (map.isStyleLoaded()) init();

    // 地図の空いた所を押したらカードを閉じる（札の上の click は札が受ける）
    map.on("click", (e) => {
      const t = e.originalEvent.target as HTMLElement | null;
      if (t?.closest(".mm-pin, .mm-cluster, .mm-group")) return;
      // 札のすぐ外を押した時は、いちばん近い札を選ぶ（点は小さいので、指の太さぶんを地図側で受ける）
      if (markersRef.current?.tapAt(e.point)) return;
      window.dispatchEvent(new Event("soro:map-blank-click"));
    });

    return () => {
      window.clearTimeout(timer);
      markersRef.current?.destroy();
      markersRef.current = null;
      geoRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  // 空いた所のタップ（地図を作り直しても同じ処理を使えるよう、イベントでつなぐ）
  useEffect(() => {
    const onBlank = () => {
      if (panelOpen) closePanel();
    };
    window.addEventListener("soro:map-blank-click", onBlank);
    return () => window.removeEventListener("soro:map-blank-click", onBlank);
  }, [panelOpen, closePanel]);

  // 現在地の一言は5秒で消す
  useEffect(() => {
    if (!geoMsg) return;
    const t = window.setTimeout(() => setGeoMsg(null), 5000);
    return () => window.clearTimeout(t);
  }, [geoMsg]);

  // 選んだピンを、作り直した地図にも映す
  useEffect(() => {
    if (status === "ready") markersRef.current?.setSelected(selected?.slug ?? null);
  }, [status, selected]);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    if (mapRef.current) setMapTheme(mapRef.current, next);
  };
  const locate = () => {
    setGeoMsg(null);
    if (!("geolocation" in navigator)) {
      setGeoMsg("この端末では現在地を使えません");
      return;
    }
    try {
      geoRef.current?.trigger();
    } catch {
      /* 位置が使えない環境では何もしない */
    }
  };
  const retry = () => {
    setStatus("loading");
    setPinsReady(false);
    setReloadKey((k) => k + 1);
  };

  // ── バーの文言 ──────────────────────────────────────────────────────────
  const isWild = typeTab === "wild";
  const f = filters ?? DEFAULT_FILTERS;
  const place = label ?? (isWild ? "野営地" : f.prefecture === "全部" ? "全エリア" : f.prefecture);
  const conds = isWild
    ? []
    : [
        ...FEATURE_FILTER_KEYS.filter((k) => f[k]).map((k) => FILTER_LABEL[k]),
        ...(f.budgetMax !== null ? [`${f.budgetMax.toLocaleString("ja-JP")}円以下`] : []),
      ];
  // 条件は1行に収まる長さにする（長い時は先頭1つ＋「ほか2つ」）。途中で切らさない
  const condText =
    conds.length === 0 ? "" : conds.join("・").length <= 14 ? conds.join("・") : `${conds[0]} ほか${conds.length - 1}つ`;
  // 件数は「全部で何件」を見出しに、地図に出せる数を次の行に（一覧・絞り込みのボタンの件数と同じ数を見出しにする）
  const pinnedText = unpinned > 0 ? `うち位置が分かる${pinned}件を表示` : "";
  const total = camps.length;

  /** カードを下へなでて閉じる（スマホ）。60px 以上で閉じる。中身をスクロールしている時は動かさない */
  const swipeRef = useRef<{ y: number; dy: number; on: boolean } | null>(null);
  const onCardTouchStart = (e: React.TouchEvent) => {
    const card = cardRef.current;
    if (!card || window.matchMedia("(min-width: 768px)").matches) return;
    swipeRef.current = { y: e.touches[0].clientY, dy: 0, on: card.scrollTop <= 0 };
  };
  const onCardTouchMove = (e: React.TouchEvent) => {
    const sw = swipeRef.current;
    const card = cardRef.current;
    if (!sw || !sw.on || !card) return;
    sw.dy = Math.max(e.touches[0].clientY - sw.y, 0);
    card.style.transition = "none";
    card.style.transform = sw.dy > 0 ? `translateY(${sw.dy}px)` : "";
  };
  const onCardTouchEnd = () => {
    const sw = swipeRef.current;
    const card = cardRef.current;
    swipeRef.current = null;
    if (!sw || !card) return;
    card.style.transition = "";
    card.style.transform = "";
    if (sw.on && sw.dy >= 60) closePanel();
  };

  const showAll = () => {
    setNoticeOn(false);
    fitAll(350);
  };
  const listRows = inView.slice(0, LIST_MAX);

  const content = (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="キャンプ場の地図"
      tabIndex={-1}
      className={`mm-root${isDark ? " is-dark" : ""}${panelOpen ? " card-open" : ""}${wide ? " has-list" : ""}`}
    >
      <div ref={containerRef} className="mm-canvas" />

      <header className="mm-bar">
        <button type="button" onClick={closeMap} className="mm-icon-btn mm-back" aria-label="地図を閉じて一覧に戻る">
          <Icon name="back" size={20} />
        </button>
        <div className="mm-bar-text">
          <p className="mm-bar-title">
            {place}・<span style={{ fontVariantNumeric: "tabular-nums" }}>{total}</span>件
          </p>
          {pinnedText && <p className="mm-bar-sub mm-bar-pinned">{pinnedText}</p>}
          {condText && <p className="mm-bar-sub mm-bar-conds">{condText}</p>}
        </div>
        {onOpenFilters && (
          <button type="button" onClick={openFilters} className="mm-filter-btn">
            <Icon name="filter" size={16} />
            絞り込み
          </button>
        )}
      </header>

      {/* 1280px 以上：左に、いま映っている範囲の一覧。押すとそのピンを選ぶ */}
      {wide && (
        <aside className="mm-list" aria-label="地図に映っている施設の一覧">
          <p className="mm-list-head">
            この範囲の<span style={{ fontVariantNumeric: "tabular-nums" }}>{inView.length}</span>件
            {outside > 0 && <span className="mm-list-head-sub">（全{pinned}件）</span>}
          </p>
          {inView.length === 0 ? (
            <p className="mm-list-empty">
              {pinned === 0 ? "地図に出せる施設がありません。" : "この範囲に施設はありません。地図を動かすか、引いてください。"}
            </p>
          ) : (
            <ul className="mm-list-rows">
              {listRows.map((c) => {
                const price = pinPriceLabel(c);
                const on = selected?.slug === c.slug;
                return (
                  <li key={c.slug}>
                    <button
                      type="button"
                      className="mm-list-row"
                      data-slug={c.slug}
                      aria-current={on ? "true" : undefined}
                      onClick={() => openPanel(c)}
                      onPointerEnter={() => markersRef.current?.setHover(c.slug)}
                      onPointerLeave={() => markersRef.current?.setHover(null)}
                      onFocus={() => markersRef.current?.setHover(c.slug)}
                      onBlur={() => markersRef.current?.setHover(null)}
                    >
                      <span className="mm-list-main">
                        <span className="mm-list-name">{c.name}</span>
                        <span className="mm-list-area">{c.area}</span>
                      </span>
                      <span className={price ? "mm-list-price" : "mm-list-price is-none"}>{price ?? "料金 要確認"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {inView.length > LIST_MAX && (
            <p className="mm-list-note">ほか{inView.length - LIST_MAX}件は、地図を寄せると出ます。</p>
          )}
          {unpinned > 0 && <p className="mm-list-note">位置が未確認の{unpinned}件は、一覧ページで見られます。</p>}
        </aside>
      )}

      {/* 条件を変えて戻ったら、結果が画面の外にあった */}
      {noticeOn && outside > 0 && pinsReady && status !== "error" && (
        <button type="button" className="mm-outside" onClick={showAll}>
          画面の外に<span style={{ fontVariantNumeric: "tabular-nums" }}>{outside}</span>件。全体を表示
        </button>
      )}

      {/* 0件：地図の上で言う（無言の地図だけにしない） */}
      {pinned === 0 && status !== "error" && (
        <div className="mm-empty" role="status">
          {total === 0 ? (
            <>
              <p className="mm-empty-title">この条件の施設はありません</p>
              {onResetFilters && (
                <button type="button" className="mm-empty-btn is-dark" onClick={onResetFilters}>
                  条件を戻す
                </button>
              )}
              {onOpenFilters && (
                <button type="button" className={`mm-empty-btn ${onResetFilters ? "is-line" : "is-dark"}`} onClick={openFilters}>
                  条件を変える
                </button>
              )}
              {!onResetFilters && !onOpenFilters && (
                <button type="button" className="mm-empty-btn is-dark" onClick={closeMap}>
                  一覧に戻る
                </button>
              )}
            </>
          ) : (
            <>
              <p className="mm-empty-title">位置が分かる施設がありません</p>
              <p className="mm-empty-sub">{total}件は位置が未確認のため、地図に出せません。</p>
              <button type="button" className="mm-empty-btn is-dark" onClick={closeMap}>
                一覧で見る
              </button>
            </>
          )}
        </div>
      )}

      {/* 右下（親指の届く所）：現在地・夜モード */}
      <div className="mm-fabs">
        <button type="button" className="mm-fab" onClick={locate} aria-label="現在地を表示">
          <Icon name="locate" size={20} />
        </button>
        <button
          type="button"
          className="mm-fab"
          onClick={toggleTheme}
          aria-pressed={isDark}
          aria-label={isDark ? "昼の地図に戻す" : "夜の地図にする"}
        >
          <Icon name={isDark ? "sun" : "moon"} size={20} />
        </button>
      </div>

      {status !== "error" && (status === "loading" || !pinsReady) && (
        <div className="mm-status is-loading" role="status">
          <p>地図を読み込み中…</p>
        </div>
      )}
      {status === "error" && (
        <div className="mm-status is-error" role="alert">
          <p>地図を読み込めませんでした。通信状況を確認してください。</p>
          <button type="button" className="mm-status-btn is-primary" onClick={retry}>
            もう一度読み込む
          </button>
          <button type="button" className="mm-status-btn is-secondary" onClick={closeMap}>
            一覧で見る
          </button>
        </div>
      )}

      {geoMsg && !panelOpen && (
        <p className="mm-toast" role="alert">
          {geoMsg}
        </p>
      )}

      {panelOpen && (selected || group) && (
        <div
          ref={cardRef}
          className="mm-card"
          role="region"
          aria-label={selected ? `${selected.name}の概要` : `この付近の${group?.length ?? 0}件`}
          onTouchStart={onCardTouchStart}
          onTouchMove={onCardTouchMove}
          onTouchEnd={onCardTouchEnd}
          onTouchCancel={onCardTouchEnd}
        >
          <span className="mm-card-grip" aria-hidden="true" />
          {selected ? (
            <CampCardBody
              camp={selected}
              onClose={closePanel}
              groupCount={group && group.length > 1 ? group.length : 0}
              onBackToGroup={() => setSelected(null)}
            />
          ) : (
            <GroupCardBody camps={group ?? []} onPick={openPanel} onClose={closePanel} />
          )}
        </div>
      )}
    </div>
  );

  return createPortal(content, document.body);
}

// ── カードの中身 ──────────────────────────────────────────────────────────

/** ひとり1泊の料金。公式で確かめた値だけ。金額を作らない */
function PriceLine({ camp }: { camp: Campground }) {
  if (isConfirmedFree(camp)) {
    return (
      <p className="mm-card-price">
        <span className="mm-card-price-num">無料</span>
      </p>
    );
  }
  if (camp.priceVerified === true && !isPriceInquiry(camp) && camp.priceMin > 0) {
    const min = camp.priceMin.toLocaleString("ja-JP");
    const range = camp.priceMax > camp.priceMin ? `¥${min}〜${camp.priceMax.toLocaleString("ja-JP")}` : `¥${min}`;
    return (
      <p className="mm-card-price">
        <span className="mm-card-price-label">{camp.type === "wild" ? "協力金 ひとり" : "ひとり1泊"}</span>
        <span className="mm-card-price-num">{range}</span>
      </p>
    );
  }
  return (
    <p className="mm-card-price">
      <span className="mm-card-price-none">{isPriceInquiry(camp) ? "料金 要問合せ" : "料金 要確認"}</span>
    </p>
  );
}

/** ソロ区分と設備を文字で（ソロ区分＋設備3つまで）。公式で確かめた（=== true）ものだけ */
function factsOf(camp: Campground): string[] {
  const of = camp.officialFacts;
  const solo =
    camp.type === "wild"
      ? "野営地"
      : of?.solo?.status === "ソロ専用サイト"
        ? "ソロ専用サイト"
        : of?.solo?.status === "ソロ料金・プラン"
          ? "ソロ料金あり"
          : of?.solo?.status === "ソロ利用可の明記"
            ? "ソロ利用可"
            : null;
  const f = camp.features;
  const feats = [
    f.bath === true && "風呂",
    f.shower === true && "シャワー",
    of?.jikabi?.status === "可" && "直火OK",
    of?.jikabi?.status === "一部可" && "直火 一部OK",
    of?.manager?.status === "24時間常駐" && "管理人 夜も常駐",
    f.firewood === true && "薪",
    f.shop === true && "売店",
    f.carIn === true && "車横付け",
    of?.bike?.status === "可" && "バイク可",
    f.pet === true && "ペット可",
    f.reservation === "不要" && "予約不要",
  ].filter((x): x is string => typeof x === "string");
  return [...(solo ? [solo] : []), ...feats.slice(0, 3)];
}

/** 行く前に知っておくべき例外（公認なし・情報確認中・夜は管理人がいない） */
function warningsOf(camp: Campground): string[] {
  const of = camp.officialFacts;
  return [
    isToleratedWildSite(camp) && "公認なし（黙認されている場所）",
    !hasEvidence(camp) && "情報確認中",
    (of?.manager?.status === "夜間不在" || of?.manager?.status === "日中のみ") && "夜は管理人がいない",
  ].filter((x): x is string => typeof x === "string");
}

const FAV_KEY = "soro-favs";
const FAV_EVENT = "soro-favs-change";

/** 保存（一覧の保存ボタンと同じ保存先・同じ知らせ方） */
function SaveButton({ camp }: { camp: Campground }) {
  const favs = useFavorites();
  const fav = favs.includes(camp.slug);
  const toggle = () => {
    let cur: string[] = [];
    try {
      const v = JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]");
      cur = Array.isArray(v) ? v : [];
    } catch {
      cur = [];
    }
    const next = fav ? cur.filter((s) => s !== camp.slug) : [...cur, camp.slug];
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(next));
    } catch {
      /* ストレージが使えない環境では保存しない */
    }
    window.dispatchEvent(new Event(FAV_EVENT));
    const live = document.getElementById("fav-status");
    if (live) live.textContent = fav ? `${camp.name}を保存から外しました（${next.length}件）` : `${camp.name}を保存しました（${next.length}件）`;
  };
  return (
    <button type="button" onClick={toggle} aria-pressed={fav} aria-label={`${camp.name}を保存`} className="mm-card-save">
      <Icon name={fav ? "bookmarkFilled" : "bookmark"} size={16} />
      {fav ? "保存済み" : "保存"}
    </button>
  );
}

/** 近すぎて1つの丸にまとめたピンの一覧（名前・料金）。行を押すとその施設のカードになる */
function GroupCardBody({ camps, onPick, onClose }: { camps: Campground[]; onPick: (c: Campground) => void; onClose: () => void }) {
  return (
    <>
      <button type="button" onClick={onClose} className="mm-icon-btn mm-card-close" aria-label="カードを閉じる">
        <Icon name="close" size={20} />
      </button>
      <h2 className="font-mincho mm-card-name">この付近の{camps.length}件</h2>
      <p className="mm-card-area mm-group-lead">場所が近いので、1つにまとめています。</p>
      <ul className="mm-group-rows">
        {camps.map((c) => {
          const price = pinPriceLabel(c);
          return (
            <li key={c.slug}>
              <button type="button" className="mm-group-row" data-slug={c.slug} onClick={() => onPick(c)}>
                <span className="mm-group-name">{c.name}</span>
                <span className={price ? "mm-list-price" : "mm-list-price is-none"}>{price ?? "料金 要確認"}</span>
                <Icon name="chevronRight" size={16} />
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function CampCardBody({
  camp,
  onClose,
  groupCount = 0,
  onBackToGroup,
}: {
  camp: Campground;
  onClose: () => void;
  /** 「この付近の3件」から選んだ時の件数（一覧へ戻るリンクを出す） */
  groupCount?: number;
  onBackToGroup?: () => void;
}) {
  const facts = factsOf(camp);
  const warns = warningsOf(camp);
  return (
    <>
      <button type="button" onClick={onClose} className="mm-icon-btn mm-card-close" aria-label="カードを閉じる">
        <Icon name="close" size={20} />
      </button>
      {groupCount > 1 && onBackToGroup && (
        <button type="button" className="mm-card-back" onClick={onBackToGroup}>
          <Icon name="back" size={16} />
          この付近の{groupCount}件
        </button>
      )}
      <p className="mm-card-area">
        {camp.prefecture}・{camp.area}
      </p>
      <h2 className="font-mincho mm-card-name">{camp.name}</h2>
      <PriceLine camp={camp} />
      {facts.length > 0 && <p className="mm-card-facts">{facts.join(" ・ ")}</p>}
      {warns.length > 0 && <p className="mm-card-warn">{warns.join(" ・ ")}</p>}
      <div className="mm-card-actions">
        <Link href={`/camp/${camp.slug}`} className="mm-card-detail">
          詳細を見る
        </Link>
        <SaveButton camp={camp} />
        <a
          href={routeUrl(camp)}
          target="_blank"
          rel="noopener noreferrer"
          className="mm-card-route"
          aria-label={`${camp.name}への経路をGoogleマップで開く（別のタブ）`}
        >
          <Icon name="external" size={16} />
          経路
        </a>
      </div>
    </>
  );
}

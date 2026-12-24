/**
 * 地図モーダルのピン（2026-12-24 リニューアル D3・審査6・8）。
 *
 * - 密集地は MapLibre の cluster でまとめる（件数入りの炭色の丸。押すと寄る）。zoom 12 から個別のピン。
 * - 個別のピンは、公式で確かめた料金（priceVerified の priceMin）がある時だけ「¥2,500」の小さな札。
 *   公式で無料と確かめたものは「無料」。料金未確認・要問合せは点だけ（金額を作らない）。
 * - 選んだピンは ember 地＋白縁3px で大きく。
 *
 * ── なぜ DOM の札にしたか ────────────────────────────────────────────
 * 背景は地理院のラスタタイルだけで、文字を描くための glyphs（フォント配信）を持っていない。
 * symbol レイヤで「¥2,500」を描くには別のフォント配信元が要り、背景の出所を増やすことになる。
 * そこで、まとめる計算だけを GeoJSON ソース（cluster）にさせ、画面に入っている分だけを
 * HTML の札として貼る。札は button なので、キーボードでも選べる。
 * 以前 DOM マーカーで起きていた「たまに反応しない」は、自前の touch ハンドラが MapLibre の
 * パンと競合していたため。ここでは click だけを使い、指が動いた時は選ばない。
 */
import maplibregl from "maplibre-gl";
import type { Map as MlMap, GeoJSONSource, GeoJSONFeature } from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import { hasUsableCoord, hasComparablePrice, isConfirmedFree } from "./camp-core";
import type { Campground } from "./types";

export const CLUSTER_SOURCE = "camp-clusters";
const CLUSTER_PROBE_LAYER = "camp-clusters-probe";
/** この倍率まではまとめる。12 から個別のピン */
export const CLUSTER_MAX_ZOOM = 11;

/** 札に出す料金。公式で確かめた金額だけ。無ければ null（点だけ） */
export function pinPriceLabel(c: Campground): string | null {
  if (isConfirmedFree(c)) return "無料";
  if (hasComparablePrice(c) && c.priceMin > 0) return `¥${c.priceMin.toLocaleString("ja-JP")}`;
  return null;
}

export function toClusterFeatures(camps: Campground[]): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: camps.filter(hasUsableCoord).map((c) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [c.lng, c.lat] },
      properties: { slug: c.slug, name: c.name, label: pinPriceLabel(c) ?? "" },
    })),
  };
}

/** まとめ用のソースと、見えない当たり確認用のレイヤ（ソースはレイヤに使われないと読み込まれない） */
export function addClusterSource(map: MlMap, camps: Campground[]): void {
  if (map.getSource(CLUSTER_SOURCE)) return;
  map.addSource(CLUSTER_SOURCE, {
    type: "geojson",
    data: toClusterFeatures(camps),
    cluster: true,
    clusterRadius: 40,
    clusterMaxZoom: CLUSTER_MAX_ZOOM,
  });
  map.addLayer({
    id: CLUSTER_PROBE_LAYER,
    type: "circle",
    source: CLUSTER_SOURCE,
    paint: { "circle-radius": 1, "circle-opacity": 0, "circle-stroke-width": 0 },
  });
}

type Entry = { marker: maplibregl.Marker; el: HTMLButtonElement; kind: "cluster" | "pin"; slug?: string; lngLat?: [number, number]; price?: number };
type PinProps = { slug: string; name: string; label: string };

/** 札の大きさの見積もり（12px 太字の数字 ≒ 7.5px／字＋左右の余白20px、高さ28px）。重なりの判定に使う */
const labelBox = (label: string) => ({ w: label.length * 7.5 + 22, h: 28 });
/** 札の料金（安い順に優先して札のまま残す）。無料は0 */
const labelPrice = (label: string) => (label === "無料" ? 0 : Number(label.replace(/[^\d]/g, "")) || Number.POSITIVE_INFINITY);

/**
 * 画面内のまとまり・ピンを HTML の札として貼り、動かすたびに差し替える。
 * onPick(slug) はピンを押した時。まとまりは押すと寄るだけ。
 */
export function createPinMarkers(map: MlMap, onPick: (slug: string) => void, camps: Campground[] = []) {
  const live = new Map<string, Entry>();
  let selected: string | null = null;
  /**
   * 選んだピンの位置と札（2026-12-24 審査6・7）。選んだピンがまとまりの中に入っていても（390px で寄りが足りない・
   * 詳細から戻った直後など）、選んだピンだけは別に貼って見えるようにする
   */
  let bySlug = new Map<string, { props: PinProps; lngLat: [number, number] }>();
  const setLookup = (list: Campground[]) => {
    bySlug = new Map(
      toClusterFeatures(list).features.map((f) => [
        String(f.properties?.slug),
        { props: f.properties as PinProps, lngLat: f.geometry.coordinates as [number, number] },
      ])
    );
  };
  setLookup(camps);

  /** 指を動かした（地図をなでた）時は選ばない */
  const guardTap = (el: HTMLElement, onTap: () => void) => {
    let sx = 0;
    let sy = 0;
    el.addEventListener("pointerdown", (e) => {
      sx = e.clientX;
      sy = e.clientY;
    });
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      // キーボード（Enter・Space）の click は座標が 0 になる
      if (e.detail !== 0 && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) return;
      onTap();
    });
  };

  const makeCluster = (f: GeoJSONFeature): Entry => {
    const p = f.properties as { cluster_id: number; point_count: number };
    const n = p.point_count;
    const el = document.createElement("button");
    el.type = "button";
    el.className = `mm-cluster ${n < 10 ? "is-s" : n < 50 ? "is-m" : "is-l"}`;
    el.textContent = String(n);
    el.setAttribute("aria-label", `${n}件のまとまり。押すと寄ります`);
    const coords = (f.geometry as Point).coordinates as [number, number];
    guardTap(el, async () => {
      const src = map.getSource(CLUSTER_SOURCE) as GeoJSONSource | undefined;
      if (!src) return;
      try {
        const z = await src.getClusterExpansionZoom(p.cluster_id);
        map.easeTo({ center: coords, zoom: Math.min(z, 14), duration: 350 });
      } catch {
        map.easeTo({ center: coords, zoom: map.getZoom() + 2, duration: 350 });
      }
    });
    return { marker: new maplibregl.Marker({ element: el }).setLngLat(coords), el, kind: "cluster" };
  };

  const makePin = (p: PinProps, coords: [number, number]): Entry => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = p.label ? "mm-pin has-price" : "mm-pin is-dot";
    if (p.label) {
      const s = document.createElement("span");
      s.textContent = p.label;
      el.appendChild(s);
    }
    el.setAttribute("aria-label", p.label ? `${p.name} ${p.label}` : `${p.name}（料金 要確認）`);
    el.dataset.slug = p.slug;
    guardTap(el, () => onPick(p.slug));
    return {
      marker: new maplibregl.Marker({ element: el }).setLngLat(coords),
      el,
      kind: "pin",
      slug: p.slug,
      lngLat: coords,
      price: p.label ? labelPrice(p.label) : undefined,
    };
  };

  const paintSelected = (e: Entry) => {
    if (e.kind !== "pin") return;
    const on = e.slug === selected;
    e.el.classList.toggle("is-selected", on);
    e.el.setAttribute("aria-pressed", on ? "true" : "false");
    // 選んだ札を他の札より前へ
    e.el.style.zIndex = on ? "3" : e.el.classList.contains("has-price") ? "2" : "1";
  };

  /**
   * 寄った時の料金札の重なりを減らす（2026-12-24 審査6：道志周辺で38ピン中23が重なっていた）。
   * 優先（選んだピン → 安い順）に札を置いていき、もう置いた札と重なる札は点（.is-squeezed）にする。
   * 点にしても押せるし、読み上げの名前と料金はそのまま。倍率か貼った札が変わった時だけ計算し直す
   */
  let lastSig = "";
  const declutter = () => {
    const sig = `${map.getZoom().toFixed(2)}|${live.size}|${selected ?? ""}|${[...live.keys()].join(",")}`;
    if (sig === lastSig) return;
    lastSig = sig;
    const pins = [...live.values()].filter((e) => e.kind === "pin" && e.price !== undefined && e.lngLat);
    pins.sort((a, b) => Number(b.slug === selected) - Number(a.slug === selected) || (a.price ?? 0) - (b.price ?? 0));
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    for (const e of pins) {
      const pt = map.project(e.lngLat!);
      const { w, h } = labelBox(e.el.textContent ?? "");
      const box = { x: pt.x - w / 2, y: pt.y - h / 2, w, h };
      const hit = e.slug !== selected && placed.some((b) => box.x < b.x + b.w + 2 && b.x < box.x + box.w + 2 && box.y < b.y + b.h + 2 && b.y < box.y + box.h + 2);
      e.el.classList.toggle("is-squeezed", hit);
      if (!hit) placed.push(box);
    }
  };

  const update = () => {
    if (!map.getSource(CLUSTER_SOURCE) || !map.isSourceLoaded(CLUSTER_SOURCE)) return;
    const feats = map.querySourceFeatures(CLUSTER_SOURCE);
    const want = new Set<string>();
    for (const f of feats) {
      const props = f.properties as Record<string, unknown>;
      const key = props.cluster ? `c:${props.cluster_id}` : `p:${props.slug}`;
      if (want.has(key)) continue; // タイルの境目で同じものが2回返る
      want.add(key);
      if (live.has(key)) continue;
      const entry = props.cluster
        ? makeCluster(f)
        : makePin(props as unknown as PinProps, (f.geometry as Point).coordinates as [number, number]);
      entry.marker.addTo(map);
      paintSelected(entry);
      live.set(key, entry);
    }
    // 選んだピンがまとまりに入って見えない時は、選んだピンだけ別に貼る（まとまりの上に重ねる）
    if (selected && !want.has(`p:${selected}`) && bySlug.has(selected)) {
      const key = `s:${selected}`;
      want.add(key);
      if (!live.has(key)) {
        const { props, lngLat } = bySlug.get(selected)!;
        const entry = makePin(props, lngLat);
        entry.el.classList.add("is-floating");
        entry.marker.addTo(map);
        paintSelected(entry);
        live.set(key, entry);
      }
    }
    for (const [key, e] of live) {
      if (!want.has(key)) {
        e.marker.remove();
        live.delete(key);
      }
    }
    declutter();
  };

  map.on("render", update);

  return {
    update,
    setSelected(slug: string | null) {
      selected = slug;
      for (const e of live.values()) paintSelected(e);
      update();
    },
    setData(camps: Campground[]) {
      setLookup(camps);
      // まとまりの番号はデータごとに振り直されるので、貼った札は全部捨てる
      for (const e of live.values()) e.marker.remove();
      live.clear();
      const src = map.getSource(CLUSTER_SOURCE) as GeoJSONSource | undefined;
      src?.setData(toClusterFeatures(camps));
    },
    destroy() {
      map.off("render", update);
      for (const e of live.values()) e.marker.remove();
      live.clear();
    },
  };
}

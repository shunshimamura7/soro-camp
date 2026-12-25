/**
 * 地図モーダルのピン（2026-12-24 リニューアル D3・審査6・8）。
 *
 * - 密集地は MapLibre の cluster でまとめる（件数入りの炭色の丸。押すと寄る）。zoom 12 から個別のピン。
 * - 個別のピンは、公式で確かめた料金（priceVerified の priceMin）がある時だけ「¥2,500」の小さな札。
 *   公式で無料と確かめたものは「無料」。料金未確認・要問合せは点だけ（金額を作らない）。
 * - 選んだピンは ember 地＋白縁3px で大きく。
 * - まとまりを押すと、中身が全部入る範囲まで寄る（2026-12-25 審査6：43件の丸を押しても zoom 7.98→8.00 だった）。
 * - 札どうし・点どうしは重ねない（2026-12-25 審査6：中心を押すと別の施設になるピンが 390px で16中6）。
 *   近すぎるピンは「3件」の丸にまとめ、押すと名前の一覧から選ぶ。押した位置にいちばん近い札を選ぶ（tapAt）。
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

type Kind = "cluster" | "pin" | "group";
type Entry = {
  marker: maplibregl.Marker;
  el: HTMLButtonElement;
  kind: Kind;
  slug?: string;
  /** 「3件」の丸の中身 */
  slugs?: string[];
  lngLat: [number, number];
  price?: number;
  /** 料金札の実寸（貼った直後に1度だけ測る） */
  labelW?: number;
  /** いま画面に出ている大きさ（押した位置の判定に使う） */
  bw: number;
  bh: number;
  /** 「3件」の丸に入って隠れている */
  hidden?: boolean;
  tap: () => void;
};
type PinProps = { slug: string; name: string; label: string };
type Box = { x: number; y: number; w: number; h: number };

/** 札の料金（安い順に優先して札のまま残す）。無料は0 */
const labelPrice = (label: string) => (label === "無料" ? 0 : Number(label.replace(/[^\d]/g, "")) || Number.POSITIVE_INFINITY);

/** 点の大きさ（見た目と当たりを同じにする。指の太さぶんは tapAt が「いちばん近い札」で受ける） */
const DOT = 18;
const DOT_SELECTED = 28;
/** ピンの中心どうしがこれより近ければ「N件」の丸にまとめる */
const GROUP_DIST = 24;
/** 「N件」の丸（32px）と他の札の中心の間 */
const GROUP_DIST_WIDE = 32;
/** 札と札の間に空けるすき間 */
const GAP = 2;
/** 札の外側でも、この距離までなら押したことにする（18px の点で 18+16×2＝50px の当たり） */
export const TAP_SLOP = 16;
/** まとまりを押した時に寄る上限・最低限寄る量 */
const CLUSTER_ZOOM_MAX = 14;
export const CLUSTER_ZOOM_MIN_STEP = 1.5;

const hits = (a: Box, b: Box) => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;
const boxAt = (cx: number, cy: number, w: number, h: number): Box => ({ x: cx - w / 2, y: cy - h / 2, w, h });

export type PinMarkers = ReturnType<typeof createPinMarkers>;

/**
 * 画面内のまとまり・ピンを HTML の札として貼り、動かすたびに差し替える。
 * onPick(slug) はピンを押した時。onPickGroup(slugs) は近すぎて1つにまとめた「N件」を押した時。
 * まとまり（遠くから見た時の件数の丸）は押すと寄るだけ。
 */
export function createPinMarkers(
  map: MlMap,
  onPick: (slug: string) => void,
  camps: Campground[] = [],
  onPickGroup: (slugs: string[]) => void = (slugs) => onPick(slugs[0])
) {
  const live = new Map<string, Entry>();
  /** 近すぎるピンをまとめた「N件」の丸。倍率が変わるたびに作り直す */
  const groups = new Map<string, Entry>();
  let selected: string | null = null;
  let hover: string | null = null;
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

  /** 押した位置（地図の左上から）にいちばん近い札を選ぶ。札の外でも TAP_SLOP までは拾う。選べたら true */
  const tapAt = (pt: { x: number; y: number }, slop = TAP_SLOP): boolean => {
    let best: Entry | null = null;
    let bestD = Infinity;
    let bestC = Infinity;
    for (const e of [...live.values(), ...groups.values()]) {
      if (e.hidden) continue;
      const c = map.project(e.lngLat);
      const dx = Math.max(Math.abs(pt.x - c.x) - e.bw / 2, 0);
      const dy = Math.max(Math.abs(pt.y - c.y) - e.bh / 2, 0);
      const d = Math.hypot(dx, dy);
      if (d > slop) continue;
      const dc = Math.hypot(pt.x - c.x, pt.y - c.y);
      if (d < bestD || (d === bestD && dc < bestC)) {
        best = e;
        bestD = d;
        bestC = dc;
      }
    }
    if (!best) return false;
    best.tap();
    return true;
  };

  /** 指を動かした（地図をなでた）時は選ばない。押した位置にいちばん近い札を選ぶ（札の端が隣と接している時のため） */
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
      if (e.detail === 0) {
        onTap();
        return;
      }
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8) return;
      const r = map.getContainer().getBoundingClientRect();
      if (!tapAt({ x: e.clientX - r.left, y: e.clientY - r.top }, 0)) onTap();
    });
  };

  /**
   * まとまりを押したら、中身が全部入る範囲へ寄る。
   * getClusterExpansionZoom は「まとまりが2つに割れる最初の倍率」なので、ほとんど動かないことがあった（7.98→8.00）。
   * 中身の座標の範囲に合わせ、それでも寄りが小さい時は最低 CLUSTER_ZOOM_MIN_STEP 段は寄る
   */
  const zoomToCluster = async (clusterId: number, coords: [number, number]) => {
    const src = map.getSource(CLUSTER_SOURCE) as GeoJSONSource | undefined;
    const cur = map.getZoom();
    const floor = Math.min(cur + CLUSTER_ZOOM_MIN_STEP, CLUSTER_ZOOM_MAX);
    if (!src) return;
    try {
      const leaves = await src.getClusterLeaves(clusterId, Infinity, 0);
      const pts = leaves.map((l) => (l.geometry as Point).coordinates as [number, number]);
      if (pts.length === 0) throw new Error("empty");
      const lngs = pts.map((p) => p[0]);
      const lats = pts.map((p) => p[1]);
      const cam = map.cameraForBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: { top: 40, bottom: 40, left: 56, right: 56 }, maxZoom: CLUSTER_ZOOM_MAX }
      );
      const fit = typeof cam?.zoom === "number" ? cam.zoom : floor;
      map.easeTo({
        center: cam?.center ?? coords,
        zoom: Math.min(Math.max(fit, floor), CLUSTER_ZOOM_MAX),
        duration: 350,
      });
    } catch {
      map.easeTo({ center: coords, zoom: Math.min(cur + 2, CLUSTER_ZOOM_MAX), duration: 350 });
    }
  };

  const makeCluster = (f: GeoJSONFeature): Entry => {
    const p = f.properties as { cluster_id: number; point_count: number };
    const n = p.point_count;
    const el = document.createElement("button");
    el.type = "button";
    el.className = `mm-cluster ${n < 10 ? "is-s" : n < 50 ? "is-m" : "is-l"}`;
    el.textContent = String(n);
    el.setAttribute("aria-label", `${n}件のまとまり。押すと、この${n}件が入る所まで寄ります`);
    const coords = (f.geometry as Point).coordinates as [number, number];
    const size = n < 10 ? 36 : n < 50 ? 44 : 48;
    const tap = () => void zoomToCluster(p.cluster_id, coords);
    guardTap(el, tap);
    return { marker: new maplibregl.Marker({ element: el }).setLngLat(coords), el, kind: "cluster", lngLat: coords, bw: size, bh: size, tap };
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
    const tap = () => onPick(p.slug);
    guardTap(el, tap);
    return {
      marker: new maplibregl.Marker({ element: el }).setLngLat(coords),
      el,
      kind: "pin",
      slug: p.slug,
      lngLat: coords,
      price: p.label ? labelPrice(p.label) : undefined,
      bw: DOT,
      bh: DOT,
      tap,
    };
  };

  /** 近すぎるピンをまとめた丸。押すと名前の一覧から選ぶ */
  const makeGroup = (members: Entry[]): Entry => {
    const slugs = members.map((m) => m.slug!);
    const el = document.createElement("button");
    el.type = "button";
    el.className = "mm-group";
    el.textContent = `${slugs.length}件`;
    el.dataset.slugs = slugs.join(",");
    const names = slugs.map((s) => bySlug.get(s)?.props.name ?? "").filter(Boolean);
    el.setAttribute("aria-label", `この付近の${slugs.length}件（${names.join("、")}）。押すと一覧から選べます`);
    const lngLat: [number, number] = [
      members.reduce((a, m) => a + m.lngLat[0], 0) / members.length,
      members.reduce((a, m) => a + m.lngLat[1], 0) / members.length,
    ];
    const tap = () => onPickGroup(slugs);
    guardTap(el, tap);
    const w = slugs.length < 10 ? 32 : 40;
    return { marker: new maplibregl.Marker({ element: el }).setLngLat(lngLat), el, kind: "group", slugs, lngLat, bw: w, bh: 32, tap };
  };

  const paintSelected = (e: Entry) => {
    if (e.kind === "cluster") return;
    const on = e.kind === "pin" ? e.slug === selected : !!selected && e.slugs!.includes(selected);
    const hov = e.kind === "pin" ? e.slug === hover : !!hover && e.slugs!.includes(hover);
    e.el.classList.toggle("is-selected", on);
    e.el.classList.toggle("is-hover", hov && !on);
    e.el.setAttribute("aria-pressed", on ? "true" : "false");
    // 選んだ札を他の札より前へ。点にした札は、料金の札の下
    e.el.style.zIndex = on ? "3" : e.kind === "pin" && e.el.classList.contains("has-price") && !e.el.classList.contains("is-squeezed") ? "2" : "1";
  };

  /**
   * 札を重ねない（2026-12-25 審査6）。
   * 1. 中心が近すぎるピン（24px 未満）は「N件」の丸1つにまとめる
   * 2. 残ったピンは、選んだピン → 安い順に料金の札を置く。ほかの札・点・丸・まとまりに少しでもかかる札は点にする
   * 点（18px）どうしは 24px 以上離れているので重ならない。どの札も、中心を押せば必ずその施設になる。
   * 倍率か貼った札が変わった時だけ計算し直す（回転しないので、動かすだけなら並びは変わらない）
   */
  let lastSig = "";
  const declutter = () => {
    const sig = `${map.getZoom().toFixed(2)}|${selected ?? ""}|${[...live.keys()].join(",")}`;
    if (sig === lastSig) return;
    lastSig = sig;

    const pins = [...live.entries()].filter(([, e]) => e.kind === "pin");
    // 料金札の実寸を1度だけ測る（点にする前に）
    for (const [, e] of pins) {
      if (e.price !== undefined && e.labelW === undefined) {
        e.el.classList.remove("is-squeezed", "is-selected");
        e.labelW = e.el.offsetWidth || (e.el.textContent ?? "").length * 7.5 + 22;
      }
    }
    const pos = new Map<Entry, { x: number; y: number }>();
    for (const [, e] of pins) pos.set(e, map.project(e.lngLat));

    // 1. 近すぎるピンをまとめる（まとまりの上に別に貼った「選んだピン」は対象外）
    type Node = { x: number; y: number; members: Entry[] };
    let nodes: Node[] = pins.filter(([k]) => !k.startsWith("s:")).map(([, e]) => ({ ...pos.get(e)!, members: [e] }));
    for (let merged = true; merged; ) {
      merged = false;
      outer: for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          const thr = a.members.length > 1 || b.members.length > 1 ? GROUP_DIST_WIDE : GROUP_DIST;
          if (Math.hypot(a.x - b.x, a.y - b.y) >= thr) continue;
          const members = [...a.members, ...b.members];
          nodes[i] = {
            x: members.reduce((s, m) => s + pos.get(m)!.x, 0) / members.length,
            y: members.reduce((s, m) => s + pos.get(m)!.y, 0) / members.length,
            members,
          };
          nodes = nodes.filter((_, k) => k !== j);
          merged = true;
          break outer;
        }
      }
    }
    const wantGroups = new Set<string>();
    const fixed: Box[] = [];
    for (const [, e] of live) {
      if (e.kind !== "cluster") continue;
      const c = map.project(e.lngLat);
      fixed.push(boxAt(c.x, c.y, e.bw, e.bh));
    }
    for (const [, e] of pins) e.hidden = false;
    for (const n of nodes) {
      if (n.members.length < 2) continue;
      const slugs = n.members.map((m) => m.slug!).sort();
      const key = `g:${slugs.join("|")}`;
      wantGroups.add(key);
      let g = groups.get(key);
      if (!g) {
        g = makeGroup([...n.members].sort((a, b) => (a.slug! < b.slug! ? -1 : 1)));
        g.marker.addTo(map);
        groups.set(key, g);
      }
      paintSelected(g);
      for (const m of n.members) m.hidden = true;
      fixed.push(boxAt(n.x, n.y, g.bw, g.bh));
    }
    for (const [key, g] of groups) {
      if (!wantGroups.has(key)) {
        g.marker.remove();
        groups.delete(key);
      }
    }
    for (const [, e] of pins) e.el.classList.toggle("is-grouped", e.hidden === true);

    // 2. 料金の札を置く
    const singles = pins.map(([, e]) => e).filter((e) => !e.hidden);
    const dotSize = (e: Entry) => (e.slug === selected ? DOT_SELECTED : DOT);
    const dotOf = (e: Entry) => boxAt(pos.get(e)!.x, pos.get(e)!.y, dotSize(e), dotSize(e));
    singles.sort(
      (a, b) =>
        Number(b.slug === selected) - Number(a.slug === selected) ||
        (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY)
    );
    const placed: Box[] = [];
    for (const e of singles) {
      const on = e.slug === selected;
      const dot = dotSize(e);
      let asLabel = false;
      let box = boxAt(pos.get(e)!.x, pos.get(e)!.y, dot, dot);
      if (e.price !== undefined && e.labelW !== undefined) {
        const label = boxAt(pos.get(e)!.x, pos.get(e)!.y, on ? e.labelW + 14 : e.labelW, on ? 34 : 28);
        // まとまりの上に別に貼った「選んだピン」は、いつも札のまま（まとまりの丸に重ねて見せる）
        asLabel =
          e.el.classList.contains("is-floating") ||
          !fixed.some((b) => hits(label, b)) &&
          !placed.some((b) => hits(label, b)) &&
          !singles.some((o) => o !== e && hits(label, dotOf(o)));
        if (asLabel) box = label;
      }
      if (e.price !== undefined) e.el.classList.toggle("is-squeezed", !asLabel);
      e.bw = box.w;
      e.bh = box.h;
      if (asLabel) placed.push(box);
      paintSelected(e);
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

  const clearGroups = () => {
    for (const g of groups.values()) g.marker.remove();
    groups.clear();
    lastSig = "";
  };

  return {
    update,
    tapAt,
    setSelected(slug: string | null) {
      selected = slug;
      for (const e of live.values()) paintSelected(e);
      for (const g of groups.values()) paintSelected(g);
      update();
    },
    /** PC の一覧で行にカーソルを置いた時、そのピンを目立たせる */
    setHover(slug: string | null) {
      hover = slug;
      for (const e of live.values()) paintSelected(e);
      for (const g of groups.values()) paintSelected(g);
    },
    setData(camps: Campground[]) {
      setLookup(camps);
      // まとまりの番号はデータごとに振り直されるので、貼った札は全部捨てる
      for (const e of live.values()) e.marker.remove();
      live.clear();
      clearGroups();
      const src = map.getSource(CLUSTER_SOURCE) as GeoJSONSource | undefined;
      src?.setData(toClusterFeatures(camps));
    },
    destroy() {
      map.off("render", update);
      for (const e of live.values()) e.marker.remove();
      live.clear();
      clearGroups();
    },
  };
}

"use client";

import Link from "next/link";
import Icon from "@/components/Icon";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  countMatching,
  hasComparablePrice,
  hasActiveConditions,
  DEFAULT_FILTERS,
  BUDGET_LIMIT,
  BUDGET_STEP,
  queryTerms,
} from "@/lib/camp-core";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { useOverlayHistory, overlaysInHistory } from "@/lib/useOverlayHistory";
import type { FeatureFilterKey, Filters, SortKey } from "@/lib/camp-core";
import type { Campground } from "@/lib/types";

type Props = {
  filters: Filters;
  sort: SortKey;
  onFiltersChange: (f: Filters) => void;
  onSortChange: (s: SortKey) => void;
  total: number;
  /**
   * 件数を数える母集団。種別タブと「情報確認中も表示」を適用したあと、
   * こだわり条件を適用する前の一覧を渡す。
   * ピルの数字と押した結果を一致させるため、表示中の一覧と同じ母集団を使うこと。
   */
  camps: Campground[];
  onMapOpen?: () => void;
  /**
   * 種類（キャンプ場／野営地）。2026-12-17 にトップのタブをやめ、絞り込みの中で選ぶようにした
   * （しゅん「タブは全部絞込みで選択可能にして」）。野営地のときは県・予算・設備を出さない
   */
  typeTab: "campground" | "wild";
  onTypeTabChange: (t: "campground" | "wild") => void;
  typeCounts: { campground: number; wild: number };
  /** 保存した件数。1件以上のときだけバーの右に「しおり N」を出し、/saved へ飛ぶ */
  savedCount?: number;
  /** 「◯件を表示」を押したとき（トップは押すまで一覧を出さない） */
  onApply?: () => void;
  /** 一覧を出す前（トップ）はバーも出さない。トップの「どこでキャンプする？」から開く */
  hideBar?: boolean;
  /** 「◯件を表示」で一覧の頭まで飛ぶか（トップは /search へ移るので飛ばない） */
  jumpOnApply?: boolean;
  /** 「◯件を表示」でシートを閉じるか（トップは閉じずに一覧ページへ移る。閉じると一瞬トップが見える） */
  closeOnApply?: boolean;
  /**
   * 地図の「絞り込み」から開いたか（2026-12-24 審査3・6）。true の間は決定ボタンが「地図で◯件を見る」になり、
   * 決定・×・戻るで閉じたら onMapReturn を呼んで地図に戻る。PC のパネルにも同じボタンを出す
   */
  mapReturn?: boolean;
  onMapReturn?: () => void;
};

/** 掲載している4県。データを画面側の JS に入れないため固定で持つ（2026-11-05）。県を増やしたらここも足す */
const PREFECTURES: string[] = ["全部", "神奈川", "静岡", "山梨", "千葉", "東京"];


type FeatureFilter = { key: FeatureFilterKey; label: string };

/**
 * こだわり条件のグループ。**2026-10-06 に「もっと条件」の開閉をやめた。**
 *
 * 以前は該当件数の多寡で「常に見える5つ」と「畳む5つ」に分けていたが、
 * **畳まれた側に何があるかが利用者に見えない。**「釣りができる」を探している人は
 * 「もっと条件」を開くまで、その条件の存在自体を知らない。
 *
 * 代わりに**意味でグループ分けして全部出す。**幅360pxでも2列グリッドに収まる。
 * 件数が0の条件は押せない見た目のまま残すので、「無い」ことも分かる。
 */
type FeatureGroup = { title: string; items: FeatureFilter[] };

const FEATURE_GROUPS: FeatureGroup[] = [
  /**
   * よく使う6つを一番上に（2026-12-24 審査3：ソロ・直火・バイクがシートの一番下で、最初の画面には風呂・トイレしか見えなかった）。
   * ラベルは切れない短さにする（以前は「通年営業（冬も）」「ソロ専用サイト・ソロ料金」など6個が「…」で切れていた）。
   * 定義は見出しの横の注記に書く
   */
  {
    title: "よく使う",
    items: [
      { key: "bath",     label: "風呂あり" },
      { key: "soloSite", label: "ソロ用あり" },
      { key: "jikabiOk", label: "直火OK" },
      { key: "firewood", label: "薪を買える" },
      { key: "yearRound", label: "通年営業" },
      { key: "bikeOk",   label: "バイク可" },
    ],
  },
  {
    title: "設備",
    items: [
      { key: "shower",        label: "シャワー" },
      { key: "westernToilet", label: "洋式トイレ" },
      { key: "warmToilet",    label: "温水洗浄トイレ" },
    ],
  },
  {
    title: "買える",
    items: [
      { key: "shop",     label: "売店あり" },
    ],
  },
  {
    title: "料金",
    items: [
      { key: "priceChecked",  label: "料金確認済み" },
    ],
  },
  {
    title: "その他",
    items: [
      { key: "pet",           label: "ペット可" },
      { key: "carIn",         label: "車横付け" },
      { key: "wifi",          label: "Wi-Fi" },
      { key: "noReservation", label: "予約不要" },
      { key: "fishing",       label: "釣り可" },
      /**
       * `bath`（場内の入浴施設）とは別の条件。
       * 「近くに温泉がある」を風呂ありに混ぜると、**場内に風呂が無い施設が
       * 風呂ありで出てくる。**判定は `lib/camp.ts` の `FEATURE_PREDICATES` に1か所だけ。
       */
      { key: "nearbyOnsen",   label: "温泉15分以内" },
    ],
  },
  {
    title: "公式ページに書いてある",
    items: [
      { key: "managerNight", label: "夜も管理人" },
      { key: "womenOnly",    label: "女性専用あり" },
      { key: "nightSafe",    label: "夜も安心" },
    ],
  },
];

/** PC の6列格子でグループが占める幅と、その中の列数（Tailwind は文字列のまま書く必要がある） */
const LG_SPAN: Record<number, string> = { 1: "lg:col-span-1", 2: "lg:col-span-2", 3: "lg:col-span-3", 6: "lg:col-span-6" };
const LG_COLS: Record<number, string> = { 1: "lg:grid-cols-1", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 6: "lg:grid-cols-6" };

/** 見出しの横の注記（短いラベルの正式な意味） */
const GROUP_NOTES: Record<string, string> = {
  よく使う: "ソロ用・直火・バイクは公式に書いてある施設だけ。通年＝冬も営業",
  設備: "件数は公式で「あり」と確認できた施設だけ",
  公式ページに書いてある: "夜も安心＝夜も管理人がいる・夜は門を閉める・女性専用のどれか。書いていない施設は「不可」ではありません",
};

/* 見出し・項目の絵文字は 2026-12-24 にやめた（端末ごとに色と形が変わり、🚽 が2つ並ぶなど区別にも使えなかった。審査2）。項目は文字だけ */

/** 「選択中」のチップと「すべて解除」で使う、全条件の平坦なリスト */
const ALL_FEATURES: FeatureFilter[] = FEATURE_GROUPS.flatMap((g) => g.items);
/** 条件の表示名（0件のときの「◯◯ を外す」で一覧側も使う） */
export const FEATURE_LABELS = Object.fromEntries(ALL_FEATURES.map((f) => [f.key, f.label])) as Partial<Record<FeatureFilterKey, string>>;

/**
 * ── 背景（2026-10-30）────────────────────────────────────────────────
 * 貼りつきバーとボトムシートの背景は**完全不透明の炭**。
 * 以前は `bg-white/95 backdrop-blur` で、下のカードの文字が透けて読みにくかった。
 * `/95` のような透過・`backdrop-blur`・`opacity-*`・rgba を**ここに足さない**
 * （scripts/test-filters.js が BAR_BG / SHEET_BG / PANEL_BG を検査して落とす）。
 */
const BAR_BG = "bg-[#f5f0e6]";
const SHEET_BG = "bg-[#fffcf5]";
const PANEL_BG = "bg-[#fffcf5]";

/**
 * 色（炭の上での読みやすさを実測して決めた。WCAG AA 4.5:1 以上）
 *   2026-12-17 デザインE（生成り×墨）に変更。旧：炭 #0e0d0b に ember #e8611f
 *   本文        #24201b on #fffcf5（シート）/ #f5f0e6（バー）
 *   件数        #6a6156 on #fffcf5（未選択）/ #fffcf5 on #24201b（選択中）/ #776d61 on #f5f0e6（0件）
 * 選択中のピルは ember 地に**炭の文字**。白文字だと 3.9:1 で AA を割る。
 */
const pillBase =
  "inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full text-[14px] font-medium border transition-colors duration-150 shrink-0 whitespace-nowrap";
const cellBase =
  "w-full inline-flex items-center justify-start gap-1.5 min-h-[44px] px-3 rounded-xl " +
  "text-[14px] font-medium border transition-colors duration-150 text-left";
// 選んでも文字の太さは変えない（太くすると幅が変わり、折り返して段がずれる。2026-12-17）
const pillActive = "bg-[#24201b] text-[#fffcf5] border-[#24201b]";
const pillInactive = "bg-[#fffcf5] text-[#24201b] border-[#e2d9c8] hover:border-[#24201b]";
/** バーの下の「選択中」チップ（明るい地）。押すとその条件だけ外れる */
const chipBase =
  "inline-flex items-center gap-1 min-h-[44px] px-4 rounded-full bg-[#1c1915] text-white text-[14px] font-bold";
/**
 * 予算の目安（2026-12-25 審査3）。スライダーは500円刻みで、3,000円にするのに右端から14段かかっていた。
 * 押すとスライダーも同じ額に動く。金額はスライダーの刻みに乗る値だけ（新しい料金は作らない）
 */
const BUDGET_PRESETS: { value: number | null; label: string }[] = [
  { value: 2000, label: "〜2,000円" },
  { value: 3000, label: "〜3,000円" },
  { value: 5000, label: "〜5,000円" },
  { value: null, label: "上限なし" },
];
/** 予算の表示。0円は「無料のみ」（「〜0円」とは書かない） */
export function budgetText(v: number | null): string {
  return v === null ? "上限なし" : v === 0 ? "無料のみ" : `〜${v.toLocaleString()}円`;
}

/** 押しても0件になる条件。消さずに、押せない状態で件数だけ見せる。 */
const pillEmpty = "bg-[#f5f0e6] text-[#776d61] border-[#ece4d5] cursor-not-allowed";

/**
 * 件数。**ラベルのすぐ横**に、本文と同じ大きさ・読める濃さで出す。
 * 以前は右端に寄せた11pxの薄いグレー（#9a8e84 on 白 ≒ 3.2:1）で、読めなかった。
 */
function Count({ n, selected, disabled }: { n: number; selected: boolean; disabled?: boolean }) {
  return (
    <span
      data-count
      className={`shrink-0 whitespace-nowrap tabular-nums font-normal ${
        selected ? "text-[#fffcf5]" : disabled ? "text-[#776d61]" : "text-[#6a6156]"
      }`}
    >
      {n}件
    </span>
  );
}

/** md（768px）以上か。SSR では false（＝スマホ扱い）で出し、マウント後に合わせる */
function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return desktop;
}

export default function FilterBar({
  filters: rawFilters,
  onFiltersChange,
  total,
  typeTab,
  onTypeTabChange,
  typeCounts,
  onMapOpen,
  savedCount = 0,
  onApply,
  hideBar = false,
  jumpOnApply = true,
  closeOnApply = true,
  mapReturn = false,
  onMapReturn,
  camps,
}: Props) {
  const isWild = typeTab === "wild";
  // 野営地では条件を使わない（一覧側も同じ）。選択中の表示・件数バッジも出さない
  const filters = isWild ? DEFAULT_FILTERS : rawFilters;
  const isDesktop = useIsDesktop();
  /**
   * PC：バーの下のパネル。**既定は閉じる**（2026-11-05 審査2回目：開いたままだと最初のカードが
   * 1,600px 下になり、一覧が1画面目に出なかった。審査員5・10）。sticky にはしない
   */
  const [panelOpen, setPanelOpen] = useState(false);
  /** スマホ：下から出るシート */
  const [sheetOpen, setSheetOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  /**
   * 「◯件を表示」で閉じたら、一覧の頭（細いバーの位置）まで飛ぶ（2026-12-17 しゅん「反映押しても、その画面に行かない。イライラする」）。
   * バーは sticky なので位置が測れない。バーの直前に置いた高さ0の印で測る
   */
  const listAnchorRef = useRef<HTMLDivElement>(null);
  const jumpToListRef = useRef(false);
  /** トップで押したあと、一覧ページに切り替わるまでの間（押せたことを見せる） */
  const [applying, setApplying] = useState(false);
  const onApplyRef = useRef(onApply);
  useEffect(() => {
    onApplyRef.current = onApply;
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const mapReturnRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    mapReturnRef.current = mapReturn && onMapReturn ? onMapReturn : null;
  });

  const set = <K extends keyof Filters>(key: K, val: Filters[K]) =>
    onFiltersChange({ ...filters, [key]: val });

  /**
   * 名前・地名の検索欄（2026-12-25 審査3）。入力欄の文字はここで持ち、条件（filters.q）へは打つたびに渡す。
   * 条件の更新は一覧の描き直しを待つ（startTransition）ので、入力欄を条件に直結すると日本語の変換中に文字が飛ぶ。
   * 外から条件が変わったとき（「すべて解除」・チップの×・URL の復元）だけ、入力欄を合わせ直す
   */
  const [qText, setQText] = useState(filters.q);
  const qSentRef = useRef(filters.q);
  useEffect(() => {
    if (filters.q === qSentRef.current) return;
    qSentRef.current = filters.q;
    setQText(filters.q);
  }, [filters.q]);
  const onQuery = (v: string) => {
    setQText(v);
    qSentRef.current = v;
    onFiltersChange({ ...filters, q: v });
  };
  const hasQuery = queryTerms(filters.q).length > 0;
  /**
   * 予算のスライダーの上から指でシートを送ったとき、額が変わらないようにする（2026-12-25）。
   * スライダーは触れた瞬間にその位置の額になるので、シートを送るつもりの縦なでで予算が勝手に入っていた。
   * 指が縦に動いたら触れる前の額へ戻し、その指を離すまで変更を受けない（横に動かせば今までどおり動く）
   */
  const sliderTouchRef = useRef<{ x: number; y: number; start: number | null; vertical: boolean | null } | null>(null);
  const toggleFeature = (key: FeatureFilterKey) =>
    onFiltersChange({ ...filters, [key]: !filters[key] });
  const reset = () => onFiltersChange(DEFAULT_FILTERS);

  /**
   * ピルに出す件数。**押した後にどうなるか**を数える。
   * 選択中のピルは条件がそのままなので、いまの結果件数と一致する。
   */
  const countWith = (patch: Partial<Filters>) => countMatching(camps, filters, patch);
  /** シートの「◯件を表示」。一覧と同じ判定（countMatching）を通す */
  const resultCount = countMatching(camps, filters);

  const hasConditions = hasActiveConditions(filters);
  const selectedFeatures = ALL_FEATURES.filter(({ key }) => filters[key]);
  const activeConditionCount =
    selectedFeatures.length +
    (filters.prefecture !== DEFAULT_FILTERS.prefecture ? 1 : 0) +
    (filters.budgetMax !== null ? 1 : 0) +
    (hasQuery ? 1 : 0);

  // PC 幅ではシートを出さない（PC はパネルで見せる）。幅が変わったらシートは消え、ロックも外れる
  const showSheet = sheetOpen && !isDesktop;

  /** 戻るで閉じたとき（履歴はもう戻っている） */
  const closeSheetByBack = useCallback(() => {
    setSheetOpen(false);
    const back = mapReturnRef.current;
    // 地図から開いたときは、閉じたら地図に戻る（決定・×・背景・Esc・戻る のどれでも）
    if (back) back();
    else triggerRef.current?.focus({ preventScroll: true });
  }, []);
  /**
   * 端末・ブラウザの「戻る」でシートだけ閉じる（2026-12-24 審査3・7。以前はページごと前へ戻っていた）。
   * 進むでこの履歴に戻ってきたら開き直す
   */
  const sheetHistory = useOverlayHistory("filter", showSheet, closeSheetByBack, () => setSheetOpen(true));
  const releaseSheet = sheetHistory.release;
  /** ×・背景・Esc・「◯件を表示」で閉じるとき。積んだ履歴も消す（あとで戻るを2回押さないと離れない、を防ぐ） */
  const closeSheet = useCallback(() => {
    releaseSheet();
    closeSheetByBack();
  }, [releaseSheet, closeSheetByBack]);
  /** 詳細などから戻ってきたら、開いていたシートを開き直す（履歴はもう積んである） */
  useEffect(() => {
    if (overlaysInHistory().includes("filter") && !window.matchMedia("(min-width: 768px)").matches) setSheetOpen(true);
  }, []);
  // シート表示中は Tab をシートの中で循環させる（背景のカードへ抜けていた。審査員6）
  useFocusTrap(sheetRef, showSheet);

  /**
   * シートを開いている間は**背面をスクロールさせない。**
   *
   * `overflow: hidden` だけでは足りない。Android Chrome 相当の環境で、暗幕を指で
   * 下になでるとページが 350px → 0 まで動いた（2026-10-30 に Playwright で実測）。
   * body を `position: fixed` で今の位置に固定し、閉じたら同じ位置へ戻す。
   */
  useEffect(() => {
    if (!showSheet) return;
    const html = document.documentElement;
    const body = document.body;
    const y = window.scrollY;
    const prev = {
      htmlOverflow: html.style.overflow,
      htmlBehavior: html.style.scrollBehavior,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${y}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet();
    };
    window.addEventListener("keydown", onKey);
    sheetRef.current?.focus({ preventScroll: true });
    return () => {
      html.style.overflow = prev.htmlOverflow;
      body.style.overflow = prev.overflow;
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.left = prev.left;
      body.style.right = prev.right;
      body.style.width = prev.width;
      // globals.css の scroll-behavior: smooth で戻る様子が見えないよう、一瞬だけ切る
      html.style.scrollBehavior = "auto";
      window.scrollTo(0, y);
      if (jumpToListRef.current) {
        jumpToListRef.current = false;
        const a = listAnchorRef.current;
        if (a) window.scrollTo(0, a.getBoundingClientRect().top + window.scrollY);
      }
      html.style.scrollBehavior = prev.htmlBehavior;
      window.removeEventListener("keydown", onKey);
    };
  }, [showSheet, closeSheet]);

  /**
   * PC のパネル（2026-12-24 審査10）：開いたら最初の項目へフォーカスを入れ、Esc で閉じて「絞り込み」ボタンへ戻す。
   * スマホのシートは上の処理のまま（ここは PC 幅のときだけ）
   */
  const showPanel = panelOpen && isDesktop;
  useEffect(() => {
    if (!showPanel) return;
    // 検索欄には入れない（タブレットで開くたびにキーボードが出てしまう）。最初のボタンへ
    const first = panelRef.current?.querySelector<HTMLElement>('button:not([disabled]):not([tabindex="-1"])');
    first?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPanelOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showPanel]);

  /**
   * トップの検索バー・「01〜03」からの呼び出し（2026-12-17）。
   * PC はパネル、スマホはシートを開き、押された段（エリア／予算／こだわり）までスクロールする
   */
  useEffect(() => {
    const onOpen = (e: Event) => {
      const section = (e as CustomEvent<string>).detail;
      const desktop = window.matchMedia("(min-width: 768px)").matches;
      if (desktop) {
        /*
          PC（2026-12-24 審査1・3）：以前はトップのページの中（写真のずっと下）にパネルを開いて scrollIntoView していたため、
          移る途中で画面が数千px流れ、1〜3秒白くなっていた。トップでは何も開かずにそのまま一覧ページへ移り
          （移った先が ?open=1 でパネルを開く）、一覧ページではパネルがバーのすぐ下にあるので、一番上へ一瞬で戻すだけにする
        */
        if (onApplyRef.current) {
          onApplyRef.current();
          return;
        }
        setPanelOpen(true);
        const html = document.documentElement;
        const prev = html.style.scrollBehavior;
        html.style.scrollBehavior = "auto";
        window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
        html.style.scrollBehavior = prev;
        return;
      }
      setSheetOpen(true);
      // 「種類」はいちばん上の段なので、シートの頭（説明と「条件をリセット」）から見せる
      if (section !== "type")
        requestAnimationFrame(() =>
          requestAnimationFrame(() => sheetRef.current?.querySelector(`[data-section="${section}"]`)?.scrollIntoView({ block: "start" }))
        );
    };
    window.addEventListener("soro:open-filter", onOpen);
    return () => window.removeEventListener("soro:open-filter", onOpen);
  }, []);

  /** PC のパネルの「◯件を表示」：閉じて、一覧の頭（バーが上に貼りついた位置）より下にいたらそこまで戻す */
  const closePanelToList = () => {
    setPanelOpen(false);
    const a = listAnchorRef.current;
    if (a) {
      const top = a.getBoundingClientRect().top + window.scrollY;
      if (window.scrollY > top) window.scrollTo({ top, behavior: "instant" as ScrollBehavior });
    }
    triggerRef.current?.focus({ preventScroll: true });
  };

  const onFilterButton = () => {
    if (isDesktop) {
      // PC：閉じていれば開いてパネルまで戻る。開いていて画面内なら閉じる
      const el = panelRef.current;
      const visible = el ? el.getBoundingClientRect().bottom > 56 && el.getBoundingClientRect().top < window.innerHeight : false;
      if (!panelOpen) {
        setPanelOpen(true);
        onApply?.();
        requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: "start" }));
      } else if (!visible) {
        el?.scrollIntoView({ block: "start" });
      } else {
        setPanelOpen(false);
      }
    } else {
      setSheetOpen(true);
    }
  };

  // 予算スライダー。null（条件なし）は右端に置く。
  const budgetValue = filters.budgetMax ?? BUDGET_LIMIT;
  const budgetLabel = budgetText(filters.budgetMax);
  const budgetCount = countWith({ budgetMax: filters.budgetMax });
  // 予算で絞ると、料金を確認できていない施設は候補から外れる。
  // 黙って減らすと「なぜ減ったのか」が分からないので、件数を出して理由を書く。
  // 「要問合せ」（金額が書いていない）も同じく外れるので数に入れる（2026-12-24）
  const priceUnverified = camps.filter((c) => !hasComparablePrice(c)).length;

  /** グリッドの1マス。押すとその条件が入り、数字は「押したあとの件数」 */
  const renderFeature = ({ key, label }: FeatureFilter) => {
    const selected = filters[key];
    const n = countWith({ [key]: true } as Partial<Filters>);
    // 選択中は0件でも押せる状態を保つ。解除する手段を奪わない。
    const disabled = !selected && n === 0;
    return (
      <button
        key={key}
        data-feature={key}
        aria-pressed={selected}
        aria-label={`${label} ${n}件`}
        disabled={disabled}
        onClick={() => toggleFeature(key)}
        className={`${cellBase} ${selected ? pillActive : disabled ? pillEmpty : pillInactive}`}
      >
        {selected && <Icon name="check" size={16} strokeWidth={2} className="shrink-0" />}
        {/* 切らない（2026-12-24 審査3）。ラベルは短くしてあるので、狭い端末でも折り返しで収まる */}
        <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
        <Count n={n} selected={selected} disabled={disabled} />
      </button>
    );
  };

  /** パネルの中身。PC のパネルとスマホのシートで同じものを使う */
  const panelBody = (
    <div className="flex flex-col gap-4 md:gap-3 text-[#24201b]">
      {/*
        一番上は名前・地名の検索欄（2026-12-25）。細い1行。施設名・エリア名・市町村の部分一致で、打つたびに下の件数が変わる。
        野営地は条件を使わないので出さない
      */}
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:gap-4">
      {!isWild && (
        <div data-section="q" className="relative md:w-[400px] md:shrink-0">
          <Icon name="search" size={16} strokeWidth={1.8} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#5e5246]" />
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            data-testid="filter-q"
            value={qText}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              // 決定キーでキーボードを閉じる（変換の確定の Enter では閉じない）
              if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
            }}
            placeholder="キャンプ場名・地名で探す"
            aria-label="キャンプ場名・地名で探す（施設名・市町村・エリア名の一部）"
            className="w-full h-11 pl-10 pr-11 rounded-full border border-[#e2d9c8] bg-[#fffdf8] text-[16px] text-[#1c1915] placeholder:text-[#5e5246] hover:border-[#1c1915]"
          />
          {qText !== "" && (
            <button
              type="button"
              onClick={() => onQuery("")}
              aria-label="検索の文字を消す"
              className="absolute right-0 top-0 inline-flex items-center justify-center w-11 h-11 rounded-full text-[#1c1915] hover:bg-[#efe7d8]"
            >
              <Icon name="close" size={16} strokeWidth={1.8} />
            </button>
          )}
        </div>
      )}
      <div className="flex items-center justify-between gap-3 md:flex-1 md:min-w-0">
        <p className="text-[12px] text-[#6a6156]">数字は、条件を足したときの件数</p>
        <p className="sr-only" aria-live="polite">{resultCount}件に絞り込みました</p>
        {/* 条件が無いときも場所だけは取っておく（出たり消えたりすると、下の段がずれて押し間違える。2026-12-17 しゅん「選択するごとに画面がブレる」） */}
        <button
          onClick={reset}
          disabled={!hasConditions}
          aria-hidden={!hasConditions}
          tabIndex={hasConditions ? 0 : -1}
          className={`shrink-0 min-h-[44px] rounded-full px-3 text-[14px] font-bold text-[#24201b] underline hover:bg-[#efe7d8] transition-colors ${hasConditions ? "" : "invisible"}`}
        >
          条件をリセット
        </button>
      </div>
      </div>

      {/* 並び順の切り替えは置かない（2026-12-17 しゅん「これいらん」）。一覧は既定の「ソロ専用が先」で並ぶ */}
      {/* PC は「種類」と「県」を1段に並べてパネルを低くする（審査1：パネルが約990pxあり、最初のカードが画面外だった） */}
      <div className="flex flex-col gap-4 md:flex-row md:gap-6">
      <div data-section="type" className="md:w-[280px] md:shrink-0">
        <p className="text-[12px] font-bold text-[#5e5246] mb-2">種類</p>
        <div role="group" aria-label="施設の種類" className="grid grid-cols-2 gap-2">
          {(["campground", "wild"] as const).map((t) => {
            const on = typeTab === t;
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                data-type={t}
                aria-label={`${t === "wild" ? "野営地" : "キャンプ場"} ${typeCounts[t]}件`}
                onClick={() => onTypeTabChange(t)}
                className={`${pillBase} justify-center ${on ? pillActive : pillInactive}`}
              >
                <span>{t === "wild" ? "野営地" : "キャンプ場"}</span>
                <Count n={typeCounts[t]} selected={on} />
              </button>
            );
          })}
        </div>
        {isWild && (
          <p className="mt-2 text-[12px] leading-relaxed text-[#6a6156]">野営地は料金も設備も無い場所なので、県・予算・設備では絞り込めません。</p>
        )}
      </div>

      {!isWild && (
      <div data-section="area" className="md:flex-1 md:min-w-0">
        <p className="text-[12px] font-bold text-[#5e5246] mb-2">県</p>
        {/* 格子にして、✓や件数で幅が変わっても折り返し位置が動かないようにする */}
        <div className="grid grid-cols-3 lg:grid-cols-6 gap-2">
          {PREFECTURES.map((p) => {
            const selected = filters.prefecture === p;
            const n = countWith({ prefecture: p });
            return (
              <button
                key={p}
                aria-pressed={selected}
                aria-label={`${p} ${n}件`}
                onClick={() => set("prefecture", p)}
                className={`${pillBase.replace("px-4", "px-1.5")} ${selected ? pillActive : pillInactive}`}
              >
                <span>{p}</span>
                <Count n={n} selected={selected} />
              </button>
            );
          })}
        </div>
      </div>

      )}
      </div>

      {!isWild && (<>
      {/*
        予算（2026-12-25）：目安のボタン4つ（件数つき）＋スライダー。ボタンを押すとスライダーも同じ額に動く。
        1280px 以上は「ボタン4つ｜スライダー」を1段に並べてパネルを低くする
      */}
      <div data-section="budget">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[12px] font-bold text-[#5e5246]">予算（ひとり1泊の総額）</span>
          <span className="text-[14px] font-semibold text-[#24201b]">
            {budgetLabel}
            <span data-count className="ml-1.5 tabular-nums font-normal text-[#6a6156]">{budgetCount}件</span>
          </span>
        </div>
        <div className="mt-2 xl:flex xl:items-center xl:gap-6">
          <div role="group" aria-label="予算の目安" className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2 xl:w-[620px] xl:shrink-0">
            {BUDGET_PRESETS.map(({ value, label }) => {
              const selected = filters.budgetMax === value;
              const n = countWith({ budgetMax: value });
              const disabled = !selected && n === 0;
              return (
                <button
                  key={label}
                  type="button"
                  data-budget={value === null ? "none" : value}
                  aria-pressed={selected}
                  aria-label={`${value === null ? "予算の上限なし" : `${value.toLocaleString()}円以下`} ${n}件`}
                  disabled={disabled}
                  onClick={() => set("budgetMax", value)}
                  className={`${pillBase.replace("px-4", "px-2")} ${selected ? pillActive : disabled ? pillEmpty : pillInactive}`}
                >
                  <span>{label}</span>
                  <Count n={n} selected={selected} disabled={disabled} />
                </button>
              );
            })}
          </div>
          <div className="xl:flex-1 xl:min-w-0">
            <input
              type="range"
              min={0}
              max={BUDGET_LIMIT}
              step={BUDGET_STEP}
              value={budgetValue}
              onTouchStart={(e) => {
                const t = e.touches[0];
                sliderTouchRef.current = { x: t.clientX, y: t.clientY, start: filters.budgetMax, vertical: null };
              }}
              onTouchMove={(e) => {
                const g = sliderTouchRef.current;
                if (!g || g.vertical !== null) return;
                const t = e.touches[0];
                const dx = Math.abs(t.clientX - g.x), dy = Math.abs(t.clientY - g.y);
                if (dx < 8 && dy < 8) return;
                g.vertical = dy > dx;
                // 縦になでた＝シートを送ろうとした。触れた瞬間に動いた額を元へ戻す
                if (g.vertical && filters.budgetMax !== g.start) set("budgetMax", g.start);
              }}
              onTouchEnd={() => { sliderTouchRef.current = null; }}
              onTouchCancel={() => { sliderTouchRef.current = null; }}
              onChange={(e) => {
                if (sliderTouchRef.current?.vertical) return;
                const v = Number(e.target.value);
                // 右端は金額ではなく「制限しない」。額として扱うと、
                // 将来 10,000円を超える施設が入ったとき右端まで振っても出てこなくなる。
                set("budgetMax", v >= BUDGET_LIMIT ? null : v);
              }}
              aria-label="予算の上限（ソロ1名1泊の総額）"
              aria-valuetext={`${filters.budgetMax === null ? "上限なし" : filters.budgetMax === 0 ? "無料のみ" : `${filters.budgetMax.toLocaleString()}円以下`}・${budgetCount}件`}
              className="mt-1 xl:mt-0 block w-full h-11 cursor-pointer accent-[#24201b] bg-transparent [touch-action:pan-y]"
            />
            <div className="flex justify-between text-[12px] text-[#5e5246] -mt-1 xl:hidden">
              <span>0円（無料のみ）</span>
              <span>上限なし</span>
            </div>
          </div>
        </div>
      </div>

      {/*
        パネルの中の「選択中」チップ列は削除（2026-12-17）。選ぶたびに行が増えて、下のボタンが押す直前にずれていた。
        選んだものはピル自体が黒地＋✓になるので分かる。一覧ページではバーの下に選択中が出る
      */}
      {/*
        こだわり条件。**幅360pxで2列**、sm 以上で3列。
        折りたたみをやめて全部出す（畳むと、そこに条件があること自体が見えない）。
      */}
      {/*
        PC（1024px 以上）はグループを6列の格子に並べ、小さいグループ（設備3・買える1・料金1）を1段にまとめる（審査1：パネルが高く、最初のカードが画面外）
      */}
      <div className="flex flex-col gap-4 md:gap-3 lg:grid lg:grid-cols-6 lg:gap-x-2 lg:gap-y-3">
      {FEATURE_GROUPS.map((group, gi) => (
        <div key={group.title} className={LG_SPAN[group.items.length] ?? "lg:col-span-6"} {...(gi === 0 ? { "data-section": "features" } : {})}>
          <div className="flex items-baseline gap-1 mb-1.5">
          <p className="text-[12px] font-bold text-[#6a6156]">
            {group.title}
            {GROUP_NOTES[group.title] && <span className="ml-2 font-normal">※{GROUP_NOTES[group.title]}</span>}
          </p>
          </div>
          <div className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 ${LG_COLS[group.items.length] ?? "lg:grid-cols-6"} gap-1.5 sm:gap-2`}>
            {group.items.map(renderFeature)}
          </div>
        </div>
      ))}
      </div>

      <p className="text-[12px] leading-relaxed text-[#6a6156]">
        予算は、ソロ1名が実際に払う総額の最安額で絞り込みます。
        {filters.budgetMax !== null && priceUnverified > 0 && (
          <span className="text-[#8f330a]">
            {" "}
            料金を確認できていない・要問合せの{priceUnverified}件は、予算で絞ると候補から外れます。
          </span>
        )}
        {" "}
        設備は、公式情報で「あり」と確認できた施設だけが該当します（未確認は含みません）。
        料金確認済みは、公式で料金（無料を含む）を確かめた施設です。
      </p>
      </>)}
    </div>
  );

  return (
    <>
      {/*
        ── 貼りつくのはこの細いバー1本だけ（2026-10-30）──────────────────
        以前はこだわりパネル全体が sticky で、スマホでは画面の上半分を占めて一覧に被っていた。
        バーは高さ 56px 以下・完全不透明。中身は「絞り込み」・並び順・件数の3つだけ。
      */}
      <div ref={listAnchorRef} aria-hidden="true" />
      <div
        data-testid="filter-bar"
        hidden={hideBar}
        className={`sticky top-0 z-30 h-14 ${BAR_BG} border-b border-[#e2d9c8]`}
      >
        {/*
          スマホで横にはみ出さない並び（2026-12-25 審査1・2・3）。保存が1件でもあると「しおりN」が増えて
          390px で 397〜423px、360px で 398px に広がり、件数が切れていた。
          - 保存の件数は md 未満ではバーに出さない（ヘッダーのしおりに件数の印が付く。components/SavedBadge.tsx）
          - 380px 未満は「地図で見る」を「地図」に縮め、ボタンの左右の余白を詰める
          - 件数は縮めない（shrink-0）。ボタン側が min-w-0 で譲る
        */}
        <div className="max-w-4xl lg:max-w-6xl mx-auto h-full min-w-0 px-4 md:px-8 flex items-center gap-2">
          <button
            ref={triggerRef}
            data-testid="filter-open"
            onClick={onFilterButton}
            aria-expanded={isDesktop ? panelOpen : showSheet}
            aria-controls={isDesktop ? "filter-panel" : "filter-sheet"}
            className="shrink-0 inline-flex items-center gap-1.5 h-11 px-4 max-[379px]:px-3 rounded-full border border-[#1c1915] bg-[#1c1915] text-white text-[14px] font-bold whitespace-nowrap hover:bg-[#3d342b] transition-colors"
          >
            <Icon name="filter" size={16} strokeWidth={1.8} />
            <span>絞り込み</span>
            {activeConditionCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-[#e8611f] text-[#1c1915] text-[12px] font-bold tabular-nums">
                {activeConditionCount}
              </span>
            )}
          </button>
          {/* 地図（2026-12-17 しゅん「絞込み→検索→地図で見る追加して」）。いま絞り込んだ結果を地図に出す */}
          {onMapOpen && (
            <button
              type="button"
              data-testid="map-open"
              onClick={onMapOpen}
              onPointerEnter={() => void import("@/components/MapModal")}
              onFocus={() => void import("@/components/MapModal")}
              aria-label="地図で見る"
              className="shrink-0 inline-flex items-center gap-1.5 h-11 px-4 max-[379px]:px-3 rounded-full border border-[#1c1915] bg-transparent text-[#1c1915] text-[14px] font-bold whitespace-nowrap hover:bg-[#efe7d9] transition-colors"
            >
              <Icon name="map" size={16} strokeWidth={1.7} />
              <span className="max-[379px]:hidden">地図で見る</span>
              <span className="min-[380px]:hidden">地図</span>
            </button>
          )}
          {savedCount > 0 && (
            <Link href="/saved" aria-label={`保存した${savedCount}件を見る`} data-testid="bar-saved" className="hidden md:inline-flex shrink-0 items-center gap-1 h-11 px-3 rounded-full border border-[#e2d9c8] bg-[#fffdf8] text-[14px] font-bold text-[#1c1915] tabular-nums">
              <Icon name="bookmark" size={16} strokeWidth={1.7} />{savedCount}
            </Link>
          )}
          <span
            data-testid="result-count"
            className="ml-auto shrink-0 min-w-[56px] text-right text-[16px] font-bold text-[#1c1915] tabular-nums whitespace-nowrap"
          >
            {isWild ? "野営地 " : ""}{total}件
          </span>
        </div>
      </div>

      {/*
        選んでいる条件を**バーのすぐ下に並べ、1つずつ×で外せる**ようにする（2026-12-17）。
        パネルやシートを開かなくても、いま何で絞っているかが分かる。折り返して横スクロールさせない
      */}
      {/* PC でパネルを開いている間は出さない（選ぶたびにこの段が出て、押そうとしたボタンが下へずれる。選んだ条件はパネルの黒いボタンで分かる） */}
      {!hideBar && activeConditionCount > 0 && !showPanel && (
        <div data-testid="active-conditions" className="bg-[#f5f0e6] border-b border-[#e2d9c8]">
          <div className="max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-8 py-2 flex flex-wrap items-center gap-1.5">
            {filters.prefecture !== DEFAULT_FILTERS.prefecture && (
              <button type="button" onClick={() => set("prefecture", DEFAULT_FILTERS.prefecture)} aria-label={`${filters.prefecture} を外す`} className={chipBase}>
                {filters.prefecture}<span aria-hidden="true">×</span>
              </button>
            )}
            {hasQuery && (
              <button type="button" onClick={() => onQuery("")} aria-label={`検索「${filters.q.trim()}」を外す`} className={`${chipBase} max-w-full`}>
                <span className="min-w-0 truncate">「{filters.q.trim()}」</span><span aria-hidden="true">×</span>
              </button>
            )}
            {filters.budgetMax !== null && (
              <button type="button" onClick={() => set("budgetMax", null)} aria-label={`予算 ${filters.budgetMax === 0 ? "無料のみ" : `${filters.budgetMax.toLocaleString()}円以下`} を外す`} className={chipBase}>
                {budgetText(filters.budgetMax)}<span aria-hidden="true">×</span>
              </button>
            )}
            {selectedFeatures.map(({ key, label }) => (
              <button key={key} type="button" onClick={() => toggleFeature(key)} aria-label={`${label} を外す`} className={chipBase}>
                {label}<span aria-hidden="true">×</span>
              </button>
            ))}
            <button type="button" onClick={reset} className="min-h-[44px] px-2 text-[14px] font-bold text-[#1c1915] underline underline-offset-2">
              すべて解除
            </button>
          </div>
        </div>
      )}

      {/*
        PC・タブレット：バーの下に展開するパネル（sticky にしない。ページと一緒に流れる）。
        2026-12-25 審査1・3：1280x800 でパネルが 632px、768px 幅では 1001px あり、条件を押しても結果が画面の外だった。
        - 高さは「画面 − 330px」まで（中身が余れば中だけ送る）。下に一覧の頭（約200px）がいつも見える
        - 一番下の帯は送られない。いまの件数と「◯件を表示」（押すと閉じて一覧の頭へ）
      */}
      {panelOpen && (
        <div
          id="filter-panel"
          ref={panelRef}
          data-testid="filter-panel"
          className={`hidden md:flex md:flex-col ${PANEL_BG} border-b border-[#e2d9c8] scroll-mt-14 max-h-[max(320px,calc(100dvh-330px))]`}
        >
          <div data-testid="filter-panel-body" className="flex-1 min-h-0 overflow-y-auto">
            <div className="max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-8 pt-3 pb-4">{panelBody}</div>
          </div>
          <div className="shrink-0 border-t border-[#e2d9c8]">
            <div className="max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-8 h-16 flex items-center justify-end gap-4">
              <p className="m-0 text-[14px] text-[#3d342b]">
                {isWild ? "野営地" : hasConditions ? "いまの条件で" : "条件なし"} <b className="text-[16px] tabular-nums text-[#1c1915]">{resultCount}件</b>
              </p>
              {mapReturn && onMapReturn ? (
                /* 地図から開いたとき：地図に戻る */
                <button
                  type="button"
                  data-testid="filter-panel-map"
                  onClick={() => {
                    setPanelOpen(false);
                    onMapReturn();
                  }}
                  className="min-h-[44px] px-6 rounded-full bg-[#1c1915] text-white text-[14px] font-bold inline-flex items-center gap-2 hover:bg-[#3d342b] transition-colors"
                >
                  <Icon name="map" size={16} strokeWidth={1.7} />地図で{resultCount}件を見る
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="filter-panel-apply"
                  onClick={closePanelToList}
                  className="min-h-[44px] px-6 rounded-full bg-[#1c1915] text-white text-[14px] font-bold tabular-nums hover:bg-[#3d342b] transition-colors"
                >
                  {resultCount}件を表示
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* スマホ：下から出るシート */}
      {showSheet && (
        <div className="fixed inset-0 z-50 md:hidden" data-testid="filter-sheet-root">
          {/* 背景タップで閉じる。シート本体ではなく後ろの暗幕 */}
          <div
            data-testid="filter-sheet-backdrop"
            className="absolute inset-0 bg-black/60 touch-none"
            onClick={closeSheet}
            aria-hidden="true"
          />
          <div
            id="filter-sheet"
            ref={sheetRef}
            data-testid="filter-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="絞り込み"
            tabIndex={-1}
            className={`absolute inset-x-0 bottom-0 max-h-[85dvh] flex flex-col rounded-t-2xl ${SHEET_BG} border-t border-[#e2d9c8] outline-none`}
          >
            <div className="flex items-center justify-between px-4 h-14 border-b border-[#e2d9c8] shrink-0">
              <p className="font-mincho text-[19px] leading-[1.4] text-[#1c1915]">絞り込み</p>
              <button
                data-testid="filter-sheet-close"
                onClick={closeSheet}
                aria-label="閉じる"
                className="inline-flex items-center justify-center w-11 h-11 rounded-full text-[#1c1915] hover:bg-[#efe7d8]"
              >
                <Icon name="close" size={20} strokeWidth={1.8} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">{panelBody}</div>
            <div className="shrink-0 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-[#e2d9c8]">
              <button
                data-testid="filter-sheet-apply"
                disabled={applying}
                onClick={() => {
                  // 地図に戻るときは一覧の頭へ飛ばない
                  jumpToListRef.current = jumpOnApply && !mapReturn;
                  // トップは一覧ページへ移る（router.replace で積んだ履歴を上書きする）ので、戻さずに手放す
                  if (!closeOnApply) sheetHistory.forget();
                  onApply?.();
                  if (closeOnApply) closeSheet();
                  else setApplying(true);
                }}
                className="w-full min-h-[48px] rounded-full bg-[#1c1915] text-white text-[16px] font-bold disabled:opacity-80"
              >
                {applying ? "表示しています…" : mapReturn ? `地図で${resultCount}件を見る` : `${resultCount}件を表示`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

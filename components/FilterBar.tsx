"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  countMatching,
  hasComparablePrice,
  hasActiveConditions,
  DEFAULT_FILTERS,
  BUDGET_LIMIT,
  BUDGET_STEP,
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
  /** 保存した件数。1件以上のときだけバーの右に「★ N」を出し、/saved へ飛ぶ */
  savedCount?: number;
  /** 「◯件を表示」を押したとき（トップは押すまで一覧を出さない） */
  onApply?: () => void;
  /** 一覧を出す前（トップ）はバーも出さない。トップの「どこでキャンプする？」から開く */
  hideBar?: boolean;
  /** 「◯件を表示」で一覧の頭まで飛ぶか（トップは /search へ移るので飛ばない） */
  jumpOnApply?: boolean;
  /** 「◯件を表示」でシートを閉じるか（トップは閉じずに一覧ページへ移る。閉じると一瞬トップが見える） */
  closeOnApply?: boolean;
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
  {
    title: "設備",
    items: [
      { key: "bath",          label: "♨️ 風呂あり" },
      { key: "shower",        label: "🚿 シャワー" },
      { key: "westernToilet", label: "🚽 洋式トイレ" },
      { key: "warmToilet",    label: "🚽 温水洗浄トイレ" },
    ],
  },
  {
    title: "買える",
    items: [
      { key: "firewood", label: "🪵 薪を買える" },
      { key: "shop",     label: "🏪 売店あり" },
    ],
  },
  {
    title: "その他",
    items: [
      { key: "pet",           label: "🐕 ペット可" },
      { key: "carIn",         label: "🚗 車横付け" },
      { key: "wifi",          label: "📶 Wi-Fi" },
      { key: "noReservation", label: "✅ 予約不要" },
      { key: "fishing",       label: "🎣 釣りができる" },
      /**
       * `bath`（場内の入浴施設）とは別の条件。
       * 「近くに温泉がある」を風呂ありに混ぜると、**場内に風呂が無い施設が
       * 風呂ありで出てくる。**判定は `lib/camp.ts` の `FEATURE_PREDICATES` に1か所だけ。
       */
      { key: "nearbyOnsen",   label: "♨️ 温泉15分以内" },
      /** season が「通年」で始まるものだけ。営業期間が要確認の施設は入れない */
      { key: "yearRound",     label: "❄️ 通年営業（冬も）" },
      { key: "priceChecked",  label: "💴 料金を公式で確認済み" },
    ],
  },
  {
    title: "公式ページに書いてある",
    items: [
      { key: "soloSite",     label: "⛺ ソロ専用サイト・ソロ料金" },
      { key: "bikeOk",       label: "🏍 バイクで利用可" },
      { key: "jikabiOk",     label: "🔥 直火OK（一部含む）" },
      { key: "managerNight", label: "🏠 管理人が夜も常駐" },
      { key: "womenOnly",    label: "♀ 女性専用の区画・設備" },
      { key: "nightSafe",    label: "🌙 夜も安心（常駐・閉門・女性専用）" },
    ],
  },
];

/** 見出しの絵文字。見出しの文字そのものには混ぜない（scripts/verify-filterbar が見出しの文字で探す） */
const GROUP_ICON: Record<string, string> = { 設備: "🛁", 買える: "🛒", その他: "✨", 公式ページに書いてある: "📄" };

/** 「選択中」のチップと「すべて解除」で使う、全条件の平坦なリスト */
const ALL_FEATURES: FeatureFilter[] = FEATURE_GROUPS.flatMap((g) => g.items);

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
  "text-[13px] sm:text-[14px] font-medium border transition-colors duration-150 text-left whitespace-nowrap";
// 選んでも文字の太さは変えない（太くすると幅が変わり、折り返して段がずれる。2026-12-17）
const pillActive = "bg-[#24201b] text-[#fffcf5] border-[#24201b]";
const pillInactive = "bg-[#fffcf5] text-[#24201b] border-[#e2d9c8] hover:border-[#24201b]";
/** バーの下の「選択中」チップ（明るい地）。押すとその条件だけ外れる */
const chipBase =
  "inline-flex items-center gap-1 min-h-[44px] px-3 rounded-full bg-[#24201b] text-[#fffcf5] text-[13px] font-bold";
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

  const set = <K extends keyof Filters>(key: K, val: Filters[K]) =>
    onFiltersChange({ ...filters, [key]: val });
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
    (filters.budgetMax !== null ? 1 : 0);

  // PC 幅ではシートを出さない（PC はパネルで見せる）。幅が変わったらシートは消え、ロックも外れる
  const showSheet = sheetOpen && !isDesktop;

  /** 戻るで閉じたとき（履歴はもう戻っている） */
  const closeSheetByBack = useCallback(() => {
    setSheetOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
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
   * トップの検索バー・「01〜03」からの呼び出し（2026-12-17）。
   * PC はパネル、スマホはシートを開き、押された段（エリア／予算／こだわり）までスクロールする
   */
  useEffect(() => {
    const onOpen = (e: Event) => {
      const section = (e as CustomEvent<string>).detail;
      const desktop = window.matchMedia("(min-width: 768px)").matches;
      if (desktop) {
        setPanelOpen(true);
        onApplyRef.current?.(); // PC はパネルの下に一覧がすぐ出る（「表示」ボタンが無いため）
      } else setSheetOpen(true);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const root = desktop ? panelRef.current : sheetRef.current;
          if (desktop) root?.scrollIntoView({ block: "start" });
          // 「種類」はいちばん上の段なので、シートの頭（説明と「条件をリセット」）から見せる
          if (section !== "type") root?.querySelector(`[data-section="${section}"]`)?.scrollIntoView({ block: "start" });
        })
      );
    };
    window.addEventListener("soro:open-filter", onOpen);
    return () => window.removeEventListener("soro:open-filter", onOpen);
  }, []);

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
  const budgetLabel =
    filters.budgetMax === null ? "上限なし" : `〜${filters.budgetMax.toLocaleString()}円`;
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
        aria-label={`${label.replace(/^\S+\s/, "")} ${n}件`}
        disabled={disabled}
        onClick={() => toggleFeature(key)}
        className={`${cellBase} ${selected ? pillActive : disabled ? pillEmpty : pillInactive}`}
      >
        {selected && <span aria-hidden="true" className="font-bold">✓</span>}
        <span className="truncate">{label}</span>
        <Count n={n} selected={selected} disabled={disabled} />
      </button>
    );
  };

  /** パネルの中身。PC のパネルとスマホのシートで同じものを使う */
  const panelBody = (
    <div className="flex flex-col gap-4 text-[#24201b]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] text-[#6a6156]">数字は、その条件を足したときの件数です</p>
        <p className="sr-only" aria-live="polite">{resultCount}件に絞り込みました</p>
        {/* 条件が無いときも場所だけは取っておく（出たり消えたりすると、下の段がずれて押し間違える。2026-12-17 しゅん「選択するごとに画面がブレる」） */}
        <button
          onClick={reset}
          disabled={!hasConditions}
          aria-hidden={!hasConditions}
          tabIndex={hasConditions ? 0 : -1}
          className={`shrink-0 min-h-[44px] rounded-lg px-2.5 text-[13px] font-semibold text-[#24201b] underline hover:bg-[#efe7d8] transition-colors ${hasConditions ? "" : "invisible"}`}
        >
          条件をリセット
        </button>
      </div>

      {/* 並び順の切り替えは置かない（2026-12-17 しゅん「これいらん」）。一覧は既定の「ソロ専用が先」で並ぶ */}
      <div data-section="type">
        <p className="text-[12px] font-bold text-[#6a6156] mb-1.5">⛺ 種類</p>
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

      {!isWild && (<>
      <div data-section="area">
        <p className="text-[12px] font-bold text-[#6a6156] mb-1.5">🗾 県</p>
        {/* 格子にして、✓や件数で幅が変わっても折り返し位置が動かないようにする */}
        <div className="grid grid-cols-3 gap-2">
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

      <div data-section="budget">
        <div className="flex items-baseline gap-2">
          <span className="text-[12px] font-bold text-[#6a6156]">💴 予算（ひとり1泊の総額）</span>
          <span className="text-[14px] font-semibold text-[#24201b]">
            {budgetLabel}
            <span data-count className="ml-1.5 tabular-nums font-normal text-[#6a6156]">{budgetCount}件</span>
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={BUDGET_LIMIT}
          step={BUDGET_STEP}
          value={budgetValue}
          onChange={(e) => {
            const v = Number(e.target.value);
            // 右端は金額ではなく「制限しない」。額として扱うと、
            // 将来 10,000円を超える施設が入ったとき右端まで振っても出てこなくなる。
            set("budgetMax", v >= BUDGET_LIMIT ? null : v);
          }}
          aria-label="予算の上限（ソロ1名1泊の総額）"
          aria-valuetext={`${filters.budgetMax === null ? "上限なし" : `${filters.budgetMax.toLocaleString()}円以下`}・${budgetCount}件`}
          className="mt-1 w-full h-11 cursor-pointer accent-[#24201b] bg-transparent"
        />
        <div className="flex justify-between text-[11px] text-[#6a6156] -mt-1">
          <span>0円</span>
          <span>上限なし</span>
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
      {FEATURE_GROUPS.map((group, gi) => (
        <div key={group.title} {...(gi === 0 ? { "data-section": "features" } : {})}>
          <div className="flex items-baseline gap-1 mb-1.5">
          <span aria-hidden="true" className="text-[12px]">{GROUP_ICON[group.title]}</span>
          <p className="text-[12px] font-bold text-[#6a6156]">
            {group.title}
            {group.title === "設備" && <span className="ml-2 font-normal">※件数は公式で「あり」と確認できた施設だけ</span>}
            {group.title === "公式ページに書いてある" && <span className="ml-2 font-normal">※公式の文章にはっきり書いてある施設だけ。書いていない施設は「不可」ではありません</span>}
          </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 sm:gap-2">
            {group.items.map(renderFeature)}
          </div>
        </div>
      ))}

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
        <div className="max-w-4xl mx-auto h-full px-4 md:px-8 flex items-center gap-2">
          <button
            ref={triggerRef}
            data-testid="filter-open"
            onClick={onFilterButton}
            aria-expanded={isDesktop ? panelOpen : showSheet}
            aria-controls={isDesktop ? "filter-panel" : "filter-sheet"}
            className="shrink-0 inline-flex items-center gap-1.5 h-11 px-3 rounded-xl border border-[#24201b] bg-[#fffcf5] text-[#24201b] text-[14px] font-bold hover:bg-[#efe7d8] transition-colors"
          >
            <span aria-hidden="true">🔍</span>
            <span>絞り込み</span>
            {activeConditionCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-[#24201b] text-[#fffcf5] text-[12px] font-bold tabular-nums">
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
              className="shrink-0 inline-flex items-center gap-1.5 h-11 px-3 rounded-xl border border-[#24201b] bg-[#24201b] text-[#fffcf5] text-[14px] font-bold"
            >
              <span aria-hidden="true">🗺</span>
              <span>地図で見る</span>
            </button>
          )}
          {savedCount > 0 && (
            <Link href="/saved" aria-label={`保存した${savedCount}件を見る`} className="shrink-0 inline-flex items-center gap-1 h-11 px-3 rounded-xl border border-[#e2d9c8] bg-[#fffcf5] text-[14px] font-bold text-[#24201b]">
              <span aria-hidden="true">★</span>{savedCount}
            </Link>
          )}
          <span
            data-testid="result-count"
            className="ml-auto shrink-0 min-w-[64px] text-right text-[15px] font-bold text-[#24201b] tabular-nums whitespace-nowrap"
          >
            {isWild ? "野営地 " : ""}{total}件
          </span>
        </div>
      </div>

      {/*
        選んでいる条件を**バーのすぐ下に並べ、1つずつ×で外せる**ようにする（2026-12-17）。
        パネルやシートを開かなくても、いま何で絞っているかが分かる。折り返して横スクロールさせない
      */}
      {!hideBar && activeConditionCount > 0 && (
        <div data-testid="active-conditions" className="bg-[#f5f0e6] border-b border-[#e2d9c8]">
          <div className="max-w-4xl mx-auto px-4 md:px-8 py-2 flex flex-wrap items-center gap-1.5">
            {filters.prefecture !== DEFAULT_FILTERS.prefecture && (
              <button type="button" onClick={() => set("prefecture", DEFAULT_FILTERS.prefecture)} aria-label={`${filters.prefecture} を外す`} className={chipBase}>
                {filters.prefecture}<span aria-hidden="true">×</span>
              </button>
            )}
            {filters.budgetMax !== null && (
              <button type="button" onClick={() => set("budgetMax", null)} aria-label={`予算 ${filters.budgetMax.toLocaleString()}円以下 を外す`} className={chipBase}>
                〜{filters.budgetMax.toLocaleString()}円<span aria-hidden="true">×</span>
              </button>
            )}
            {selectedFeatures.map(({ key, label }) => (
              <button key={key} type="button" onClick={() => toggleFeature(key)} aria-label={`${label.replace(/^\S+\s/, "")} を外す`} className={chipBase}>
                {label.replace(/^\S+\s/, "")}<span aria-hidden="true">×</span>
              </button>
            ))}
            <button type="button" onClick={reset} className="min-h-[44px] px-2 text-[13px] font-semibold text-[#24201b] underline underline-offset-2">
              すべて解除
            </button>
          </div>
        </div>
      )}

      {/* PC：バーの下に展開するパネル（sticky にしない。ページと一緒に流れる） */}
      {panelOpen && (
        <div
          id="filter-panel"
          ref={panelRef}
          data-testid="filter-panel"
          className={`hidden md:block ${PANEL_BG} border-b border-[#e2d9c8] scroll-mt-14`}
        >
          <div className="max-w-4xl mx-auto px-4 md:px-8 py-4">{panelBody}</div>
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
              <p className="text-[16px] font-bold text-[#24201b]">絞り込み</p>
              <button
                data-testid="filter-sheet-close"
                onClick={closeSheet}
                aria-label="閉じる"
                className="inline-flex items-center justify-center w-11 h-11 rounded-full text-[#24201b] text-[22px] hover:bg-[#efe7d8]"
              >
                ×
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">{panelBody}</div>
            <div className="shrink-0 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-[#e2d9c8]">
              <button
                data-testid="filter-sheet-apply"
                disabled={applying}
                onClick={() => {
                  jumpToListRef.current = jumpOnApply;
                  // トップは一覧ページへ移る（router.replace で積んだ履歴を上書きする）ので、戻さずに手放す
                  if (!closeOnApply) sheetHistory.forget();
                  onApply?.();
                  if (closeOnApply) closeSheet();
                  else setApplying(true);
                }}
                className="w-full min-h-[48px] rounded-xl bg-[#24201b] text-[#fffcf5] text-[16px] font-bold disabled:opacity-80"
              >
                {applying ? "表示しています…" : `${resultCount}件を表示`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

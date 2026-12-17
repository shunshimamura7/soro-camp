"use client";

import { useState, useMemo, useEffect, useRef, startTransition, useTransition } from "react";
import dynamic from "next/dynamic";
import { filterAndSort, filterByType, countByType, countMatching, DEFAULT_FILTERS, FEATURE_FILTER_KEYS } from "@/lib/camp-core";
import { PREF_SLUG, PREF_BY_SLUG } from "@/lib/prefs";
import Link from "next/link";
import type { Filters, SortKey, TypeTab } from "@/lib/camp-core";
import type { Campground } from "@/lib/types";
import FilterBar from "@/components/FilterBar";
import CampCard from "@/components/CampCard";
import TypeTabs from "@/components/TypeTabs";
import { useFavorites } from "@/components/FavoriteButton";

const MapModal = dynamic(() => import("@/components/MapModal"), { ssr: false });

/** 最初に描くカードの数と、スクロールで足す数（審査員9：404件一括描画で絞り込みが約1秒固まっていた） */
const PAGE = 40;


type Props = {
  /** 情報源を確認できた施設（既定の一覧）。サーバー側で軽い版に変換済み */
  backed: Campground[];
  /** 情報確認中の施設。「含めて表示」のときだけ使う */
  pending: Campground[];
};

export default function HomeClient({ backed, pending }: Props) {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<SortKey>("soloScore");
  const [typeTab, setTypeTab] = useState<TypeTab>("campground");
  const [mapOpen, setMapOpen] = useState(false);
  const [showEvidencePending, setShowEvidencePending] = useState(false);
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const favs = useFavorites();
  const mapButtonRef = useRef<HTMLButtonElement>(null);

  // 根拠URLのある施設を既定のおすすめと地図に使う。根拠不足は削除せず、明示的な切替時だけ表示する。
  const baseCamps = useMemo(
    () => (showEvidencePending ? [...backed, ...pending] : backed),
    [showEvidencePending, backed, pending]
  );

  /**
   * 種別タブの件数。**いま表示できる母集団（baseCamps）から数える。**
   * 「押す前に見えていた数字」と「押した後に出てくる数」が違うのは、数字を見て判断した利用者を裏切る。
   */
  const typeCounts = useMemo(() => countByType(baseCamps), [baseCamps]);
  // こだわり条件を適用する前の母集団。フィルターバーの件数表示もこれを数える。
  const scopedCamps = useMemo(() => {
    const byType = filterByType(baseCamps, typeTab);
    return onlyFavs ? byType.filter((c) => favs.includes(c.slug)) : byType;
  }, [baseCamps, typeTab, onlyFavs, favs]);
  /**
   * 野営地タブは絞り込みUIを出さないので、条件も効かせない（2026-11-05 審査員6：
   * キャンプ場側で「風呂あり」を選んだまま野営地へ切り替えると、原因の見えない0件になっていた）
   */
  const effectiveFilters = typeTab === "wild" ? DEFAULT_FILTERS : filters;
  const results = useMemo(() => filterAndSort(scopedCamps, effectiveFilters, sort), [scopedCamps, effectiveFilters, sort]);


  /**
   * 条件を URL に残す（2026-11-05 審査員10：「静岡・風呂あり・¥2,000以下」を共有・ブックマークできなかった）。
   * 読み込み時に復元し、変わったら replaceState で書き換える（履歴は増やさない）
   */
  const restored = useRef(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const next: Filters = { ...DEFAULT_FILTERS };
    const pref = q.get("pref");
    if (pref && PREF_BY_SLUG[pref]) next.prefecture = PREF_BY_SLUG[pref];
    for (const k of (q.get("f") ?? "").split(",")) if ((FEATURE_FILTER_KEYS as string[]).includes(k)) (next as Record<string, unknown>)[k] = true;
    const b = Number(q.get("budget"));
    if (b > 0) next.budgetMax = b;
    setFilters(next);
    if (q.get("sort") === "priceAsc") setSort("priceAsc");
    if (q.get("tab") === "wild") setTypeTab("wild");
    restored.current = true;
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    const q = new URLSearchParams();
    if (typeTab === "wild") q.set("tab", "wild");
    const slug = PREF_SLUG[filters.prefecture as keyof typeof PREF_SLUG];
    if (slug) q.set("pref", slug);
    const on = FEATURE_FILTER_KEYS.filter((k) => filters[k]);
    if (on.length) q.set("f", on.join(","));
    if (filters.budgetMax !== null) q.set("budget", String(filters.budgetMax));
    if (sort !== "soloScore") q.set("sort", sort);
    const qs = q.toString();
    const url = qs ? `/?${qs}` : "/";
    if (url !== window.location.pathname + window.location.search) history.replaceState(null, "", url);
  }, [filters, sort, typeTab]);

  const [morePending, startMore] = useTransition();

  // 条件が変わったら先頭から描き直す
  useEffect(() => {
    setLimit(PAGE);
  }, [results]);

  // 一覧の末尾が見えたら次の40件を描く
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || limit >= results.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) startTransition(() => setLimit((n) => n + PAGE));
      },
      { rootMargin: "800px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [limit, results.length]);

  /** いまの条件に合うが、根拠URLがないので隠れている件数。0件のときに切り替えを案内する */
  const hiddenHits = useMemo(() => {
    if (showEvidencePending) return 0;
    return countMatching(filterByType(pending, typeTab), effectiveFilters);
  }, [showEvidencePending, typeTab, effectiveFilters, pending]);

  const totalAll = backed.length + pending.length;
  const backedCamp = filterByType(backed, "campground").length;
  // 「料金を公式で確認」は金額が出ているものだけ（県別ページと同じ数え方。審査員7）
  const tabName = typeTab === "wild" ? "野営地" : "キャンプ場";
  const favCount = favs.length;

  const onFiltersChange = (f: Filters) => startTransition(() => setFilters(f));
  const onSortChange = (s: SortKey) => startTransition(() => setSort(s));

  /** 特集タイル。件数は絞り込みと同じ判定（countMatching）で数える */
  const features = useMemo(() => ([
    { key: "jikabiOk", img: "/feature-takibi.jpg", alt: "夜、丸太の上で燃える焚き火（運営者撮影）", title: "夜は、\n焚き火とひとり。", sub: "直火OK（一部含む）" },
    { key: "firewood", img: "/feature-maki.jpg", alt: "かごいっぱいの薪と小枝（運営者撮影）", title: "薪は、\n現地で買う。", sub: "薪が買える" },
    { key: "bikeOk", img: "/feature-bike.jpg", alt: "雲海を見下ろす展望台に停めた2台のバイク（運営者撮影）", title: "バイクで、\nふらっと。", sub: "公式にバイク可" },
    { key: "shop", img: "/feature-beer.jpg", alt: "芝生のサイトで飲む一杯（運営者撮影）", title: "芝生で、\nひとり乾杯。", sub: "売店がある" },
  ] as const).map((f) => ({ ...f, n: countMatching(scopedCamps, DEFAULT_FILTERS, { [f.key]: true }) })), [scopedCamps]);

  /** トップの検索バー・「01〜03」から絞り込みを開く。FilterBar が受け取って、該当の段までスクロールする */
  const openFilter = (section: "area" | "budget" | "features") =>
    window.dispatchEvent(new CustomEvent("soro:open-filter", { detail: section }));

  const closeMap = () => {
    setMapOpen(false);
    // 閉じたら開いたボタンへフォーカスを戻す（審査員6）
    requestAnimationFrame(() => mapButtonRef.current?.focus());
  };

  return (
    <>
      {/* Hero（2026-11-05 2回目：短くし、違いを3点の帯で見せる。審査員5・10） */}
      {/*
        トップ（2026-12-17 デザインE・雑誌型。しゅん「E、ただ合格ではない。とりあえずこれで」）。
        明朝の大見出し → 写真 → 検索バー → 「01〜04 探し方」の行。色は生成りと墨の2色だけ。
        写真はしゅん撮影の富士山（人と車のナンバーが写らない範囲で切り出し）
      */}
      <section className="max-w-4xl mx-auto px-4 md:px-8 pt-5 sm:pt-8" aria-label="サイトの紹介">
        <p className="m-0 text-[11px] sm:text-[12px] tracking-[0.2em] text-[#6a6156]">SOLO CAMP GUIDE</p>
        <h1 className="font-mincho mt-1.5 text-[30px] sm:text-[44px] font-extrabold leading-[1.35] text-[#24201b]">
          ひとりで行く、<br />{backedCamp}のキャンプ場。
        </h1>
        <p className="mt-2 text-[13px] sm:text-[14px] text-[#6a6156]">
          神奈川・静岡・山梨・千葉。料金はひとり1泊の総額で、公式ページで確かめたことだけを載せています。
        </p>
      </section>
      <section className="max-w-4xl mx-auto px-4 md:px-8 pt-4">
        <picture>
          <source media="(min-width: 768px)" srcSet="/hero-fuji-1600.jpg" />
          <img
            src="/hero-fuji-m.jpg"
            alt="夕方、山頂が赤く染まった富士山と手前の森（運営者撮影）"
            width={800}
            height={366}
            fetchPriority="high"
            className="block w-full h-[200px] sm:h-[300px] md:h-[360px] object-cover object-[50%_65%]"
          />
        </picture>
      </section>
      {typeTab === "campground" && (
        <section className="max-w-4xl mx-auto px-4 md:px-8 pt-4" aria-label="探し方">
          <button
            type="button"
            onClick={() => openFilter("area")}
            aria-label="エリア・予算・こだわりで探す"
            className="w-full min-h-[60px] rounded-full border border-[#e2d9c8] bg-[#fffcf5] flex items-center gap-3 pl-5 pr-2 text-left"
          >
            <span aria-hidden="true" className="text-[18px]">📍</span>
            <span className="flex-1 flex flex-col">
              <span className="text-[15px] font-bold text-[#24201b]">どこでキャンプする？</span>
              <span className="text-[12px] text-[#6a6156]">エリア ・ 予算 ・ こだわり</span>
            </span>
            <span aria-hidden="true" className="w-11 h-11 rounded-full bg-[#24201b] text-[#fffcf5] flex items-center justify-center text-[18px]">🔍</span>
          </button>
          <ul className="mt-4 border-b border-[#e2d9c8]">
            {([
              ["01", "エリアで探す", "4県から", () => openFilter("area")],
              ["02", "予算で探す", "ひとり1泊", () => openFilter("budget")],
              ["03", "こだわりで探す", "風呂・焚き火・バイク…", () => openFilter("features")],
              ["04", "地図で探す", "ピンから選ぶ", () => setMapOpen(true)],
            ] as [string, string, string, () => void][]).map(([no, label, sub, fn]) => (
              <li key={no} className="border-t border-[#e2d9c8]">
                <button type="button" onClick={fn} className="w-full min-h-[60px] flex items-center gap-3.5 text-left text-[#24201b]">
                  <span className="font-mincho w-9 text-[22px] font-extrabold">{no}</span>
                  <span className="flex-1 text-[16px] font-bold">{label}</span>
                  <span className="text-[12px] sm:text-[13px] text-[#6a6156]">{sub}</span>
                  <span aria-hidden="true" className="pr-1">→</span>
                </button>
              </li>
            ))}
          </ul>
          {/*
            特集（2026-12-17）：しゅん撮影の写真4枚。押すとその条件で絞り込み、一覧までスクロールする。
            件数は絞り込みと同じ countMatching で数える。人の顔・車のナンバーは写っていない範囲で切り出し
          */}
          <h2 className="font-mincho mt-8 mb-3 text-[22px] sm:text-[26px] font-extrabold text-[#24201b]">ひとりの楽しみ方から探す</h2>
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            {features.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  onFiltersChange({ ...DEFAULT_FILTERS, [f.key]: true });
                  requestAnimationFrame(() => document.querySelector('[data-testid="filter-bar"]')?.scrollIntoView({ block: "start" }));
                }}
                className="relative block overflow-hidden bg-[#24201b] text-left"
              >
                <img src={f.img} alt={f.alt} width={600} height={660} loading="lazy" className="block w-full h-[190px] sm:h-[260px] object-cover" />
                <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
                <span className="absolute left-3 right-3 bottom-3 flex flex-col gap-1 text-white">
                  <span className="font-mincho text-[19px] sm:text-[24px] font-extrabold leading-[1.3] whitespace-pre-line">{f.title}</span>
                  <span className="text-[12px] sm:text-[13px] text-white/90">{f.sub}・<b>{f.n}件</b> →</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 種別タブ */}
      <section className="max-w-4xl mx-auto px-4 md:px-8 pb-2">
        <TypeTabs value={typeTab} onChange={(t) => startTransition(() => setTypeTab(t))} counts={typeCounts} />
      </section>

      {/*
        野営地タブではこだわり検索と予算を出さない。
        **野営地には料金が無く（無料開放）、風呂・売店・Wi-Fi といった設備も無い。**
      */}
      {typeTab === "wild" ? (
        <section className="max-w-4xl mx-auto px-4 md:px-8 pb-3">
          <div className="rounded-2xl border border-[#e3c6a6] bg-[#fdf3ea] p-4 sm:p-5">
            <h2 className="font-bold text-[15px] sm:text-[17px] text-[#1c1814] mb-1">この場所について</h2>
            <p className="text-[13px] sm:text-sm font-semibold text-[#7a4a10] mb-2">
              野営地は、管理人や受付がないことが多い自己責任の場所です。初めての一人キャンプなら「キャンプ場」をおすすめします。
            </p>
            <ul className="text-[13px] sm:text-sm leading-relaxed text-[#4a3f35] space-y-1.5 list-disc pl-5">
              <li><b>直火は原則できません。</b>焚き火台を使い、ゴミ・灰はすべて持ち帰ります。</li>
              <li><b>場所ごとに事情が違います。</b>受付のある時期・トイレの有無は各ページで確認してください。</li>
            </ul>
            <details className="mt-2 text-[13px] sm:text-sm text-[#4a3f35]">
              <summary className="min-h-[44px] flex items-center cursor-pointer font-semibold text-[#b5440e]">詳しく読む</summary>
              <ul className="leading-relaxed space-y-1.5 list-disc pl-5">
                <li>予約・料金・チェックインの仕組みがなく、設備も基本的にありません。照明や人目もないことが多いです。</li>
                <li><b>「公認なし」の場所が含まれます。</b>自治体や河川管理者が野営地として管理しているわけではなく、禁止されていないだけの場所です。</li>
                <li><b>増水・高波で状況が変わります。</b>河川敷は上流の雨でも急に増水します。危ないと思ったら引き返してください。</li>
                <li>掲載は場所と現地の制約を調べた記録で、公式発表ではありません。<b>現地の掲示が常に優先します。</b></li>
              </ul>
            </details>
          </div>
        </section>
      ) : (
        <FilterBar
          filters={filters}
          sort={sort}
          onFiltersChange={onFiltersChange}
          onSortChange={onSortChange}
          total={results.length}
          camps={scopedCamps}
          onMapOpen={() => setMapOpen(true)}
        />
      )}

      {/* 結果の見出し行：件数（読み上げ対象）・保存済み・比べる・地図を1行に（スマホで2段になっていた。審査員1・5） */}
      <section className="max-w-4xl mx-auto px-4 md:px-8 pt-3">
        <p className={onlyFavs ? "text-[15px] font-bold text-[#1c1814] mb-1" : "sr-only"} aria-live="polite">
          {tabName} {results.length}件{onlyFavs ? "（保存済み）" : ""}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => startTransition(() => setOnlyFavs((v) => !v))}
            aria-pressed={onlyFavs}
            className={`shrink-0 inline-flex items-center gap-1 min-h-[44px] px-3 rounded-xl border text-[13px] font-semibold transition-colors ${
              onlyFavs ? "bg-[#b5440e] border-[#b5440e] text-white" : "bg-white border-[#d8d0c6] text-[#4a3f35] hover:border-[#b5440e]"
            }`}
          >
            <span aria-hidden="true">{onlyFavs ? "★" : "☆"}</span>保存 {favCount}
          </button>
          {favCount > 0 && (
            <Link href="/saved" className="shrink-0 inline-flex items-center min-h-[44px] px-3 rounded-xl border border-[#d8d0c6] bg-white text-[13px] font-semibold text-[#4a3f35] hover:border-[#b5440e]">
              比べる
            </Link>
          )}
          {typeTab === "campground" && (
            <Link href="/about#sort" className="ml-auto inline-flex items-center min-h-[44px] text-[12px] text-[#6b5d50] underline underline-offset-2 hover:text-[#b5440e]">並び順とは</Link>
          )}
        </div>
      </section>

      {/* 一覧 */}
      <section className="max-w-4xl mx-auto px-4 md:px-8 py-4 sm:py-6" aria-label={`${tabName}の一覧`}>
        {results.length === 0 ? (
          <div className="text-center py-16 text-[#4a3f35]">
            <p className="text-4xl mb-3" aria-hidden="true">🏕</p>
            <p>{onlyFavs && favCount === 0 ? "まだ保存したキャンプ場はありません。カードの「☆保存」で保存できます。" : `条件に合う${tabName}が見つかりませんでした。`}</p>
            {hiddenHits > 0 && (
              <p className="mt-3 text-[13px] leading-relaxed">
                情報確認中の施設には{hiddenHits}件あります。
                <button
                  onClick={() => setShowEvidencePending(true)}
                  className="ml-1 min-h-[44px] font-semibold text-[#b5440e] underline hover:no-underline"
                >
                  含めて表示する
                </button>
              </p>
            )}
            <button
              onClick={() => {
                setFilters(DEFAULT_FILTERS);
                setOnlyFavs(false);
              }}
              className="mt-4 min-h-[44px] px-4 rounded-xl border border-[#b5440e] text-[#b5440e] text-sm font-semibold"
            >
              条件をリセット
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
              {results.slice(0, limit).map((camp) => (
                <CampCard key={camp.id} camp={camp} bathFilterActive={filters.bath} />
              ))}
            </div>
            {limit < results.length && (
              <div ref={sentinelRef} className="mt-6 text-center">
                <button
                  type="button"
                  onClick={() => startMore(() => setLimit((n) => n + PAGE))}
                  aria-busy={morePending}
                  className="min-h-[44px] px-5 rounded-xl border border-[#b5440e] bg-white text-[#b5440e] text-sm font-semibold"
                >
                  {morePending ? "読み込み中…" : `もっと見る（残り${results.length - limit}件）`}
                </button>
              </div>
            )}
          </>
        )}

        {/* 情報確認中の扱い。数字を1つの式で見せる（審査員1・7・10） */}
        <div className="mt-8 rounded-2xl border border-[#e9e2d8] bg-white p-4 text-[13px] leading-relaxed text-[#4a3f35]">
          <p>
            掲載 {totalAll}件 ＝ 情報源を確認できた {backed.length}件 ＋ 情報確認中 {pending.length}件。
            既定では情報源を確認できた施設だけを表示しています。
          </p>
          <button
            onClick={() => setShowEvidencePending((v) => !v)}
            aria-pressed={showEvidencePending}
            className="mt-2 min-h-[44px] px-3 rounded-xl border border-[#b5440e] bg-white text-[13px] font-semibold text-[#b5440e]"
          >
            {showEvidencePending ? "情報源を確認できた施設だけに戻す" : `情報確認中の${pending.length}件も表示する`}
          </button>
        </div>
      </section>

      {/* 地図ボタンは画面の下の真ん中に浮かせる（2026-12-17 デザインE。Hipcamp と同じ置き方） */}
      {!mapOpen && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center pointer-events-none pb-[env(safe-area-inset-bottom)]">
          <button
            ref={mapButtonRef}
            type="button"
            onClick={() => setMapOpen(true)}
            onPointerEnter={() => void import("@/components/MapModal")}
            onFocus={() => void import("@/components/MapModal")}
            className="pointer-events-auto inline-flex items-center gap-2 min-h-[48px] px-5 rounded-full bg-[#24201b] text-[#fffcf5] text-[15px] font-bold shadow-[0_6px_16px_rgba(0,0,0,.25)]"
          >
            <span aria-hidden="true">🗺</span>地図で見る
          </button>
        </div>
      )}
      {mapOpen && <MapModal camps={results} onClose={closeMap} />}
    </>
  );
}

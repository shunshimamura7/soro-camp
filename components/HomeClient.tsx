"use client";

import { Fragment, useState, useMemo, useEffect, useLayoutEffect, useRef, startTransition, useTransition } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { filterAndSort, filterByType, countByType, countMatching, isOffSeasonNow, queryTerms, DEFAULT_FILTERS, FEATURE_FILTER_KEYS, BUDGET_LIMIT } from "@/lib/camp-core";
import { PREF_SLUG, PREF_BY_SLUG } from "@/lib/prefs";
import type { Filters, SortKey, TypeTab } from "@/lib/camp-core";
import type { Campground } from "@/lib/types";
import FilterBar, { budgetText, FEATURE_LABELS } from "@/components/FilterBar";
import ToTop from "@/components/ToTop";
import CampCard from "@/components/CampCard";
import { useFavorites } from "@/components/FavoriteButton";
import { overlayState, overlaysInHistory } from "@/lib/useOverlayHistory";
import Link from "next/link";
import Icon from "@/components/Icon";

const MapModal = dynamic(() => import("@/components/MapModal"), { ssr: false });

/** 最初に描くカードの数と、スクロールで足す数（審査員9：404件一括描画で絞り込みが約1秒固まっていた） */
const PAGE = 40;
/** 詳細から戻ったときの一覧の位置（sessionStorage のキー） */
const LIST_POS_KEY = "soro:list-pos";


type Props = {
  /** 情報源を確認できた施設（既定の一覧）。サーバー側で軽い版に変換済み */
  backed: Campground[];
  /** 情報確認中の施設。「含めて表示」のときだけ使う */
  pending: Campground[];
  /**
   * top：トップ（写真と「どこでキャンプする？」だけ。一覧は出さない）
   * results：/search の一覧ページ（バーと一覧だけ）
   * 2026-12-17 しゅん「絞込みでやったあと、完全別枠に飛べる？」→ 「◯件を表示」で /search へ移る
   */
  mode?: "top" | "results";
  /** トップの数字帯と「県から探す」。ビルド時にデータから数えたもの（app/page.tsx） */
  stats?: TopStats;
};

export type TopStats = {
  /** 掲載（情報源を確認できたキャンプ場。野営地は含めない） */
  listed: number;
  /** そのうち料金を公式で確かめた件数（金額がある・無料と確かめた。要問合せは含めない） */
  priceChecked: number;
  /** データの最終更新日（YYYY-MM-DD） */
  updated: string | null;
  /** 県ごとの件数（0件の県は入れない） */
  prefs: { slug: string; name: string; count: number }[];
};

/**
 * トップの「◯件を表示」から移ってきたときの条件（ページをまたいで残る印）。
 * 移った先はこれで最初から絞り込んだ状態で描く（URL から読み直すまでの一瞬、全件が見えていた）。一番上へ戻すのにも使う
 */
const arrivedFromTop: { current: null | { filters: Filters; sort: SortKey; typeTab: TypeTab; fromMap?: boolean } } = { current: null };

/** 条件を URL のクエリにする（/search で復元できる形） */
function buildQuery(filters: Filters, sort: SortKey, typeTab: TypeTab): string {
  const q = new URLSearchParams();
  if (typeTab === "wild") q.set("tab", "wild");
  const slug = PREF_SLUG[filters.prefecture as keyof typeof PREF_SLUG];
  if (slug) q.set("pref", slug);
  const on = FEATURE_FILTER_KEYS.filter((k) => filters[k]);
  if (on.length) q.set("f", on.join(","));
  if (filters.budgetMax !== null) q.set("budget", String(filters.budgetMax));
  // 名前・地名の検索語（2026-12-25）。前後の空白は落とす
  if (filters.q.trim()) q.set("q", filters.q.trim());
  if (sort !== "soloScore") q.set("sort", sort);
  return q.toString();
}

export default function HomeClient({ backed, pending, mode = "top", stats }: Props) {
  const isTop = mode === "top";
  const router = useRouter();
  const [arrived] = useState(() => (mode === "results" ? arrivedFromTop.current : null));
  const [filters, setFilters] = useState<Filters>(arrived?.filters ?? DEFAULT_FILTERS);
  const [sort, setSort] = useState<SortKey>(arrived?.sort ?? "soloScore");
  const [typeTab, setTypeTab] = useState<TypeTab>(arrived?.typeTab ?? "campground");
  const [mapOpen, setMapOpen] = useState(false);
  /**
   * 地図の「絞り込み」から絞り込みを開いたか（2026-12-24 審査3・6）。決定・×・戻るで地図に戻す。
   * トップの地図から来て一覧ページへ移ったときは、移った先で続きをする（スマホは地図を開く、PC はパネルに「地図で◯件を見る」）
   */
  const [fromMap, setFromMapState] = useState(false);
  /** 同じ瞬間に読む所（トップの goResults）があるので ref にも持つ */
  const fromMapRef = useRef(false);
  const setFromMap = (v: boolean) => {
    fromMapRef.current = v;
    setFromMapState(v);
  };
  /**
   * 閲覧時の月（2026-12-24 審査4・8）。既定の並びで、今月が休業期間と確実に分かる施設を後ろへ回すのに使う。
   * 静的書き出しの HTML は月を決めずに作り（0）、条件の復元と同じ所で入れる（復元が済むまで一覧は隠れているので、並びが入れ替わる様子は見えない）
   */
  const [month, setMonth] = useState(0);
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
  const results = useMemo(() => filterAndSort(scopedCamps, effectiveFilters, sort, month), [scopedCamps, effectiveFilters, sort, month]);
  /** 今月が休業期間の施設が始まる位置（既定の並びのとき、その手前に区切りを1行出す）。無ければ -1 */
  const offSeasonFrom = useMemo(() => {
    if (sort !== "soloScore" || !month) return -1;
    const i = results.findIndex((c) => isOffSeasonNow(c, month));
    return i > 0 ? i : -1;
  }, [results, sort, month]);
  /** カードの設備の行で先頭に出す、絞り込み中の条件 */
  const activeFeatureKeys = useMemo(() => FEATURE_FILTER_KEYS.filter((k) => effectiveFilters[k]), [effectiveFilters]);


  /**
   * 条件を URL に残す（2026-11-05 審査員10：「静岡・風呂あり・¥2,000以下」を共有・ブックマークできなかった）。
   * 読み込み時に復元し、変わったら replaceState で書き換える（履歴は増やさない）
   */
  /**
   * 一覧はトップでは出さない（2026-12-17 しゅん「トップ画面のここから下削除。絞込みで選ぶから表示しなくていい」）。
   * 絞り込みで「◯件を表示」を押すか、条件を変えるか、条件つきの URL で来たときに出す
   */
  const showList = !isTop;
  const restored = useRef(false);
  /**
   * 条件の復元が終わるまで一覧を見せない（2026-12-24 審査10）。
   * 以前は /search?pref=yamanashi を開くと、条件を読む前の全件（千葉が先頭）が一瞬出て、山梨だけに丸ごと入れ替わっていた
   * （CLS 390px 0.881 / 1280px 0.600）。HTML を読んだ時点では app/search/page.tsx の小さなスクリプトが
   * <html data-restoring> を付け、ページ内の移動（詳細から戻る等）ではここで付ける。描く前に付けて、復元後に描く前に外す。
   */
  const [restoreDone, setRestoreDone] = useState(false);
  useLayoutEffect(() => {
    if (isTop) return;
    const html = document.documentElement;
    if (!restoreDone) {
      // 条件が無くても付ける（今月休業の施設を後ろへ回す並び替えが、復元と同時に入るため）
      html.dataset.restoring = "1";
      return;
    }
    delete html.dataset.restoring;
  }, [isTop, restoreDone]);
  useEffect(() => () => { delete document.documentElement.dataset.restoring; }, []);
  useEffect(() => {
    if (isTop || !arrived) return;
    arrivedFromTop.current = null;
    // トップのシートが閉じるときに元のスクロール位置へ戻す処理が、移った先にも効いてしまうので、ここで一番上へ
    const html = document.documentElement;
    const prev = html.style.scrollBehavior;
    html.style.scrollBehavior = "auto";
    window.scrollTo(0, 0);
    html.style.scrollBehavior = prev;
  }, [isTop, arrived]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const next: Filters = { ...DEFAULT_FILTERS };
    const pref = q.get("pref");
    if (pref && PREF_BY_SLUG[pref]) next.prefecture = PREF_BY_SLUG[pref];
    for (const k of (q.get("f") ?? "").split(",")) if ((FEATURE_FILTER_KEYS as string[]).includes(k)) (next as Record<string, unknown>)[k] = true;
    /*
      予算。0円（無料のみ）も条件（2026-12-25 審査3）。以前は `b > 0` で読んでいたため、/search?budget=0 を
      再読み込み・共有すると条件が消えて全件に戻っていた。budget が無い・数字でない・負のときだけ条件なし。
      スライダーの上限（BUDGET_LIMIT）以上は「上限なし」と同じ扱い
    */
    const rawBudget = q.get("budget");
    const b = rawBudget === null || rawBudget.trim() === "" ? NaN : Number(rawBudget);
    if (Number.isFinite(b) && b >= 0 && b < BUDGET_LIMIT) next.budgetMax = b;
    const word = (q.get("q") ?? "").trim().slice(0, 40);
    if (word) next.q = word;
    setFilters(next);
    if (q.get("sort") === "priceAsc") setSort("priceAsc");
    if (q.get("tab") === "wild") setTypeTab("wild");
    // 昔の共有リンク（/?pref=… など）はトップに来るので、一覧ページへ移す
    if (isTop) {
      if (q.toString()) router.replace(`/search?${q.toString()}`);
      return;
    }
    restored.current = true;
    setMonth(new Date().getMonth() + 1);
    setRestoreDone(true);
    // トップの地図の「絞り込み」から来た：スマホは地図を開き直す。PC はパネルに「地図で◯件を見る」を出す（?open=1 でパネルが開く）
    if (arrived?.fromMap) {
      if (q.get("open")) setFromMap(true);
      else setMapOpen(true);
    }
    // トップ（PC）の「どこでキャンプする？」から来たら、パネルを開いておく
    if (q.get("open")) requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("soro:open-filter", { detail: "type" })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** いまの条件の URL。シートを開いている間は「シートの履歴」の URL だけが書き換わるので、閉じたあと合わせ直すのにも使う */
  const currentUrlRef = useRef("");
  useEffect(() => {
    const qs = buildQuery(filters, sort, typeTab);
    currentUrlRef.current = qs ? `/search?${qs}` : "/search";
    if (!restored.current) return;
    const url = currentUrlRef.current;
    // シート・地図の印（overlays）は残す。消すと「戻る」でシートが閉じずにページを離れる
    if (url !== window.location.pathname + window.location.search) history.replaceState(overlayState(), "", url);
  }, [filters, sort, typeTab]);
  /**
   * 戻る・進むのあと（2026-12-24）。
   * - シートを開いたまま条件を変えると、書き換わるのはシートの履歴の URL だけ。閉じて戻った先は古い条件の URL なので合わせ直す
   * - 進むで地図の履歴に戻ってきたら地図を開き直す
   */
  useEffect(() => {
    const onPop = () => {
      if (!isTop && restored.current && window.location.pathname.replace(/\/$/, "") === "/search") {
        const url = currentUrlRef.current;
        if (url && url !== window.location.pathname + window.location.search) history.replaceState(overlayState(), "", url);
      }
      if (overlaysInHistory().includes("map")) setMapOpen(true);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [isTop]);
  /** 地図から詳細へ行って戻ってきたら、地図を開き直す（履歴に地図の印が残っている） */
  useEffect(() => {
    if (overlaysInHistory().includes("map")) setMapOpen(true);
  }, []);

  /**
   * トップでは一覧ページを先に読み込んでおく（2026-12-17 しゅん「検索すると、すぐジャンプしない」）。
   * 一覧ページのデータは圧縮後で約130KBあり、押してから取りに行くとスマホで待たされていた
   */
  useEffect(() => {
    // 一覧ページでは地図の部品を先に読んでおく（押してから取りに行くと、遅い回線で数秒開かない）
    const go = isTop ? () => router.prefetch("/search") : () => void import("@/components/MapModal");
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(go);
    else setTimeout(go, 1500);
  }, [isTop, router]);

  /** トップで「◯件を表示」を押したら、一覧ページへ移る */
  const goResults = (open = false) => {
    const qs = buildQuery(filters, sort, typeTab);
    const params = new URLSearchParams(qs);
    if (open) params.set("open", "1");
    const s2 = params.toString();
    // シートは閉じずに、そのまま一覧ページへ移る（2026-12-17 しゅん「押す→すぐ切り替わらない。一瞬おかしい」）。
    // 先にシートを閉じると、トップの写真が一瞬見えてから切り替わっていた。移った先は一番上から見せる（下の arrivedFromTop）
    arrivedFromTop.current = { filters, sort, typeTab, fromMap: fromMapRef.current };
    const href = s2 ? `/search?${s2}` : "/search";
    // シートから来たときは、シートの履歴を一覧ページで上書きする（戻る1回でトップへ。シートの分で止まらない）
    if (overlaysInHistory().length > 0) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  };

  const [morePending, startMore] = useTransition();

  /**
   * 条件が変わったら先頭から描き直す。
   * 以前は results（配列）が作り直されるたびに戻していたため、読み込み直後に保存リストや URL の条件を
   * 読み直しただけ（中身は同じ）で40件に戻り、下へ進んでも続きが出なくなっていた（2026-12-17 点検で発見）
   */
  const resetKey = JSON.stringify([effectiveFilters, sort, typeTab, onlyFavs, showEvidencePending]);

  /**
   * 詳細ページから「戻る」で一覧に戻ったとき、見ていた位置と読み込んだ件数を戻す（2026-12-18 総点検）。
   * 以前は毎回40件・ほぼ先頭に戻され、41件目より下を見ていた人は押し直しになっていた。
   * 一覧のカードを押した瞬間に「条件（resetKey）・読み込んだ件数・スクロール位置」を sessionStorage に置き、
   * **条件が同じに揃ったときだけ**復元する。読み込み直後は URL の条件を読む前の既定値で一度描かれるので、
   * 最初の描画で戻すと、条件が揃った瞬間の「40件に戻す」で上書きされていた。
   */
  const restoreRef = useRef<{ key: string; limit: number; href: string; top: number } | null | undefined>(undefined);
  const scrollToRef = useRef<{ href: string; top: number; limit: number } | null>(null);
  /**
   * スクロール量の数字ではなく「押したカード」と「そのカードが画面の上から何pxにあったか」を覚える。
   * カードは画面外の描画を省く（CampCard の content-visibility）ので、戻った直後は上のカードが仮の高さで並び、
   * 数字だけ戻すと別の場所に着いていた（2026-12-18 総点検で発見。1280px で約3,800pxずれた）
   */
  const saveListPos = (a: HTMLElement) => {
    if (isTop) return;
    try {
      const href = a.getAttribute("href") || "";
      const card = a.closest("article") || a;
      sessionStorage.setItem(LIST_POS_KEY, JSON.stringify({ key: resetKey, limit, href, top: card.getBoundingClientRect().top }));
    } catch { /* ストレージが使えない環境では何もしない */ }
  };
  useEffect(() => {
    if (!isTop && restoreRef.current === undefined) {
      try {
        restoreRef.current = JSON.parse(sessionStorage.getItem(LIST_POS_KEY) || "null");
        sessionStorage.removeItem(LIST_POS_KEY);
      } catch { restoreRef.current = null; }
      // 条件が揃わないまま残らないように、少ししたら捨てる
      setTimeout(() => { restoreRef.current = null; }, 4000);
    }
    const r = restoreRef.current;
    if (r && r.key === resetKey) {
      restoreRef.current = null;
      const want = Math.max(PAGE, r.limit);
      scrollToRef.current = { href: r.href, top: r.top, limit: want };
      setLimit(want);
      return;
    }
    setLimit(PAGE);
  }, [resetKey, isTop]);
  useEffect(() => {
    const t = scrollToRef.current;
    // 件数が戻ってから（件数が変わらないときは resetKey の変化で）位置を戻す
    if (!t || limit < t.limit) return;
    scrollToRef.current = null;
    // カードが描かれてから、押したカードが同じ高さに来るように戻す。近くのカードが描かれると高さが変わるので合わせ直す
    const align = () => {
      const a = document.querySelector(`article a[href="${CSS.escape(t.href)}"]`);
      const card = a?.closest("article");
      if (card) window.scrollTo(0, card.getBoundingClientRect().top + window.scrollY - t.top);
    };
    // 位置がずれなくなるまで（最大40フレーム、3フレーム続けて動かなければ終わり）合わせ続ける
    let frames = 0, still = 0, last = NaN;
    const loop = () => {
      align();
      const a = document.querySelector(`article a[href="${CSS.escape(t.href)}"]`);
      const now = a?.closest("article")?.getBoundingClientRect().top ?? NaN;
      still = Math.abs(now - last) < 1 ? still + 1 : 0;
      last = now;
      if (++frames < 40 && still < 3) requestAnimationFrame(loop);
      else delete document.documentElement.dataset.listRestore;
    };
    // 合わせている間はカードの描画の省略を止める（globals.css の html[data-list-restore]）。
    // 省略したままだと、上のカードが後から描かれて高さが変わり、3列表示では1行ぶんずれていた
    document.documentElement.dataset.listRestore = "1";
    requestAnimationFrame(() => requestAnimationFrame(loop));
  }, [limit, resetKey]);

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
  }, [limit, results.length, showList]);

  /** いまの条件に合うが、根拠URLがないので隠れている件数。0件のときに切り替えを案内する */
  const hiddenHits = useMemo(() => {
    if (showEvidencePending) return 0;
    return countMatching(filterByType(pending, typeTab), effectiveFilters);
  }, [showEvidencePending, typeTab, effectiveFilters, pending]);

  /**
   * 0件のときに出す「この条件を外すと◯件」（2026-12-25）。条件を1つだけ外した件数を、一覧と同じ判定で数える。
   * 外しても0件のものは出さない。件数の多い順
   */
  const relaxOptions = useMemo(() => {
    if (results.length > 0 || typeTab === "wild") return [];
    const f = effectiveFilters;
    const cands: { key: string; label: string; next: Filters }[] = [];
    if (queryTerms(f.q).length > 0) cands.push({ key: "q", label: `「${f.q.trim()}」`, next: { ...f, q: "" } });
    if (f.prefecture !== DEFAULT_FILTERS.prefecture) cands.push({ key: "pref", label: f.prefecture, next: { ...f, prefecture: DEFAULT_FILTERS.prefecture } });
    if (f.budgetMax !== null) cands.push({ key: "budget", label: `予算 ${budgetText(f.budgetMax)}`, next: { ...f, budgetMax: null } });
    for (const k of FEATURE_FILTER_KEYS) if (f[k]) cands.push({ key: k, label: FEATURE_LABELS[k] ?? k, next: { ...f, [k]: false } });
    return cands
      .map((c) => ({ ...c, count: countMatching(scopedCamps, c.next) }))
      .filter((c) => c.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [results.length, typeTab, effectiveFilters, scopedCamps]);
  const activeConditionTotal =
    FEATURE_FILTER_KEYS.filter((k) => effectiveFilters[k]).length +
    (effectiveFilters.prefecture !== DEFAULT_FILTERS.prefecture ? 1 : 0) +
    (effectiveFilters.budgetMax !== null ? 1 : 0) +
    (queryTerms(effectiveFilters.q).length > 0 ? 1 : 0);

  const totalAll = backed.length + pending.length;
  const backedCamp = filterByType(backed, "campground").length;
  // 「料金を公式で確認」は金額が出ているものだけ（県別ページと同じ数え方。審査員7）
  const tabName = typeTab === "wild" ? "野営地" : "キャンプ場";
  const favCount = favs.length;

  const onFiltersChange = (f: Filters) => startTransition(() => setFilters(f));
  const onSortChange = (s: SortKey) => startTransition(() => setSort(s));

  /**
   * 写真のギャラリー（2026-12-17 しゅん「ここは写真と文字だけでいい。クリックしても飛ばなくていい。あくまでデザイン」）。
   * 押しても絞り込まない。写真はすべて運営者撮影（車のナンバーが写る部分は切り落とし、色はそのまま）。wide は横いっぱい
   */
  const gallery: { img: string; alt: string; title: string; wide: boolean; webp: number[]; sizes: string }[] = [
    { img: "/feature-field.jpg", alt: "晴れた日、見晴らしのいい芝のサイトに停めたバイク（運営者撮影）", title: "芝の上で、\n風を待つ。", wide: false, webp: [480, 900], sizes: "(min-width: 768px) 410px, 71vw" },
    { img: "/feature-yamanaka.jpg", alt: "冬の快晴、山中湖の湖畔から見た雪の富士山（運営者撮影）", title: "冬の、\n富士。", wide: false, webp: [480, 900], sizes: "(min-width: 768px) 410px, 49vw" },
    { img: "/feature-misaki.jpg", alt: "青い海に突き出た岩山と、遠くに雪をかぶった富士山（運営者撮影）", title: "海と岩と、遠くに富士。", wide: true, webp: [480, 960], sizes: "(min-width: 768px) 832px, 92vw" },
    { img: "/feature-takibi.jpg", alt: "夜、丸太の上で燃える焚き火（運営者撮影）", title: "夜の、\n焚き火。", wide: false, webp: [480, 600], sizes: "(min-width: 768px) 410px, 44vw" },
    { img: "/feature-maki.jpg", alt: "かごいっぱいの薪と小枝（運営者撮影）", title: "薪は、\n現地で。", wide: false, webp: [480, 600], sizes: "(min-width: 768px) 410px, 44vw" },
    { img: "/feature-onsen-umi.jpg", alt: "岩場の上、海を見下ろす露天風呂（運営者撮影）", title: "海を見ながら、湯に浸かる。", wide: true, webp: [480, 960], sizes: "(min-width: 768px) 832px, 92vw" },
    { img: "/feature-meshi.jpg", alt: "トレーにのせた霜降りの牛肉（運営者撮影）", title: "ひとり飯は、\nいい肉で。", wide: false, webp: [480, 900], sizes: "(min-width: 768px) 499px, 93vw" },
    { img: "/feature-beer.jpg", alt: "芝生のサイトで飲む一杯（運営者撮影）", title: "芝生で、\n乾杯。", wide: false, webp: [480, 600], sizes: "(min-width: 768px) 410px, 44vw" },
    { img: "/hero-fuji-1600.jpg", alt: "夕方、山頂が赤く染まった富士山と手前の森（運営者撮影）", title: "夕方、山が染まる。", wide: true, webp: [960, 1600], sizes: "(min-width: 768px) 984px, 168vw" },
  ];
  /** 同じ写真の WebP（scripts/make-webp-2026-12-24.py で書き出し。色は変えていない）。sizes は枠いっぱいに切り抜いたときの表示幅 */
  const webpSet = (img: string, ws: number[]) => ws.map((w) => `${img.replace(/\.jpg$/, "")}-${w}.webp ${w}w`).join(", ");

  /** トップの検索バー・「01〜03」から絞り込みを開く。FilterBar が受け取って、該当の段までスクロールする */
  const openFilter = (section: "type" | "area" | "budget" | "features") =>
    window.dispatchEvent(new CustomEvent("soro:open-filter", { detail: section }));

  /**
   * 絞り込みを閉じたあと地図を開き直す。×や「◯件を表示」で閉じたときは、シートの分の履歴を戻している最中なので、
   * 戻りきってから開く（先に開くと、地図の分の履歴まで戻されて閉じてしまう）
   */
  const reopenMap = () => {
    setFromMap(false);
    if (!overlaysInHistory().includes("filter")) {
      setMapOpen(true);
      return;
    }
    let fired = false;
    const fire = () => {
      if (fired) return;
      fired = true;
      window.removeEventListener("popstate", fire);
      setMapOpen(true);
    };
    window.addEventListener("popstate", fire);
    setTimeout(fire, 500);
  };

  const closeMap = () => {
    setMapOpen(false);
    // 閉じたら開いたボタンへフォーカスを戻す（審査員6）
    requestAnimationFrame(() => mapButtonRef.current?.focus());
  };

  return (
    <>
      {isTop ? (
        <>
      {/*
        トップは 2026-12-17 の版に戻した（しゅん 2026-12-25「トップ画面は前のバージョンがいい」）。
        12-24 のリニューアルで入れた横書きの大見出し・数字帯・県タイル・「条件で探す」はやめた。
        前の版との違いは、絵文字を線アイコンにしたこと（サイト全体で絵文字をやめたため）、写真の WebP、案内文に東京を足したことだけ。
        ヒーロー（2026-12-17 写真見本の C 案。しゅん「C」）：しゅん撮影の夕暮れの焚き火を全面に敷き、明朝の縦書きで「火を見て、ひとり。」。
      */}
      <section className="max-w-4xl mx-auto md:px-8 md:pt-6" aria-label="サイトの紹介">
        <div className="relative h-[520px] sm:h-[560px] overflow-hidden bg-[#0e0d0b]">
          <picture>
            <source media="(min-width: 768px)" type="image/webp" srcSet="/hero-night-1600-960.webp 960w, /hero-night-1600-1600.webp 1600w" sizes="832px" />
            <source media="(min-width: 768px)" srcSet="/hero-night-1600.jpg" />
            <source type="image/webp" srcSet="/hero-night-m-800.webp" />
            <img
              src="/hero-night-m.jpg"
              alt="夕暮れ、遠くに街の灯りが見える芝のサイトで燃える焚き火とランタン（運営者撮影）"
              width={800}
              height={1053}
              fetchPriority="high"
              className="absolute inset-0 w-full h-full object-cover object-[60%_50%]"
            />
          </picture>
          <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/60" />
          <p className="absolute left-4 sm:left-6 top-[18px] m-0 text-[12px] tracking-[0.2em] text-white">SOLO CAMP GUIDE</p>
          <h1 className="font-mincho absolute right-5 sm:right-8 top-14 m-0 [writing-mode:vertical-rl] whitespace-nowrap text-[34px] sm:text-[42px] font-extrabold leading-[1.5] tracking-[0.08em] text-white [text-shadow:0_1px_8px_rgba(0,0,0,.5)]">
            火を見て、ひとり。
            <span className="sr-only">神奈川・静岡・山梨・千葉・東京のソロキャンプ場ガイド</span>
          </h1>
          <p className="absolute left-4 sm:left-6 right-[96px] bottom-[18px] m-0 text-[13px] sm:text-[14px] leading-[1.7] text-white [text-shadow:0_1px_6px_rgba(0,0,0,.6)]">
            神奈川・静岡・山梨・千葉・東京の、ひとりで行けるキャンプ場{backedCamp}件。料金はひとり1泊の総額で、公式ページで確かめたものだけ。
          </p>
        </div>
      </section>
      {/*
        地図ボタン（2026-12-17）。画面の下に浮かせていたが、しゅん「ずっとあるから、どこでキャンプするの上に置いて」。
        野営地タブでも使うので、タブに関係なく出す
      */}
      <section className="max-w-4xl mx-auto px-4 md:px-8 pt-4">
        <button
          ref={mapButtonRef}
          type="button"
          onClick={() => setMapOpen(true)}
          onPointerEnter={() => void import("@/components/MapModal")}
          onFocus={() => void import("@/components/MapModal")}
          className="w-full inline-flex items-center justify-center gap-2 min-h-[52px] rounded-full bg-[#24201b] text-[#fffcf5] text-[15px] font-bold"
        >
          <Icon name="map" size={20} />地図で見る
        </button>
      </section>
        <section className="max-w-4xl mx-auto px-4 md:px-8 pt-3" aria-label="探し方">
          <button
            type="button"
            onClick={() => openFilter("type")}
            aria-label="種類・エリア・予算・こだわりで探す"
            className="w-full min-h-[60px] rounded-full border border-[#e2d9c8] bg-[#fffcf5] flex items-center gap-3 pl-5 pr-2 text-left"
          >
            <Icon name="pin" size={20} className="text-[#24201b] shrink-0" />
            <span className="flex-1 flex flex-col">
              <span className="text-[15px] font-bold text-[#24201b]">どこでキャンプする？</span>
              <span className="text-[12px] text-[#6a6156]">種類 ・ エリア ・ 予算 ・ こだわり</span>
            </span>
            <span aria-hidden="true" className="w-11 h-11 rounded-full bg-[#24201b] text-[#fffcf5] flex items-center justify-center"><Icon name="search" size={20} /></span>
          </button>
          <h2 className="font-mincho mt-7 mb-3 text-[22px] sm:text-[26px] font-extrabold text-[#24201b]">ひとりの楽しみ方</h2>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 mb-8">
            {gallery.map((g) => (
              <figure key={g.img} className={`relative m-0 overflow-hidden bg-[#24201b] ${g.wide ? "col-span-2" : ""}`}>
                <picture>
                  <source type="image/webp" srcSet={webpSet(g.img, g.webp)} sizes={g.sizes} />
                  <img src={g.img} alt={g.alt} width={600} height={660} loading="lazy" decoding="async" className={`block w-full object-cover ${g.wide ? "h-[200px] sm:h-[300px]" : "h-[190px] sm:h-[260px]"}`} />
                </picture>
                <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/5 to-transparent" />
                <figcaption className="font-mincho absolute left-3 right-3 bottom-3 text-white text-[19px] sm:text-[24px] font-extrabold leading-[1.3] whitespace-pre-line">{g.title}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        </>
      ) : (
        <h1 className="sr-only">ソロキャンプ場を探す</h1>
      )}

      {/*
        野営地タブではこだわり検索と予算を出さない。
        **野営地には料金が無く（無料開放）、風呂・売店・Wi-Fi といった設備も無い。**
      */}
      <FilterBar
        filters={filters}
        sort={sort}
        onFiltersChange={onFiltersChange}
        onSortChange={onSortChange}
        total={results.length}
        camps={scopedCamps}
        onMapOpen={() => setMapOpen(true)}
        typeTab={typeTab}
        onTypeTabChange={(t) => startTransition(() => setTypeTab(t))}
        onApply={isTop ? () => goResults(window.matchMedia("(min-width: 768px)").matches) : undefined}
        jumpOnApply={!isTop}
        closeOnApply={!isTop}
        hideBar={isTop}
        mapReturn={fromMap}
        onMapReturn={reopenMap}
        typeCounts={typeCounts}
        savedCount={favCount}
      />
      {showList && typeTab === "wild" && (
        <section className="max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-8 pt-3">
          <div className="rounded-[4px] border border-[#e3c6a6] bg-[#fbeee2] p-4 sm:p-5">
            <h2 className="font-mincho text-[19px] leading-[1.4] text-[#1c1915] mb-2">この場所について</h2>
            <p className="text-[14px] font-bold text-[#7a4a10] mb-2">
              野営地は、管理人や受付がないことが多い自己責任の場所です。初めての一人キャンプなら「キャンプ場」をおすすめします。
            </p>
            <ul className="text-[14px] leading-relaxed text-[#3d342b] space-y-1.5 list-disc pl-5">
              <li><b>直火は原則できません。</b>焚き火台を使い、ゴミ・灰はすべて持ち帰ります。</li>
              <li><b>場所ごとに事情が違います。</b>受付のある時期・トイレの有無は各ページで確認してください。</li>
            </ul>
            <details className="mt-2 text-[14px] text-[#3d342b]">
              <summary className="min-h-[44px] flex items-center cursor-pointer font-bold text-[#a8400c]">詳しく読む</summary>
              <ul className="leading-relaxed space-y-1.5 list-disc pl-5">
                <li>予約・料金・チェックインの仕組みがなく、設備も基本的にありません。照明や人目もないことが多いです。</li>
                <li><b>「公認なし」の場所が含まれます。</b>自治体や河川管理者が野営地として管理しているわけではなく、禁止されていないだけの場所です。</li>
                <li><b>増水・高波で状況が変わります。</b>河川敷は上流の雨でも急に増水します。危ないと思ったら引き返してください。</li>
                <li>掲載は場所と現地の制約を調べた記録で、公式発表ではありません。<b>現地の掲示が常に優先します。</b></li>
              </ul>
            </details>
          </div>
        </section>
      )}

      {/*
        「☆保存 N ／ 並び順とは」の段は削除（2026-12-17 しゅん「ここから下削除」）。
        絞り込みバーのすぐ下から一覧が始まる。保存したものはバーの右の「★ N」から /saved で見る
      */}
      <p className="sr-only" aria-live="polite">{tabName} {results.length}件</p>

      {showList && (
        <>
      {/* 一覧 */}
      <section data-list-section className="max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-8 py-4 sm:py-6" aria-label={`${tabName}の一覧`} onClickCapture={(e) => { const a = (e.target as HTMLElement).closest<HTMLElement>('a[href^="/camp/"]'); if (a) saveListPos(a); }}>
        {results.length === 0 ? (
          <div className="text-center py-16 text-[#4a3f35]">
            <p className="text-[16px]">{onlyFavs && favCount === 0 ? "まだ保存したキャンプ場はありません。カードの右上の「保存」で保存できます。" : `条件に合う${tabName}が見つかりませんでした。`}</p>
            {/*
              0件のとき（2026-12-25 審査3）：全部消す「条件をリセット」だけでなく、条件を1つ外すと何件になるかを条件ごとに出す。
              件数は一覧と同じ判定（countMatching）。外しても0件のままの条件は出さない
            */}
            {relaxOptions.length > 0 && (
              <div data-testid="zero-relax" className="mt-5 mx-auto max-w-[420px] text-left">
                <p className="m-0 mb-2 text-[14px] font-bold text-[#1c1915]">条件を1つ外すと見つかります</p>
                <ul className="m-0 p-0 list-none flex flex-col gap-2">
                  {relaxOptions.map((o) => (
                    <li key={o.key}>
                      <button
                        type="button"
                        onClick={() => onFiltersChange(o.next)}
                        className="w-full min-h-[48px] px-5 py-2 rounded-full border border-[#1c1915] bg-[#fffdf8] flex items-center justify-between gap-3 text-left text-[14px] text-[#1c1915] hover:bg-[#efe7d9] transition-colors"
                      >
                        <span className="min-w-0 [overflow-wrap:anywhere]"><b>{o.label}</b> を外す</span>
                        <span className="shrink-0 font-bold tabular-nums">{o.count}件</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {relaxOptions.length === 0 && activeConditionTotal > 1 && (
              <p className="mt-3 text-[14px] leading-relaxed">条件を1つ外しただけでは見つかりません。下のボタンですべて解除してください。</p>
            )}
            {hiddenHits > 0 && (
              <p className="mt-3 text-[14px] leading-relaxed">
                情報確認中の施設には{hiddenHits}件あります。
                <button
                  onClick={() => setShowEvidencePending(true)}
                  className="ml-1 min-h-[44px] font-bold text-[#a8400c] underline hover:no-underline"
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
              className="mt-4 min-h-[44px] px-5 rounded-full border border-[#1c1915] text-[#1c1915] text-[14px] font-bold"
            >
              {relaxOptions.length > 0 ? "条件をすべて解除" : "条件をリセット"}
            </button>
          </div>
        ) : (
          <div className="relative">
            {/* 料金の但し書きは一覧の上に1回だけ（各カードの「公式で確認」バッジはやめた。審査2）。未確認のカードだけ「料金 要確認」と出る */}
            {typeTab !== "wild" && <p className="m-0 mb-3 text-[12px] text-[#5e5246]">料金はすべて、公式で確かめたひとり1泊の総額</p>}
            {/* 条件の復元中は一覧を隠し（場所は取ったまま）、同じ位置に骨組みを出す（globals.css html[data-restoring]） */}
            <div data-list-grid className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
              {results.slice(0, limit).map((camp, i) => (
                <Fragment key={camp.id}>
                  {i === offSeasonFrom && (
                    <p data-offseason-divider className="col-span-full m-0 pt-4 text-[14px] text-[#5e5246] border-t border-[#e2d9c8]">
                      ここから下は、{month}月が休業期間の施設
                    </p>
                  )}
                  <CampCard camp={camp} activeFilters={activeFeatureKeys} />
                </Fragment>
              ))}
            </div>
            <div data-list-skeleton aria-hidden="true" className="absolute inset-x-0 top-0 hidden grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-[240px] rounded-[4px] border border-[#e2d9c8] bg-[#fffdf8] p-4">
                  {i === 0 && <p className="text-[14px] text-[#5e5246]">読み込み中…</p>}
                </div>
              ))}
            </div>
            {limit < results.length && (
              <div ref={sentinelRef} className="mt-6 text-center">
                <button
                  type="button"
                  onClick={() => startMore(() => setLimit((n) => n + PAGE))}
                  aria-busy={morePending}
                  className="min-h-[48px] px-6 rounded-full border border-[#1c1915] bg-transparent text-[#1c1915] text-[14px] font-bold"
                >
                  {morePending ? "読み込み中…" : `もっと見る（残り${results.length - limit}件）`}
                </button>
              </div>
            )}
          </div>
        )}

        {/* 情報確認中の扱い。数字を1つの式で見せる（審査員1・7・10） */}
        <div className="mt-8 rounded-[4px] border border-[#e2d9c8] bg-[#fffdf8] p-4 text-[14px] leading-relaxed text-[#3d342b]">
          <p>
            掲載 {totalAll}件 ＝ 情報源を確認できた {backed.length}件 ＋ 情報確認中 {pending.length}件。
            既定では情報源を確認できた施設だけを表示しています。
          </p>
          <button
            onClick={() => setShowEvidencePending((v) => !v)}
            aria-pressed={showEvidencePending}
            className="mt-2 min-h-[44px] px-4 rounded-full border border-[#1c1915] bg-transparent text-[14px] font-bold text-[#1c1915]"
          >
            {showEvidencePending ? "情報源を確認できた施設だけに戻す" : `情報確認中の${pending.length}件も表示する`}
          </button>
        </div>
      </section>
        </>
      )}

      {/* 長い一覧の「上へ」（2026-12-25 審査7）。地図を開いている間は出さない（地図の現在地ボタンと同じ右下になる） */}
      {showList && !mapOpen && <ToTop />}

      {mapOpen && (
        <MapModal
          camps={results}
          onClose={closeMap}
          filters={filters}
          typeTab={typeTab}
          onOpenFilters={() => {
            setFromMap(true);
            openFilter("type");
          }}
          onResetFilters={() => onFiltersChange({ ...DEFAULT_FILTERS, prefecture: filters.prefecture })}
        />
      )}
    </>
  );
}

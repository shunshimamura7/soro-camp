"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import type { Campground } from "@/lib/types";
import { useFavorites, removeFavorite } from "@/components/FavoriteButton";

const MapModal = dynamic(() => import("@/components/MapModal"), { ssr: false });

/**
 * 保存した施設（2026-12-17 作り直し。しゅん「保存したものを見るの見にくい。工夫して」）。
 *
 * 以前は最大4件の横長の表だけで、スマホでは1列半しか見えず横に動かす必要があった。名前も表と一緒に流れて消えた。
 * - 「一覧」：保存したものを全部、要点だけのカードで。詳しく／予約／外す をその場で
 * - 「比べる」：選んだ施設（スマホは2件、PCは4件まで）を、画面の幅に収まる表で。名前は上に貼りつく。「違うところだけ」で絞れる
 * - 地図：保存したものだけをピンで
 * - `?ids=a,b,c` で共有できる（共有で開いたときは、自分の保存は書き換えない）
 * 値は一覧と同じデータ（公式で確認できたもの）だけで、未確認は「未確認」「記載なし」と書く
 */

function priceText(c: Campground) {
  if (c.type === "wild") return "無料";
  if (c.priceVerified !== true || c.priceMin <= 0) return "未確認";
  return c.priceMax > c.priceMin ? `¥${c.priceMin.toLocaleString()}〜¥${c.priceMax.toLocaleString()}` : `¥${c.priceMin.toLocaleString()}`;
}
const yn = (v: boolean | undefined, yes = "あり", no = "なし") => (v === true ? yes : v === false ? no : "未確認");
const MUTED = /^(未確認|記載なし|未記録)$/;

const ROWS: [string, (c: Campground) => string][] = [
  ["ソロ1名1泊", priceText],
  ["チェックイン", (c) => { const x = c.officialFacts?.checkin; return x ? [x.in && `IN ${x.in}`, x.out && `OUT ${x.out}`].filter(Boolean).join(" ／ ") : "記載なし"; }],
  ["営業期間", (c) => (c.season.includes("要確認") ? "未確認" : c.season)],
  ["風呂（場内）", (c) => yn(c.features.bath)],
  ["シャワー", (c) => yn(c.features.shower)],
  ["トイレ", (c) => (!c.features.toilet || /不明|要確認/.test(c.features.toilet) ? "未確認" : c.features.toilet)],
  ["焚き火", (c) => yn(c.features.bonfire, "可", "不可")],
  ["直火", (c) => c.officialFacts?.jikabi?.status ?? "記載なし"],
  ["薪の販売", (c) => yn(c.features.firewood)],
  ["バイク", (c) => c.officialFacts?.bike?.status ?? "記載なし"],
  ["管理人", (c) => c.officialFacts?.manager?.status ?? "記載なし"],
  ["夜の出入り", (c) => (c.officialFacts?.nightGate ? "夜は出入口を閉める" : "記載なし")],
  ["ソロ向け", (c) => c.officialFacts?.solo?.status ?? "記載なし"],
  ["区画と地面", (c) => (c.officialFacts?.ground ? [c.officialFacts.ground.status, c.officialFacts.ground.surface].filter(Boolean).join("・") : "記載なし")],
  ["アクセス", (c) => c.officialFacts?.access?.status ?? "記載なし"],
  ["女性向け", (c) => c.officialFacts?.women?.status ?? "記載なし"],
  ["予約", (c) => c.features.reservation || "未確認"],
  ["確認した日", (c) => (c.lastVerified && c.lastVerified !== "2025-01-01" ? c.lastVerified : "未記録")],
];

/** カードに出す「あるもの」だけのチップ（ないもの・未確認は出さない。カードを短く保つ） */
function goodChips(c: Campground): string[] {
  const out: string[] = [];
  if (c.features.bath === true) out.push("♨️ 風呂");
  if (c.features.shower === true) out.push("🚿 シャワー");
  if (c.features.firewood === true) out.push("🪵 薪");
  const j = c.officialFacts?.jikabi?.status;
  if (j && /可|OK/.test(j) && !/不可/.test(j)) out.push("🔥 直火");
  const b = c.officialFacts?.bike?.status;
  if (b && /可/.test(b) && !/不可/.test(b)) out.push("🏍 バイク");
  if (c.officialFacts?.solo?.status) out.push("⛺ ソロ向け");
  return out;
}

const segBtn = (on: boolean) =>
  `min-h-[44px] rounded-[10px] text-[14px] font-bold transition-colors ${on ? "bg-[#24201b] text-[#fffcf5]" : "text-[#24201b] hover:bg-[#efe7d8]"}`;

export default function SavedClient({ camps }: { camps: Campground[] }) {
  const favs = useFavorites();
  const [shared, setShared] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [view, setView] = useState<"list" | "compare">("list");
  const [picked, setPicked] = useState<string[] | null>(null);
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const ids = q.get("ids");
    if (ids) {
      setShared(ids.split(",").map((s) => s.trim()).filter(Boolean));
      setView("compare");
    }
    const mq = window.matchMedia("(min-width: 768px)");
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const ids = shared ?? favs;
  const bySlug = useMemo(() => new Map(camps.map((c) => [c.slug, c])), [camps]);
  const list = ids.map((s) => bySlug.get(s)).filter((c): c is Campground => Boolean(c));

  // 比べるのは、スマホは横に2件、PCは4件まで（それ以上は画面に収まらない）
  const max = desktop ? 4 : 2;
  const chosen = (picked ?? list.map((c) => c.slug)).filter((s) => bySlug.has(s) && ids.includes(s)).slice(0, max);
  const compare = chosen.map((s) => bySlug.get(s)!).filter(Boolean);
  const togglePick = (slug: string) => {
    const cur = chosen;
    if (cur.includes(slug)) setPicked(cur.filter((s) => s !== slug));
    else setPicked(cur.length >= max ? [...cur.slice(1), slug] : [...cur, slug]);
  };
  const rows = ROWS.filter(([, fn]) => !onlyDiff || new Set(compare.map(fn)).size > 1);

  const share = async () => {
    const url = `${window.location.origin}/saved?ids=${list.map((c) => c.slug).join(",")}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt("このURLをコピーしてください", url);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 pt-4 sm:pt-8 pb-10 text-[#24201b]">
      <nav aria-label="パンくずリスト" className="text-[13px] text-[#6a6156] mb-1 flex gap-1 items-center">
        <Link href="/" className="inline-flex items-center min-h-[44px] pr-1 hover:text-[#24201b]">トップ</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">保存したキャンプ場</span>
      </nav>
      <h1 id="saved-h1" tabIndex={-1} className="font-mincho text-[26px] sm:text-[32px] font-extrabold leading-tight outline-none">
        {shared ? "共有されたキャンプ場" : "保存したキャンプ場"}
        <span className="ml-2 font-sans text-[16px] font-bold text-[#6a6156] tabular-nums">{list.length}件</span>
      </h1>

      {list.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-[#e2d9c8] bg-[#fffcf5] p-5">
          <p className="m-0 text-[14px] leading-relaxed">まだ保存したキャンプ場はありません。一覧のカードの「☆保存」を押すと、ここに集まります。</p>
          <Link href="/search" className="mt-4 inline-flex items-center justify-center w-full min-h-[48px] rounded-full bg-[#24201b] text-[#fffcf5] text-[15px] font-bold">
            キャンプ場を探す
          </Link>
        </div>
      ) : (
        <>
          {/* 一覧／比べる の切り替えと、地図・共有 */}
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-[#e2d9c8] bg-[#fffcf5] p-1" role="group" aria-label="表示">
            <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")} className={segBtn(view === "list")}>一覧</button>
            <button type="button" aria-pressed={view === "compare"} onClick={() => setView("compare")} disabled={list.length < 2} className={`${segBtn(view === "compare")} disabled:opacity-40`}>
              比べる{list.length < 2 ? "（2件から）" : ""}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setMapOpen(true)} className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#24201b] text-[#fffcf5] text-[14px] font-bold">
              <span aria-hidden="true">🗺</span>地図で見る
            </button>
            <button type="button" onClick={share} className="min-h-[44px] px-4 rounded-xl border border-[#e2d9c8] bg-[#fffcf5] text-[14px] font-bold">
              URLをコピー
            </button>
            {shared && (
              <button type="button" onClick={() => { setShared(null); setPicked(null); history.replaceState(null, "", "/saved"); requestAnimationFrame(() => document.getElementById("saved-h1")?.focus()); }} className="min-h-[44px] px-4 rounded-xl border border-[#e2d9c8] bg-[#fffcf5] text-[14px] font-bold">
                自分の保存を表示
              </button>
            )}
            <p role="status" className="m-0 text-[13px] text-[#2a6e3f]">{copied ? "コピーしました" : ""}</p>
          </div>

          {view === "list" ? (
            <ul className="mt-4 flex flex-col gap-3 list-none p-0">
              {list.map((c) => {
                const chips = goodChips(c);
                const primary = c.reservationUrl ? { href: c.reservationUrl, label: "予約ページ" } : c.officialUrl ? { href: c.officialUrl, label: "公式サイト" } : null;
                const price = priceText(c);
                return (
                  <li key={c.slug} className="rounded-2xl border border-[#e2d9c8] bg-white p-4">
                    <p className="m-0 text-[12px] text-[#6a6156]">{c.prefecture}・{c.area}</p>
                    <h2 className="m-0 mt-0.5 text-[18px] font-bold leading-snug">
                      <Link href={`/camp/${c.slug}`} className="hover:underline">{c.name}</Link>
                    </h2>
                    <p className="m-0 mt-1.5 text-[14px]">
                      <span className="text-[12px] text-[#6a6156] mr-1.5">ひとり1泊</span>
                      <b className={`text-[18px] ${MUTED.test(price) ? "text-[#6a6156] text-[14px] font-semibold" : ""}`}>{price === "未確認" ? "料金 要確認" : price}</b>
                    </p>
                    {chips.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-1.5 list-none p-0">
                        {chips.map((t) => (
                          <li key={t} className="rounded-full bg-[#f5f0e6] px-2.5 py-1 text-[12px] font-semibold">{t}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <Link href={`/camp/${c.slug}`} className="inline-flex items-center justify-center min-h-[44px] rounded-xl bg-[#24201b] text-[#fffcf5] text-[13px] font-bold">詳しく</Link>
                      {primary ? (
                        <a href={primary.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center min-h-[44px] rounded-xl border border-[#24201b] text-[13px] font-bold">
                          {primary.label}↗
                        </a>
                      ) : (
                        <span className="inline-flex items-center justify-center min-h-[44px] rounded-xl border border-[#ece4d5] text-[12px] text-[#776d61]">公式なし</span>
                      )}
                      {shared ? (
                        <span />
                      ) : (
                        <button type="button" onClick={() => removeFavorite(c.slug)} aria-label={`${c.name}を保存から外す`} className="inline-flex items-center justify-center min-h-[44px] rounded-xl border border-[#e2d9c8] text-[13px] font-bold text-[#6a6156]">
                          外す
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <>
              {/* 比べる施設を選ぶ（スマホ2件・PC4件まで。超えたら古い方から入れ替わる） */}
              <p className="mt-4 mb-1.5 text-[12px] font-bold text-[#6a6156]">比べる施設（{max}件まで）</p>
              <div className="flex flex-wrap gap-1.5">
                {list.map((c) => {
                  const on = chosen.includes(c.slug);
                  return (
                    <button key={c.slug} type="button" aria-pressed={on} onClick={() => togglePick(c.slug)}
                      className={`max-w-full min-h-[40px] px-3 rounded-full border text-[13px] font-bold truncate ${on ? "bg-[#24201b] text-[#fffcf5] border-[#24201b]" : "bg-[#fffcf5] border-[#e2d9c8]"}`}>
                      {c.name}
                    </button>
                  );
                })}
              </div>
              <label className="mt-3 inline-flex items-center gap-2 min-h-[44px] text-[14px] font-semibold cursor-pointer">
                <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} className="w-5 h-5 accent-[#24201b]" />
                違うところだけ表示
              </label>

              {compare.length < 2 ? (
                <p className="mt-2 text-[14px] text-[#6a6156]">上から2件選んでください。</p>
              ) : (
                <div className="mt-1 rounded-2xl border border-[#e2d9c8] bg-white">
                  {/* 名前の段は上に貼りつく（下へ進んでも、どの列がどの施設か分かる） */}
                  <div className="sticky top-0 z-10 grid gap-2 rounded-t-2xl border-b border-[#e2d9c8] bg-[#fffcf5] p-3" style={{ gridTemplateColumns: `repeat(${compare.length}, minmax(0, 1fr))` }}>
                    {compare.map((c) => (
                      <Link key={c.slug} href={`/camp/${c.slug}`} className="block min-w-0">
                        <span className="block text-[11px] text-[#6a6156] truncate">{c.prefecture}・{c.area}</span>
                        <span className="block text-[14px] font-bold leading-snug underline decoration-[#d8c3ad] underline-offset-2">{c.name}</span>
                      </Link>
                    ))}
                  </div>
                  {rows.length === 0 ? (
                    <p className="m-0 p-4 text-[14px] text-[#6a6156]">選んだ施設の間で違うところはありません。</p>
                  ) : (
                    <dl className="m-0">
                      {rows.map(([label, fn]) => {
                        const vals = compare.map(fn);
                        const diff = new Set(vals).size > 1;
                        return (
                          <div key={label} className="border-t border-[#f0eae1] px-3 py-2.5 first:border-t-0">
                            <dt className="text-[12px] font-bold text-[#6a6156]">
                              {label}
                              {diff && !onlyDiff && <span className="ml-1.5 rounded bg-[#f5f0e6] px-1.5 py-0.5 text-[11px] text-[#7a4a10]">違い</span>}
                            </dt>
                            <dd className="m-0 mt-1 grid gap-2" style={{ gridTemplateColumns: `repeat(${compare.length}, minmax(0, 1fr))` }}>
                              {vals.map((v, i) => {
                                const stale = label === "確認した日" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Date.now() - new Date(v).getTime() > 90 * 86400000;
                                return (
                                  <span key={compare[i].slug} className={`min-w-0 break-words text-[14px] leading-snug ${MUTED.test(v) ? "text-[#776d61]" : "font-semibold"}`}>
                                    {v}
                                    {stale && <span className="block text-[11px] font-semibold text-[#7a4a10]">3か月以上前。再確認を</span>}
                                  </span>
                                );
                              })}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  )}
                </div>
              )}
              <p className="mt-2 text-[12px] leading-relaxed text-[#6a6156]">値は公式で確認できたものだけです。「記載なし」は公式ページで見つからなかった項目で、「不可」や「なし」という意味ではありません。</p>
            </>
          )}
        </>
      )}
      {mapOpen && <MapModal camps={list} onClose={() => setMapOpen(false)} label="保存した施設" />}
    </div>
  );
}

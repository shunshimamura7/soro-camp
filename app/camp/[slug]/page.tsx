import type { Metadata } from "next";
import type { ReactNode } from "react";
import type { Campground, OfficialFact } from "@/lib/types";
import { hasEvidence, hasUsableCoord, isToleratedWildSite, activeCampgrounds } from "@/lib/camp";
import { campMapUrl, nearbyBathUrl, nearbyShoppingUrl } from "@/lib/maps";
import { notFound } from "next/navigation";
import Link from "next/link";
import { getCampground, getAllSlugs } from "@/lib/camp";
import { SITE_URL } from "@/lib/site";
import { PREF_SLUG, prefFull } from "@/lib/prefs";
import { RestrictionChips } from "@/components/RestrictionChip";
import { formatPeriod, parseSource } from "@/lib/restrictions";
import { RichText, plainText, isSiteStatusCaution, tidy } from "@/lib/rich";
import { seasonShort, type SeasonSource } from "@/lib/season";
import { ClosedBand, SeasonKeyCell } from "@/components/detail/ClosedNow";
import BackToList from "@/components/detail/BackToList";
import FavoriteButton from "@/components/FavoriteButton";
import Icon from "@/components/Icon";
import StaticMiniMap from "@/components/detail/StaticMiniMap";

/*
  詳細ページ（2026-12-24 リニューアル・見本 Detail.dc.html）。
  - 冒頭：地域→施設名（明朝）→ひとこと→要点4マス。データにある事実だけを出し、無いものは「未確認」。
  - 箱は「行く前に知っておくこと」1つだけ。ほかは上罫＋明朝の見出し。
  - 設備は早見マス1つに統合（公式の原文 officialFacts と施設情報 features を項目ごとに1つの結論にする）。
  - 絵文字は使わない。アイコンは components/Icon.tsx だけ。
  - スマホは下に固定バー（保存／地図／主ボタン）、1280px は右に追従する欄。
*/

export async function generateStaticParams() {
  return getAllSlugs().map((slug) => ({ slug }));
}

function priceSummary(camp: Campground): string | null {
  if (camp.type === "wild") return "無料";
  if (camp.priceVerified !== true) return null;
  if (camp.priceMin === 0 && camp.priceMax === 0) return null;
  return camp.priceMax > camp.priceMin
    ? `¥${camp.priceMin.toLocaleString()}〜${camp.priceMax.toLocaleString()}`
    : `¥${camp.priceMin.toLocaleString()}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const camp = getCampground(slug);
  if (!camp) return {};

  const title =
    camp.type === "wild"
      ? `${camp.name}【${camp.prefecture}・${camp.area}の野営地】`
      : `${camp.name}【${camp.prefecture}・${camp.area}】ソロキャンプの料金・設備`;
  const price = priceSummary(camp);
  const comment = plainText(camp.soloComment);
  // 料金が未確認の施設は、検索結果に出る description にも金額を書かない。
  // 結論（料金）を先に、続けて特徴を1文。全体を約120字に収める（長いと検索結果で切れる。審査員8）
  const head =
    camp.type === "wild"
      ? `${camp.prefecture}・${camp.area}の無料の野営地（管理者なし）。`
      : price
        ? `ソロ1名1泊${price.replace(/¥/g, "")}円（公式で確認）。`
        : `料金は公式に記載がなく未確認。`;
  const firstSentence = (comment.split("。")[0] ?? "").trim();
  const of = camp.officialFacts;
  const factBits = [
    of?.checkin?.in && `チェックイン${of.checkin.in}`,
    of?.jikabi && `直火${of.jikabi.status}`,
    of?.bike?.status === "可" && "バイク可",
    camp.features.bath === true && "場内に風呂",
  ].filter(Boolean).join("・");
  const season = camp.type === "wild" || camp.season.includes("要確認") ? "" : `営業期間 ${camp.season}。`;
  const description = `${head}${firstSentence ? firstSentence + "。" : ""}${factBits ? factBits + "（公式）。" : ""}${season}`.slice(0, 120);

  const shouldNoIndex = camp.status !== "active" || !hasEvidence(camp);
  const url = `${SITE_URL}/camp/${slug}`;

  return {
    title,
    description,
    alternates: { canonical: `/camp/${slug}` },
    robots: shouldNoIndex ? { index: false, follow: true } : undefined,
    openGraph: { title, description, url, type: "article", images: ["/og.png"] },
    twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
  };
}

/** ビルドした時刻（静的出力なのでページの確認日からの経過はビルド時点で数える） */
const BUILD_NOW = Date.now();

// ── 表示の部品 ────────────────────────────────────────────────────────────

const LINK = "text-[#a8400c] underline underline-offset-2 hover:no-underline hover:text-[#7a2f08]";

/** URL を末尾の / と # 以降を除いて比べる */
function sameUrl(a?: string, b?: string): boolean {
  const n = (u?: string) => (u ?? "").replace(/#.*$/, "").replace(/\/+$/, "");
  return Boolean(a && b) && n(a) === n(b);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** 出典の脚注（12px・#5e5246）。リンク文字はドメイン名 */
function SourceLink({ url, what }: { url: string; what?: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 min-h-[44px] text-[12px] text-[#5e5246] underline underline-offset-2 hover:no-underline">
      出典：{hostOf(url)}
      <Icon name="external" size={16} />
      <span className="sr-only">（{what ? `${what}の` : ""}出典を新しいタブで開く）</span>
    </a>
  );
}

/** 根拠の URL を末尾に持つメモ（「あり（…（https://…））」の形）を、文と出典に分ける */
function Note({ text, what }: { text?: string; what?: string }) {
  if (!text) return null;
  const src = parseSource(text.replace(/[（(]\s*(https?:\/\/[^\s）)]+)\s*[)）]/, " $1"));
  return (
    <span className="block text-[14px] leading-[1.7] text-[#3d342b]">
      <RichText text={src.label} strongClassName="font-normal" />
      {src.url && (
        <span className="block">
          <SourceLink url={src.url} what={what} />
        </span>
      )}
    </span>
  );
}

/** 公式ページの原文の引用＋出典 */
function Quote({ fact, what }: { fact: OfficialFact; what: string }) {
  return (
    <span className="block">
      <span className="block border-l-2 border-[#e2d9c8] pl-3 text-[14px] leading-[1.7] text-[#3d342b]">
        「{tidy(fact.quote)}」{fact.quoteOut ? `「${tidy(fact.quoteOut)}」` : ""}
      </span>
      <SourceLink url={fact.url} what={what} />
    </span>
  );
}

/**
 * 料金メモを「。」ごとの行に分ける。括弧（「」（）『』）の中と **…** の中では切らない。
 * 文の書き換えはしない（区切るだけ）。
 */
function splitSentences(text: string): string[] {
  const out: string[] = [];
  let buf = "";
  let depth = 0;
  let bold = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "*" && text[i + 1] === "*") {
      bold = !bold;
      buf += "**";
      i++;
      continue;
    }
    if ("「（『(".includes(ch)) depth++;
    if ("」）』)".includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === "。" && depth === 0 && !bold) {
      if (buf.trim()) out.push(buf.trim());
      buf = "";
      continue;
    }
    buf += ch;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

/*
  料金の内訳と「行く前に知っておくこと」の重複を、表示の段階でまとめる（2026-12-24 再審査 2・5）。
  データは「料金の説明（priceNote）」と同じ内容を注意（cautions）にも書いていることが多く、
  道志久保では「トップシーズンはソロ割引の対象外…6,300円」が内訳と注意で2回続いていた。
  文字の2文字組（bigram）の重なりで「ほぼ同じ文」を見つけ、片方に寄せる：
  - 料金の話（円・料金・税込…）の注意は、内訳にあるので注意から外す。
    ただし休止・禁止・予約・支払いなど行く前に必要な話を含む注意は残す。
  - 料金の話でない内訳の行（予約は電話のみ・現金のみ など）が注意にもあれば、内訳から外して注意に寄せる。
  データは書き換えない（文を消すのではなく、同じページに2回出さないだけ）。
*/
function bigrams(s: string): Set<string> {
  const n = s
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\*\*/g, "")
    .replace(/[\s、。，,・「」『』（）()：:＝=＋+／/〜~\-※]/g, "");
  const set = new Set<string>();
  for (let i = 0; i < n.length - 1; i++) set.add(n.slice(i, i + 2));
  return set;
}
/** a の2文字組のうち b にもあるものの割合（a が短すぎるときは 0） */
function coverage(a: string, b: string): number {
  const A = bigrams(a);
  const B = bigrams(b);
  if (A.size < 4) return 0;
  let k = 0;
  for (const x of A) if (B.has(x)) k++;
  return k / A.size;
}
const PRICE_TALK = /円|税込|税別|税抜|料金|割増|割引|課金|負担/;
const MUST_SEE = /閉鎖|休止|休業|閉園|中止|禁止|予約|支払|現金|決済/;
const SAME = 0.7;

function dedupePriceAndCautions(priceNote: string | undefined, cautions: string[]): { priceLines: string[]; cautions: string[] } {
  const lines = priceNote ? splitSentences(priceNote) : [];
  if (!priceNote) return { priceLines: lines, cautions };
  const kept = cautions.filter((c) => !(PRICE_TALK.test(c) && !MUST_SEE.test(c) && coverage(c, priceNote) >= SAME));
  const priceLines = lines.filter((p) => PRICE_TALK.test(p) || !kept.some((c) => coverage(p, c) >= SAME));
  return { priceLines, cautions: kept };
}

/**
 * 料金の内訳の1行。公式の引用が「…」「…」「…」と続く行は、引用を1つずつ改行して並べる
 * （2026-12-25 審査2・5：ロッヂ神戸岩で4つの引用が1段落に詰まって読めなかった）。言葉は変えない。
 */
function PriceLine({ text }: { text: string }) {
  const m = text.match(/^([^「」]*)((?:「[^「」]+」\s*){2,})(.*)$/);
  if (!m) return <RichText text={text} strongClassName="font-normal" />;
  const quotes = [...m[2].matchAll(/「([^「」]+)」/g)].map((q) => q[1]);
  return (
    <>
      {m[1].trim() && <RichText text={m[1].trim()} strongClassName="font-normal" />}
      <span className="mt-1 block border-l-2 border-[#e2d9c8] pl-3">
        {quotes.map((q, i) => (
          <span key={i} className="block">
            <RichText text={q} strongClassName="font-normal" />
          </span>
        ))}
      </span>
      {m[3].trim() && <span className="mt-1 block"><RichText text={m[3].trim()} strongClassName="font-normal" /></span>}
    </>
  );
}

type Tone = "yes" | "no" | "info" | "check" | "unknown";
type Tile = {
  label: string;
  tone: Tone;
  value: string;
  sub?: string;
  /** 押すと開く中身（公式の原文・根拠のメモ・期間制限） */
  detail?: ReactNode;
  /** 開いた中身に出典の URL があるか。ある時だけ「公式で確認した内容」と見出しを付ける（無い時は「補足」） */
  sourced?: boolean;
};

const TONE_CLASS: Record<Tone, string> = {
  yes: "text-[#24613a]",
  no: "text-[#1c1915]",
  info: "text-[#1c1915]",
  check: "text-[#7a4a10]",
  unknown: "text-[#5e5246] font-normal",
};

const hasUrl = (t?: string) => /https?:\/\//.test(t ?? "");

/**
 * 根拠の文そのものが「まだ分からない」と言っているか。
 * 文の最初の区切り（。や（ の前）に 要確認・未確認 がある時と、「利用条件は要確認」の時だけ。
 * 「焚き火可のサイトがある。直火の可否は確認できていない」「…（営業日要確認）」のように、
 * 本体は確認できていて但し書きだけが要確認の文は、言い切ってよい。
 */
function noteSaysUnsure(note?: string): boolean {
  if (!note) return false;
  const t = note.replace(/https?:\/\/\S+/g, "").trim();
  const first = t.split(/[。（(]/)[0];
  return /要確認|未確認|確認できて|不明/.test(first) || /利用条件は要確認/.test(t);
}

/** 未指定は未確認。false は根拠（Note）つきのときだけ「なし」 */
function boolTile(label: string, v: boolean | undefined, note: string | undefined, yes = "あり", no = "なし"): Tile {
  const unknown: Tile = { label, tone: "unknown", value: "未確認" };
  if (v === undefined) return unknown;
  const usable = note && !/^\s*(要確認|不明)\s*$/.test(note) ? note : undefined;
  const sourced = hasUrl(usable);
  if (v) {
    // 値は「可・あり」でも、根拠の文が「可否は要確認」なら緑で言い切らない（2026-12-25 審査8。データの値は変えない）
    if (noteSaysUnsure(note)) return { label, tone: "check", value: "要確認", detail: usable ? <Note text={usable} what={label} /> : undefined, sourced };
    return { label, tone: "yes", value: yes, detail: usable ? <Note text={usable} what={label} /> : undefined, sourced };
  }
  if (!usable || /要確認|不明/.test(usable)) return unknown;
  return { label, tone: "no", value: no, detail: <Note text={usable} what={label} />, sourced };
}

function factTile(label: string, fact: OfficialFact | undefined, tone: (s: string) => Tone, value?: (f: OfficialFact) => string, sub?: (f: OfficialFact) => string | undefined, extra?: ReactNode): Tile {
  if (!fact) return { label, tone: "unknown", value: "未確認" };
  return {
    label,
    tone: tone(fact.status),
    value: value ? value(fact) : fact.status,
    sub: sub?.(fact),
    sourced: true,
    detail: (
      <>
        <Quote fact={fact} what={label} />
        {extra}
      </>
    ),
  };
}

/**
 * 設備の1行（2026-12-25 審査2：箱をやめて罫の表組みに）。「項目名｜値｜∨」、行の高さ52px、下罫1px。
 * 押すと根拠が開く。出典の URL がある時だけ「公式で確認した内容」、無い時は「補足」と見出しを分ける（審査8）。
 */
function TileView({ t, plain = false }: { t: Tile; plain?: boolean }) {
  const tone = plain && t.tone === "yes" ? "info" : t.tone;
  const body = (
    <>
      <span className="w-[6.5em] shrink-0 text-[14px] text-[#5e5246]">{t.label}</span>
      <span className={`min-w-0 flex-1 text-[16px] font-bold leading-[1.5] ${TONE_CLASS[tone]}`}>
        {t.value}
        {t.sub && <span className="ml-1.5 inline-block text-[12px] font-normal text-[#5e5246]">{t.sub}</span>}
      </span>
    </>
  );
  if (!t.detail) {
    return <div className="flex items-center gap-3 min-h-[52px] py-2 border-b border-[#e2d9c8]">{body}</div>;
  }
  return (
    <details className="group border-b border-[#e2d9c8]">
      <summary className="flex cursor-pointer list-none items-center gap-3 min-h-[52px] py-2 [&::-webkit-details-marker]:hidden">
        {body}
        <Icon name="chevronDown" size={16} className="shrink-0 text-[#5e5246] transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-2.5">
        <span className="block text-[12px] text-[#5e5246] mb-1">{t.sourced ? "公式で確認した内容" : "補足"}</span>
        {t.detail}
      </div>
    </details>
  );
}

/** 要点4マスの1マス */
function KeyCell({ label, value, unknown = false, num = false, long = false, className = "" }: { label: string; value: ReactNode; unknown?: boolean; num?: boolean; long?: boolean; className?: string }) {
  return (
    <div className={`bg-[#fffdf8] px-3.5 py-3 min-w-0 ${className}`}>
      <div className="text-[12px] text-[#5e5246]">{label}</div>
      <div
        className={`font-bold leading-[1.5] ${unknown ? "text-[16px] text-[#5e5246]" : long ? "text-[14px] text-[#1c1915]" : "text-[16px] text-[#1c1915]"} ${num ? "tabular-nums" : ""}`}
      >
        {value}
      </div>
    </div>
  );
}

/** 上罫1px＋明朝19pxの見出しの節 */
function Section({ id, title, children, meta }: { id?: string; title: string; children: ReactNode; meta?: ReactNode }) {
  return (
    <section id={id} className="mt-10 lg:mt-12 border-t border-[#e2d9c8] pt-6 scroll-mt-4">
      <h2 className="font-mincho font-extrabold text-[19px] leading-[1.4] text-[#1c1915]">{title}</h2>
      {meta && <div className="mt-1 text-[12px] text-[#5e5246]">{meta}</div>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

const BTN_PRIMARY =
  "inline-flex items-center justify-center gap-1.5 h-12 px-5 rounded-full bg-[#e8611f] text-[#1c1915] text-[16px] font-bold hover:bg-[#d4561a] transition-colors";
const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full border border-[#1c1915] bg-transparent text-[#1c1915] text-[14px] font-bold hover:bg-[#efe7d9] transition-colors";

/**
 * 予約欄。reservationNote が「公式が案内する予約先: https://…」の形は文にせず、
 * 予約先へのリンク1本にする（URL が出典に抜かれて「予約先:」の後ろが空になっていた。審査員5）。
 */
function reservationDetail(note: string | undefined, reservationUrl: string | undefined): ReactNode {
  const m = note?.match(/予約先\s*[:：]\s*(https?:\/\/[^\s）)]+)/);
  if (!m) return note ? <Note text={note} what="予約" /> : null;
  const url = m[1];
  if (sameUrl(url, reservationUrl)) return <span className="block text-[14px] text-[#3d342b]">予約先は「予約ページへ」のボタンと同じです。</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 min-h-[44px] text-[14px] font-bold ${LINK}`}>
      予約先を開く（{hostOf(url)}）<Icon name="external" size={16} /><span className="sr-only">（新しいタブ）</span>
    </a>
  );
}

/** 2地点の直線距離（km） */
function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const k = Math.PI / 180;
  const x = (b.lng - a.lng) * k * Math.cos(((b.lat + a.lat) / 2) * k);
  const y = (b.lat - a.lat) * k;
  return Math.sqrt(x * x + y * y) * 6371;
}

/** 「約1.2km」「約12km」 */
const kmLabel = (km: number) => `約${km < 10 ? (Math.round(km * 10) / 10).toFixed(1) : Math.round(km)}km`;

/** 近くの施設。byDistance＝近い順に並べられた（両方に地図の位置がある）。km は座標がある相手だけ */
function relatedCamps(camp: Campground): { list: { c: Campground; km?: number }[]; byDistance: boolean } {
  const same = activeCampgrounds.filter(
    (c) => c.slug !== camp.slug && c.prefecture === camp.prefecture && (c.type === "wild") === (camp.type === "wild") && hasEvidence(c)
  );
  // 両方に地図の位置があれば近い6件（選ぶ時だけ料金確認済みを少し優先）。距離を出すので、並びは実際に近い順
  if (hasUsableCoord(camp)) {
    const near = same.filter(hasUsableCoord).map((c) => {
      const km = distanceKm(camp, c);
      return { c, km, key: km - (c.priceVerified === true && c.priceMin > 0 ? 3 : 0) };
    });
    if (near.length >= 3) return { list: near.sort((a, b) => a.key - b.key).slice(0, 6).sort((a, b) => a.km - b.km).map(({ c, km }) => ({ c, km })), byDistance: true };
  }
  const sameArea = same.filter((c) => c.area.split("・")[0] === camp.area.split("・")[0]);
  const rest = same.filter((c) => !sameArea.includes(c)).sort((a, b) => Number(b.priceVerified === true) - Number(a.priceVerified === true) || a.name.localeCompare(b.name, "ja"));
  const withKm = (c: Campground) => ({ c, km: hasUsableCoord(camp) && hasUsableCoord(c) ? distanceKm(camp, c) : undefined });
  return { list: [...sameArea, ...rest].slice(0, 6).map(withKm), byDistance: false };
}

export default async function CampDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const camp = getCampground(slug);
  if (!camp) notFound();

  const prefSlug = PREF_SLUG[camp.prefecture];
  const jsonLd = [
    {
      "@context": "https://schema.org",
      // 野営地は宿泊施設ではないので Place（黙認の場所を Campground として出さない。審査員8）
      "@type": camp.type === "wild" ? "Place" : "Campground",
      name: camp.name,
      description: plainText(camp.soloComment),
      address: {
        "@type": "PostalAddress",
        addressRegion: `${prefFull(camp.prefecture)}`,
        streetAddress: camp.address,
        addressCountry: "JP",
      },
      // 正しい位置が分からない場合は geo を出さない（hasUsableCoord）
      ...(hasUsableCoord(camp)
        ? { geo: { "@type": "GeoCoordinates", latitude: camp.lat, longitude: camp.lng } }
        : {}),
      ...(camp.tel ? { telephone: camp.tel } : {}),
      // 公式に書いてある時刻が「13:00」の形のときだけ出す（範囲や条件つきは出さない）
      ...(/^\d{1,2}:\d{2}$/.test(camp.officialFacts?.checkin?.in ?? "") ? { checkinTime: camp.officialFacts!.checkin!.in } : {}),
      ...(/^\d{1,2}:\d{2}$/.test(camp.officialFacts?.checkin?.out ?? "") ? { checkoutTime: camp.officialFacts!.checkin!.out } : {}),
      ...(camp.type !== "wild"
        ? {
            amenityFeature: [
              ["風呂", camp.features.bath], ["シャワー", camp.features.shower], ["売店", camp.features.shop],
              ["薪の販売", camp.features.firewood], ["ペット可", camp.features.pet], ["Wi-Fi", camp.features.wifi],
            ]
              .filter(([, v]) => v === true)
              .map(([name]) => ({ "@type": "LocationFeatureSpecification", name, value: true })),
          }
        : {}),
      ...(camp.officialUrl ? { url: camp.officialUrl } : {}),
      // 野営地は無料。料金未確認は priceRange を出さない（根拠のない金額を外に流さない）
      ...(camp.type === "wild"
        ? { priceRange: "0" }
        : priceSummary(camp)
          ? { priceRange: priceSummary(camp) }
          : {}),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "トップ", item: SITE_URL },
        ...(prefSlug
          ? [{ "@type": "ListItem", position: 2, name: camp.type === "wild" ? `${prefFull(camp.prefecture)}の野営地` : `${prefFull(camp.prefecture)}のソロキャンプ場`, item: camp.type === "wild" ? `${SITE_URL}/pref/${prefSlug}#wild` : `${SITE_URL}/pref/${prefSlug}` }]
          : []),
        { "@type": "ListItem", position: prefSlug ? 3 : 2, name: camp.name, item: `${SITE_URL}/camp/${camp.slug}` },
      ],
    },
  ];

  const f = camp.features;
  const isWild = camp.type === "wild";
  const isClosed = camp.status === "closed";
  const priceUnverified = !isWild && camp.priceVerified !== true;
  const price = priceSummary(camp);
  const facts = camp.officialFacts;

  // "2025-01-01" は一括投入時のプレースホルダなので確認済みとは扱わない
  const isUnverified = !camp.lastVerified || camp.lastVerified.trim() === "" || camp.lastVerified === "2025-01-01";
  // 確認からの月数（ビルド日基準）。90日を超えたら再確認を促す（審査員2・7）
  const staleMonths = isUnverified
    ? 0
    : Math.floor((BUILD_NOW - new Date(camp.lastVerified + "T00:00:00+09:00").getTime()) / (30 * 86400000));
  const hasAnyFact = Boolean(facts && Object.entries(facts).some(([k, v]) => k !== "fetchedAt" && v));
  // 「情報を確かめた日」（lastVerified：料金・設備）と、公式の文章を写した日（officialFacts の取得日）は別の日
  const factsFetchedAt = hasAnyFact ? facts?.fetchedAt : undefined;

  const noBonfire = f.bonfire === false && /禁止|不可|できない|NG/.test(f.bonfireNote ?? "");
  const mapsUrl = campMapUrl(camp);
  const hasCoord = hasUsableCoord(camp);
  // 料金の内訳を出すとき（料金確認済み）だけ、内訳と同じ内容の注意をまとめる
  const deduped = dedupePriceAndCautions(
    price && !isClosed && (!isWild || camp.priceMin > 0) ? camp.priceNote : undefined,
    (camp.cautions ?? []).filter((c) => !isSiteStatusCaution(c)),
  );
  const facilityCautions = deduped.cautions;
  const siteStatus = (camp.cautions ?? []).filter((c) => isSiteStatusCaution(c));
  const officialHost = camp.officialUrl ? hostOf(camp.officialUrl) : undefined;

  // ── 予約の結論。予約が電話のみの施設で「予約」のボタンを出さないため、予約先URLの有無で分ける ──
  const resvNote = f.reservationNote ?? "";
  const resvByPhone = !camp.reservationUrl && /電話/.test(resvNote);
  const resvValue =
    f.reservation === "不要"
      ? "予約不要"
      : f.reservation === "ハイシーズンのみ"
        ? "繁忙期のみ必要"
        : f.reservation === "要"
          ? "必要"
          : null;
  // 予約が電話だけなのに電話番号（tel）がデータに無い施設（道志久保ほか）。番号は作らず、公式サイトへ案内する（再審査5）
  const phoneText = [resvNote, camp.priceNote ?? "", ...(camp.cautions ?? [])].join("\n");
  const phoneOnlyNoTel =
    !camp.tel &&
    !camp.reservationUrl &&
    Boolean(camp.officialUrl) &&
    /電話(予約(?!不可)|で予約|のみ)|予約は電話|お電話のみ|予約電話番号/.test(phoneText) &&
    !/ネット予約|WEB予約|Web予約|オンライン予約/.test(phoneText);
  const resvSub = phoneOnlyNoTel
    ? "番号は公式サイトで"
    : f.reservation === "要" ? (camp.reservationUrl ? "予約ページあり" : resvByPhone ? "電話で受付" : undefined) : undefined;
  const resvShown = phoneOnlyNoTel ? "電話で受付" : resvValue;

  // ── 設備の早見マス。公式の原文（officialFacts）と施設情報（features）を項目ごとに1つの結論にする ──
  const bonfireRestrictions = (camp.restrictions ?? []).filter((x) => x.type === "bonfire");
  const bonfireExtra =
    bonfireRestrictions.length > 0 ? (
      <span className="block mt-1 text-[14px] text-[#7a4a10]">
        {bonfireRestrictions.map((x) => (
          <span key={`${x.from}-${x.to}`} className="block">
            {formatPeriod(x)} は{x.reason}
          </span>
        ))}
      </span>
    ) : null;
  const bonfire = boolTile("焚き火", f.bonfire, f.bonfireNote, "可", "不可");
  if (bonfireExtra) bonfire.detail = <>{bonfire.detail}{bonfireExtra}</>;

  const showerTile: Tile = facts?.shower
    ? factTile(
        "シャワー",
        facts.shower,
        (s) => (/なし/.test(s) ? "no" : "yes"),
        (x) => (/なし/.test(x.status) ? "なし" : "あり"),
        (x) => (/^シャワー(なし|あり)$/.test(x.status) ? undefined : x.status),
      )
    : boolTile("シャワー", f.shower, f.showerNote);

  const toiletNote = f.toiletNote && !/^\s*要確認\s*$/.test(f.toiletNote) ? f.toiletNote : undefined;
  const toiletKnown = f.toilet && !/不明|要確認/.test(f.toilet);
  const toiletTile: Tile = facts?.toilet
    ? factTile("トイレ", facts.toilet, () => "yes", () => "あり", (x) => x.status, toiletNote ? <span className="block mt-2"><Note text={toiletNote} what="トイレ" /></span> : undefined)
    : toiletKnown
      ? {
          label: "トイレ",
          tone: f.toilet === "なし" ? "no" : "yes",
          value: f.toilet === "なし" ? "なし" : "あり",
          sub: f.toilet === "なし" ? undefined : f.toilet,
          detail: toiletNote ? <Note text={toiletNote} what="トイレ" /> : undefined,
          sourced: hasUrl(toiletNote),
        }
      : { label: "トイレ", tone: "unknown", value: "未確認" };

  const soloPlanNote = f.soloPlanNote ? <span className="block mt-2"><Note text={f.soloPlanNote} what="ソロの料金" /></span> : undefined;
  const soloTile: Tile = facts?.solo
    ? factTile("ソロ", facts.solo, () => "yes", (x) => (x.status === "ソロ料金・プラン" ? "専用料金あり" : x.status), undefined, soloPlanNote)
    : f.soloPlan === true
      ? { label: "ソロ", tone: "yes", value: "1人用の料金あり", detail: f.soloPlanNote ? <Note text={f.soloPlanNote} what="ソロの料金" /> : undefined, sourced: hasUrl(f.soloPlanNote) }
      : f.soloPlan === false && f.soloPlanNote
        ? { label: "ソロ", tone: "no", value: "1人用の料金なし", detail: <Note text={f.soloPlanNote} what="ソロの料金" />, sourced: hasUrl(f.soloPlanNote) }
        : { label: "ソロ", tone: "unknown", value: "未確認" };

  const checkinTile = factTile(
    "チェックイン",
    facts?.checkin,
    () => "info",
    (x) => (x.in ? `IN ${x.in}` : "記載あり"),
    (x) => (x.out ? `OUT ${x.out}` : undefined),
  );

  // 早見マスの主な項目（この順に並べる）
  const coreTiles: Tile[] = isWild
    ? [bonfire, toiletTile, boolTile("車横付け", f.carIn, f.carInNote, "可", "不可")]
    : [
        bonfire,
        factTile("直火", facts?.jikabi, (s) => (s === "不可" ? "no" : "yes")),
        boolTile("風呂（場内）", f.bath, f.bathNote),
        showerTile,
        toiletTile,
        checkinTile,
        boolTile("車横付け", f.carIn, f.carInNote, "可", "不可"),
        soloTile,
      ];
  // 確認できたときだけ出す項目（未確認は末尾の一覧へ）
  const optionalTiles: Tile[] = [
    boolTile("ペット", f.pet, f.petNote, "可", "不可"),
    boolTile("売店", f.shop, f.shopNote),
    boolTile("薪の販売", f.firewood, f.firewoodNote),
    boolTile("釣り", f.fishing, f.fishingNote, "可", "不可"),
    boolTile("Wi-Fi", f.wifi, undefined),
    ...(isWild
      ? []
      : [
          factTile("バイク", facts?.bike, (s) => (s === "可" ? "yes" : "info"), undefined, (x) => x.price),
          factTile("管理人", facts?.manager, () => "info"),
          factTile("夜の出入り", facts?.nightGate, () => "info"),
          factTile("区画と地面", facts?.ground, () => "info", undefined, (x) => [x.surface, x.sites].filter(Boolean).join("・") || undefined),
          factTile("女性向け", facts?.women, () => "info"),
        ]),
  ];
  // マスは確認できた項目だけ。未確認は下の1行（開くと説明）に畳む（城南島は10マス中8マスが「未確認」だった。再審査5）
  const tiles = [...coreTiles, ...optionalTiles].filter((t) => t.tone !== "unknown");
  const unknownLabels = [...coreTiles, ...optionalTiles].filter((t) => t.tone === "unknown").map((t) => t.label);

  // 要点4マスの4つめ：チェックイン → ソロ → 定休日 の順で、確認できているものを出す
  // 野営地はチェックインが無いので、焚き火の結論を出す
  const fourth: { label: string; value: string; unknown?: boolean } = isWild
    ? { label: "焚き火", value: bonfire.value, unknown: bonfire.tone === "unknown" }
    : facts?.checkin
    ? { label: "チェックイン", value: [facts.checkin.in && `IN ${facts.checkin.in}`, facts.checkin.out && `OUT ${facts.checkin.out}`].filter(Boolean).join(" / ") || "公式に記載あり" }
    : facts?.solo
      ? { label: "ソロ", value: facts.solo.status }
      : camp.closedDays
        ? { label: "定休日", value: camp.closedDays }
        : { label: "チェックイン", value: "未確認", unknown: true };

  const seasonUnknown = camp.season.includes("要確認");
  /*
    要点マスの「営業期間」（2026-12-25 審査5）。
    - 長い文はマスに入れず、最初の括弧の前だけ（「3月中旬〜12月中旬」「通年」）。全文は下の「営業期間と予約」。
    - 営業期間が未確認の施設は、そのマスを確認できた別の項目に替える（未確認ばかり目立たせない）。
    - いま休業中と分かる時は、閲覧時に「休業中（〜3/12）」に替わる（SeasonKeyCell）。
  */
  const seasonSrc: SeasonSource = {
    season: camp.season,
    cautions: (camp.cautions ?? []).filter((c) => /休業|休館|休園|休場|閉園|閉鎖|クローズ|営業/.test(c)),
    restrictions: (camp.restrictions ?? []).filter((r) => r.type !== "bonfire").map((r) => ({ type: r.type, from: r.from, to: r.to })),
  };
  const sShort = seasonUnknown ? null : seasonShort(camp.season);
  const seasonRest = sShort?.rest
    ? /冬[期季](休業|クローズ|は休業)|休業期間/.test(camp.season)
      ? "冬期休業あり"
      : /のみ|限定|要相談|要問合|別途|変動/.test(camp.season)
        ? "条件あり"
        : /休/.test(camp.season)
          ? "休みの日あり"
          : "条件あり"
    : undefined;
  const jikabi = facts?.jikabi;
  const altCells: { label: string; value: string; unknown?: boolean }[] = [
    ...(bonfire.tone === "yes" || bonfire.tone === "no" ? [{ label: "焚き火", value: bonfire.value }] : []),
    ...(jikabi ? [{ label: "直火", value: jikabi.status }] : []),
    ...(f.bath === true && !noteSaysUnsure(f.bathNote) ? [{ label: "風呂（場内）", value: "あり" }] : []),
    ...(camp.closedDays && plainText(camp.closedDays).length <= 14 ? [{ label: "定休日", value: plainText(camp.closedDays) }] : []),
    ...(showerTile.tone === "yes" ? [{ label: "シャワー", value: "あり" }] : []),
    ...(toiletTile.tone === "yes" ? [{ label: "トイレ", value: "あり" }] : []),
  ].filter((x) => x.label !== fourth.label && x.value.length <= 14);
  const seasonCell: { label: string; value: ReactNode; unknown?: boolean } = sShort
    ? {
        label: "営業期間",
        value: (
          <>
            {sShort.main}
            {seasonRest && <span className="block text-[12px] font-normal text-[#5e5246]">{seasonRest}</span>}
          </>
        ),
      }
    : !seasonUnknown
      ? { label: "営業期間", value: <>営業日に条件あり<span className="block text-[12px] font-normal text-[#5e5246]">くわしくは下に</span></> }
      : altCells[0]
        ? altCells[0]
        : { label: "営業期間", value: "未確認", unknown: true };

  // 主ボタン：予約ページ → 公式 → 電話 → 地図。電話のみの施設に「予約」と書かない
  const primary = camp.reservationUrl
    ? { href: camp.reservationUrl, label: "予約ページへ", external: true }
    : camp.officialUrl
      ? { href: camp.officialUrl, label: phoneOnlyNoTel ? "公式で電話番号を見る" : "公式サイトへ", external: true }
      : camp.tel
        ? { href: `tel:${camp.tel}`, label: "電話する", external: false }
        : { href: mapsUrl, label: "Googleマップで開く", external: true };

  // 4つめが「未確認」で、ほかに確認できた項目が残っていれば、そちらを出す
  const usedAlt = seasonCell === altCells[0] ? 1 : 0;
  const fourthCell = fourth.unknown && altCells[usedAlt] ? altCells[usedAlt] : fourth;

  // 料金未確認の箱に置く「次の行動」（2026-12-25 審査5）：予約ページ → 電話 → 公式サイト の順で、あるものを1本
  const priceAsk: { text: string; href?: string; label?: string; external?: boolean } = camp.reservationUrl
    ? { text: "予約ページで料金を確認できます。", href: camp.reservationUrl, label: `予約ページで料金を見る（${hostOf(camp.reservationUrl)}）`, external: true }
    : camp.tel
      ? { text: "電話で確認してください。", href: `tel:${camp.tel}`, label: `電話する ${camp.tel}`, external: false }
      : camp.officialUrl
        ? { text: "公式サイトで確認してください。", href: camp.officialUrl, label: `公式サイトで見る（${hostOf(camp.officialUrl)}）`, external: true }
        : { text: "行く前に現地の案内で確認してください。" };

  const related = relatedCamps(camp);
  /** 一覧への入口：同じ県の一覧（野営地は県ページの野営地の節） */
  const prefListHref = prefSlug ? (isWild ? `/pref/${prefSlug}#wild` : `/search?pref=${prefSlug}`) : "/search";
  const prefListLabel = `${prefFull(camp.prefecture)}で探す`;

  /*
    冒頭の「利用の条件」。期間の制限（restrictions）と利用できる人の制限（eligibility）を1つの箱に詰める
    （2026-12-25 審査5：野営地で黄と桃の2箱が約295pxを占め、要点マスが第一画面から押し出されていた）。
    出典は箱の末尾に1回だけ（同じ URL は1つにまとめる）。
  */
  const ELIG_HEAD: Record<string, string> = {
    exclusive: "利用できる人が限られています",
    discount: "市外・町外からの利用は割高です",
    priority: "地元の方の申込が先に始まります",
    membership: "会員登録が必要です",
  };
  const noticeLines: { key: string; head: string; body?: string }[] = [
    ...(camp.restrictions ?? []).map((r) => ({ key: `${r.type}-${r.from}`, head: formatPeriod(r), body: r.reason })),
    ...(camp.eligibility ? [{ key: "elig", head: camp.eligibility.label || ELIG_HEAD[camp.eligibility.type], body: camp.eligibility.note }] : []),
  ];
  const noticeSources = [...(camp.restrictions ?? []).map((r) => r.source), ...(camp.eligibility ? [camp.eligibility.source] : [])]
    .map((x) => parseSource(x))
    .filter((x, i, arr) => (x.url ? arr.findIndex((y) => y.url === x.url) === i : arr.findIndex((y) => y.label === x.label) === i));
  // 箱に書いた内容と同じ札（立入の期間制限・市民限定）は施設名の下にくり返さない。焚き火の期間制限の札だけ残す
  const bonfireOnly = (camp.restrictions ?? []).filter((r) => r.type === "bonfire");

  const priceBlock = isClosed ? (
    <p className="text-[24px] font-bold text-[#1c1915]">利用不可</p>
  ) : price ? (
    <p className="text-[24px] font-bold leading-[1.4] text-[#1c1915] tabular-nums">{price}</p>
  ) : (
    <p className="text-[16px] font-bold text-[#5e5246]">未確認</p>
  );

  const verifiedLine = isUnverified
    ? "確認した日は記録していません"
    : isWild
      ? `調べた日 ${camp.lastVerified}`
      : `公式で確認 ${camp.lastVerified}${officialHost ? `・${officialHost}` : ""}`;
  /** 週1回の自動の見張り（lib/camp.ts の priceWatch）。見張れるのは料金だけなので、古い時の注意は営業期間について残す */
  const watch = isWild || isClosed ? undefined : camp.priceWatch;
  const watchLine =
    watch?.s === "ok" ? (
      <span className="block">公式に同じ料金が載っていることを自動で確認 {watch.at}</span>
    ) : null;
  const staleLine =
    staleMonths >= 3 ? (
      <span className="block mt-1 font-bold text-[#7a4a10]">
        {isWild
          ? `調べてから${staleMonths}か月たっています。現地の掲示と自治体の案内をもう一度確かめてください。`
          : `確かめてから${staleMonths}か月たっています。${watch?.s === "ok" ? "営業期間" : "料金と営業期間"}は行く前に公式でもう一度見てください。`}
      </span>
    ) : null;

  /** 予約・公式・電話・地図のボタン（右欄＝縦、スマホのヘッダー＝横） */
  const actionButtons = (vertical: boolean) => (
    <>
      <a
        href={primary.href}
        {...(primary.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className={`${BTN_PRIMARY} ${vertical ? "w-full" : ""}`}
      >
        {primary.label}
        {primary.external && <Icon name="external" size={16} />}
        {primary.external && <span className="sr-only">（新しいタブ）</span>}
      </a>
      {camp.reservationUrl && camp.officialUrl && (
        <a href={camp.officialUrl} target="_blank" rel="noopener noreferrer" className={`${BTN_SECONDARY} ${vertical ? "w-full h-12" : ""}`}>
          公式サイト<Icon name="external" size={16} /><span className="sr-only">（新しいタブ）</span>
        </a>
      )}
      {camp.tel && primary.label !== "電話する" && (
        <a href={`tel:${camp.tel}`} className={`${BTN_SECONDARY} ${vertical ? "w-full h-12" : ""} tabular-nums`} aria-label={`電話する ${camp.tel}`}>
          <Icon name="phone" size={16} />
          {camp.tel}
        </a>
      )}
      {primary.label !== "Googleマップで開く" && (
        <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className={`${BTN_SECONDARY} ${vertical ? "w-full h-12" : ""}`}>
          <Icon name="pin" size={16} />
          Googleマップ<span className="sr-only">（新しいタブ）</span>
        </a>
      )}
    </>
  );

  const CAUTION_SHOW = 3;
  const cautionItem = (c: string, key: string) => (
    <li key={key} className="flex gap-2.5">
      <Icon name="warning" size={16} className="mt-[5px] shrink-0 text-[#a8400c]" />
      <span className="min-w-0"><RichText text={c} strongClassName="font-bold text-[#7a2e0a]" /></span>
    </li>
  );
  const cautionList = [
    ...(camp.needsVerify ? ["この施設は情報を確認中です。行く前に公式で確かめてください。"] : []),
    ...facilityCautions,
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <div className="h-[env(safe-area-inset-top,0px)]" />

      <div className="max-w-[1080px] mx-auto px-5 lg:px-8 pt-4 lg:pt-8 pb-[112px] lg:pb-16 text-[#1c1915] [overflow-wrap:anywhere]">
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-8 lg:items-start">
          <div className="min-w-0">
            {/* 掲載状態の警告。施設名より前に出す */}
            {camp.status === "closed" && (
              <div role="alert" className="mb-4 rounded-[4px] border-2 border-red-700 bg-red-50 px-4 py-3.5">
                <p className="text-[16px] font-bold leading-relaxed text-red-800">
                  {camp.closedReason === "abolished" || camp.closedReason === "closed_business"
                    ? "この施設は営業を終了しています。現地に施設はありません。"
                    : "この場所でのキャンプ・火気の使用は禁止されています。宿泊目的で訪れないでください。"}
                </p>
                {camp.closedNote && (
                  <p className="mt-2 text-[14px] leading-relaxed text-red-900">
                    <RichText text={camp.closedNote} />
                  </p>
                )}
              </div>
            )}
            {camp.status === "unverified" && (
              <div role="alert" className="mb-4 rounded-[4px] border-2 border-[#b07a1c] bg-[#fdf3e3] px-4 py-3.5">
                <p className="text-[16px] font-bold leading-relaxed text-[#6b3f0a]">
                  営業状況が確認できていません。訪問前に必ず最新情報を確認してください。
                </p>
              </div>
            )}
            {camp.status === "suspended" && (
              <div role="alert" className="mb-4 rounded-[4px] border-2 border-sky-700 bg-sky-50 px-4 py-3.5">
                <p className="text-[16px] font-bold leading-relaxed text-sky-900">
                  現在は休業中です。今は利用できません。
                </p>
                {camp.suspendedNote && (
                  <p className="mt-2 text-[14px] leading-relaxed text-sky-900">
                    <RichText text={camp.suspendedNote} />
                  </p>
                )}
              </div>
            )}

            {noticeLines.length > 0 && (
              <section aria-label="利用の条件" data-notice className="mb-2 flex items-center gap-2 rounded-[4px] border-l-4 border-[#a8400c] bg-[#fbeee2] pl-3.5 pr-2 py-2 text-[14px] leading-[1.6] text-[#1c1915]">
                <ul className="min-w-0 flex-1 flex flex-col gap-1">
                  {noticeLines.map((n) => (
                    <li key={n.key}>
                      <b className="text-[#7a2e0a] tabular-nums">{n.head}</b>
                      {n.body && <span>：{n.body}</span>}
                    </li>
                  ))}
                </ul>
                {noticeSources.length > 0 && (
                  <p className="shrink-0 flex flex-col text-[12px] text-[#5e5246]">
                    {noticeSources.map((x) =>
                      x.url ? (
                        <a key={x.url} href={x.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 min-h-[44px] underline underline-offset-2 hover:no-underline">
                          出典<Icon name="external" size={16} /><span className="sr-only">（{x.label}・新しいタブ）</span>
                        </a>
                      ) : (
                        <span key={x.label} className="sr-only">出典：{x.label}</span>
                      )
                    )}
                  </p>
                )}
              </section>
            )}

            {/* 一覧への入口（2026-12-25 審査1）：絞り込んだ一覧から来た時は「戻る」と同じ動き。右は同じ県の一覧 */}
            <div className="flex items-center justify-between gap-3 text-[14px]">
              <BackToList className="inline-flex items-center gap-0.5 min-h-[44px] pr-2 font-bold text-[#1c1915] hover:text-[#a8400c]">
                <Icon name="back" size={16} />一覧へ戻る
              </BackToList>
              <Link href={prefListHref} className="inline-flex items-center gap-1 min-h-[44px] pl-2 text-[#5e5246] underline underline-offset-2 hover:no-underline hover:text-[#a8400c]">
                <Icon name="search" size={16} />{prefListLabel}
              </Link>
            </div>

            {/* パンくず（スマホは上の2つの入口で足りるので、幅のある画面だけ） */}
            <nav aria-label="パンくずリスト" className="hidden sm:flex text-[12px] text-[#5e5246] gap-1 items-center flex-wrap">
              <Link href="/" className="inline-flex items-center min-h-[44px] pr-1 hover:text-[#a8400c]">トップ</Link>
              <span aria-hidden="true">›</span>
              {prefSlug ? (
                <Link href={`/pref/${prefSlug}`} className="inline-flex items-center min-h-[44px] px-1 hover:text-[#a8400c]">
                  {prefFull(camp.prefecture)}
                </Link>
              ) : (
                <span>{camp.prefecture}</span>
              )}
              <span aria-hidden="true">›</span>
              <span className="truncate max-w-[180px] sm:max-w-none" aria-current="page">{camp.name}</span>
            </nav>

            {/* 冒頭：地域 → 施設名 → ひとこと → 要点4マス */}
            <header>
              <p className="text-[12px] text-[#5e5246]">{camp.prefecture}・{camp.area}</p>
              <h1 className="mt-1 font-mincho font-extrabold text-[28px] lg:text-[40px] leading-[1.4] text-[#1c1915]">{camp.name}</h1>

              {/* いま休業期間と確実に分かる時だけ、閲覧時に出る帯（要点マスより上） */}
              {camp.status === "active" && <ClosedBand src={seasonSrc} />}

              {(bonfireOnly.length > 0 || isWild || noBonfire || !hasEvidence(camp)) && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <RestrictionChips restrictions={bonfireOnly} plain />
                  {isWild && <span className="inline-flex items-center rounded-full border border-[#1c1915] px-3 h-7 text-[12px] font-bold">野営地</span>}
                  {isToleratedWildSite(camp) && <span className="inline-flex items-center rounded-full bg-[#f6ead6] px-3 h-7 text-[12px] font-bold text-[#7a4a10]">公認なし</span>}
                  {noBonfire && <span className="inline-flex items-center rounded-full border border-[#e2d9c8] px-3 h-7 text-[12px] font-bold text-[#3d342b]">焚き火不可</span>}
                  {!hasEvidence(camp) && <span className="inline-flex items-center rounded-full bg-[#f6ead6] px-3 h-7 text-[12px] font-bold text-[#7a4a10]">情報確認中</span>}
                </div>
              )}

              {camp.soloComment && (
                <p className="mt-3 text-[16px] leading-[1.9] text-[#1c1915]">
                  <RichText text={camp.soloComment} strongClassName="font-normal" />
                </p>
              )}

              {/* 1280px は右の欄に料金を大きく出すので、ここは料金を外して3マス（料金がページに3回出ていた。再審査2） */}
              <div className="mt-5 grid grid-cols-2 lg:grid-cols-3 gap-px overflow-hidden rounded-[4px] border border-[#e2d9c8] bg-[#e2d9c8]">
                <KeyCell
                  label={isWild ? (camp.priceMin > 0 ? "協力金（ひとり）" : "料金") : "ひとり1泊"}
                  value={isClosed ? "利用不可" : price ?? "未確認"}
                  unknown={!isClosed && !price}
                  num
                  className="lg:hidden"
                />
                <SeasonKeyCell src={seasonSrc} label={seasonCell.label} unknown={seasonCell.unknown}>
                  {seasonCell.value}
                </SeasonKeyCell>
                <KeyCell
                  label="予約"
                  value={
                    resvShown ? (
                      <>
                        {resvShown}
                        {resvSub && <span className="block text-[12px] font-normal text-[#5e5246]">{resvSub}</span>}
                      </>
                    ) : (
                      "未確認"
                    )
                  }
                  unknown={!resvShown}
                />
                <KeyCell label={fourthCell.label} value={fourthCell.value} unknown={fourthCell.unknown} long={fourthCell.value.length > 12} num={fourthCell.label === "チェックイン"} />
              </div>

              {watch?.s === "changed" && (
                <p data-price-changed className="mt-2 flex items-start gap-2 rounded-[2px] bg-[#f6ead6] px-3 py-2.5 text-[14px] font-bold leading-[1.6] text-[#7a4a10]">
                  <Icon name="warning" size={16} className="mt-1 shrink-0" />
                  <span className="min-w-0">
                    料金が変わったかもしれません。
                    <span className="font-normal">{watch.at} の自動チェックで、この料金が公式ページに見つかりませんでした。</span>
                    {camp.officialUrl && <a href={camp.officialUrl} target="_blank" rel="noopener noreferrer" className="ml-1 underline underline-offset-2">公式で確かめる</a>}
                  </span>
                </p>
              )}

              {/* スマホの第一画面に裏取りの印（PC は右の欄にある）。押すと「確認した情報源」へ（再審査9） */}
              {!isWild && !isClosed && (
                <div className="mt-2 lg:hidden">
                  {price ? (
                    <a href={camp.source?.length ? "#sources" : "#price"} className="flex items-center gap-1.5 min-h-[44px] border-l-[3px] border-[#24613a] pl-2.5 text-[12px] text-[#24613a]">
                      <Icon name="check" size={16} className="shrink-0" />
                      <span className="min-w-0 truncate">
                        <b>料金を公式で確認</b>
                        {!isUnverified && <span className="tabular-nums"> {camp.lastVerified}</span>}
                      </span>
                      <span className="ml-auto shrink-0 underline underline-offset-2">出典</span>
                    </a>
                  ) : (
                    <p className="flex items-center min-h-[44px] border-l-[3px] border-[#e2d9c8] pl-2.5 text-[12px] text-[#5e5246]">料金は公式で確認できていません</p>
                  )}
                </div>
              )}

              {/* スマホ・タブレットのボタン。1280px（lg）以上は右の欄に出すので隠す */}
              <div className="mt-4 flex flex-wrap gap-2 lg:hidden">
                {camp.tel && primary.label !== "電話する" && (
                  <a href={`tel:${camp.tel}`} className={`${BTN_SECONDARY} tabular-nums`} aria-label={`電話する ${camp.tel}`}>
                    <Icon name="phone" size={16} />
                    {camp.tel}
                  </a>
                )}
                {camp.reservationUrl && camp.officialUrl && (
                  <a href={camp.officialUrl} target="_blank" rel="noopener noreferrer" className={BTN_SECONDARY}>
                    公式サイト<Icon name="external" size={16} /><span className="sr-only">（新しいタブ）</span>
                  </a>
                )}
              </div>
              {camp.telNote && !camp.tel && <p className="mt-2 text-[12px] text-[#5e5246]"><RichText text={camp.telNote} strongClassName="font-normal" /></p>}
            </header>

            {/* 料金 */}
            {!isWild || camp.priceMin > 0 ? (
              <Section
                id="price"
                title="ひとり1泊の総額"
                meta={
                  price ? (
                    <>
                      {verifiedLine}
                      {watchLine}
                      {staleLine}
                    </>
                  ) : undefined
                }
              >
                {isClosed ? (
                  priceBlock
                ) : price ? (
                  deduped.priceLines.length > 0 ? (
                    // 総額は冒頭の要点（スマホ）と右の欄（PC）に出ているので、ここは内訳だけ（料金がページに3回出ていた。再審査2・5）
                    <ul className="border-t border-[#e2d9c8] text-[14px] leading-[1.7] text-[#3d342b]">
                      {deduped.priceLines.map((s, i) => (
                        <li key={i} className="py-2.5 border-b border-[#efe7d9] tabular-nums">
                          <PriceLine text={s} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="lg:hidden">{priceBlock}</div>
                  )
                ) : (
                  <div className="rounded-[4px] bg-[#f6ead6] px-4 py-3">
                    <p className="text-[16px] font-bold text-[#7a4a10]">料金 未確認</p>
                    <p className="mt-1 text-[14px] leading-[1.7] text-[#7a4a10]">
                      {priceUnverified && camp.needsPrice ? "公式サイトに料金が載っていません。" : "料金を公式で確認できていません。"}
                      {priceAsk.text}
                    </p>
                    {priceAsk.href && (
                      <a
                        href={priceAsk.href}
                        {...(priceAsk.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                        className="inline-flex items-center gap-1 min-h-[44px] text-[14px] font-bold text-[#7a2e0a] underline underline-offset-2 hover:no-underline tabular-nums"
                      >
                        {priceAsk.label}
                        {priceAsk.external && <Icon name="external" size={16} />}
                        {priceAsk.external && <span className="sr-only">（新しいタブ）</span>}
                      </a>
                    )}
                  </div>
                )}
              </Section>
            ) : null}

            {/* 野営地の前提。注意より前に出す */}
            {isWild && (
              <Section title="この場所について">
                <p className="text-[16px] font-bold leading-[1.7] text-[#7a4a10]">自己責任の場所です。初めての一人キャンプならキャンプ場をおすすめします。</p>
                <ul className="mt-2 flex flex-col gap-1.5 text-[14px] leading-[1.7] text-[#3d342b] list-disc pl-5">
                  <li>キャンプ場のような予約・受付・常駐の管理人は、ないことが多い場所です。受付や管理の有無はこの場所ごとに違うので、下の注意を確認してください。</li>
                  <li>掲載しているのは、場所と現地の制約を調べて記録したものです。<strong>現地の掲示が常に優先します</strong>。</li>
                  {isToleratedWildSite(camp) && (
                    <li><strong>ここは自治体が公認した野営地ではありません。</strong>黙認されている状態なので、禁止される可能性があります。</li>
                  )}
                  <li>状況は予告なく変わります。行く前に最新の情報を確認してください。</li>
                </ul>
              </Section>
            )}

            {/* 行く前に知っておくこと（このページで唯一の箱） */}
            {cautionList.length > 0 && (
              <section className="mt-10 lg:mt-12" aria-labelledby="cautions-h">
                <h2 id="cautions-h" className="font-mincho font-extrabold text-[19px] leading-[1.4]">行く前に知っておくこと</h2>
                <div className="mt-3 rounded-[4px] bg-[#fbeee2] px-4 py-3.5 text-[14px] leading-[1.7] text-[#1c1915]">
                  <ul className="flex flex-col gap-2">{cautionList.slice(0, CAUTION_SHOW).map((c, i) => cautionItem(c, `c${i}`))}</ul>
                  {cautionList.length > CAUTION_SHOW && (
                    <details className="group mt-1">
                      <summary className="flex cursor-pointer list-none items-center gap-1 min-h-[44px] text-[14px] font-bold text-[#a8400c] [&::-webkit-details-marker]:hidden">
                        <span className="group-open:hidden">残り{cautionList.length - CAUTION_SHOW}件を見る</span>
                        <span className="hidden group-open:inline">閉じる</span>
                        <Icon name="chevronDown" size={16} className="transition-transform group-open:rotate-180" />
                      </summary>
                      <ul className="flex flex-col gap-2 pb-1">{cautionList.slice(CAUTION_SHOW).map((c, i) => cautionItem(c, `r${i}`))}</ul>
                    </details>
                  )}
                </div>
              </section>
            )}

            {/* 設備：公式で確認したものの早見マス。押すと公式の原文と出典が開く */}
            <Section
              id="facilities"
              title={isWild ? "調べて分かったこと" : camp.status === "unverified" ? "設備（未確認の情報）" : tiles.length > 0 && tiles.every((t) => !t.detail || t.sourced) ? "設備（公式で確認したもの）" : "設備"}
              meta={factsFetchedAt ? `原文を取得した日 ${factsFetchedAt}` : undefined}
            >
              {tiles.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 md:gap-x-8 items-start border-t border-[#e2d9c8]">
                    {tiles.map((t) => (
                      <TileView key={t.label} t={t} plain={camp.status === "unverified"} />
                    ))}
                  </div>
                  {tiles.some((t) => t.detail) && <p className="mt-2 text-[12px] text-[#5e5246]">右に矢印がある項目は、押すと根拠（公式の原文と出典、または補足）が開きます。</p>}
                </>
              ) : (
                <p className="text-[14px] leading-[1.7] text-[#3d342b]">
                  {isWild ? "設備はまだ確認できていません。" : "設備はまだ公式で確認できていません。"}
                  {camp.officialUrl && (
                    <a href={camp.officialUrl} target="_blank" rel="noopener noreferrer" className={`ml-1 inline-flex items-center gap-1 min-h-[44px] font-bold ${LINK}`}>
                      公式サイトで見る<Icon name="external" size={16} /><span className="sr-only">（新しいタブ）</span>
                    </a>
                  )}
                </p>
              )}
              {/* 未確認の項目はマスにせず1行に畳む（開くと「不可・なしではない」の説明） */}
              {unknownLabels.length > 0 && (
                <details className="group mt-3">
                  <summary className="flex cursor-pointer list-none items-center gap-2 min-h-[44px] text-[14px] text-[#5e5246] [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      まだ確認できていない項目 {unknownLabels.length}件{unknownLabels.length > 1 ? `（${unknownLabels[0]}ほか）` : `（${unknownLabels[0]}）`}
                    </span>
                    <Icon name="chevronDown" size={16} className="ml-auto shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="pb-2 text-[14px] leading-[1.7] text-[#3d342b]">
                    {unknownLabels.join("・")}は、公式に書いていないか、まだ確かめられていない項目です。書いていないだけで「不可」や「なし」ではありません。予約するときに確認してください。
                    {!isWild && !facts?.manager && !facts?.nightGate && "夜の管理（管理人がいるか・出入口を閉めるか）が気になるときも、予約時に聞くと確実です。"}
                  </p>
                </details>
              )}
            </Section>

            {/* 営業と予約 */}
            <Section id="season" title="営業期間と予約">
              <dl className="text-[14px] leading-[1.7]">
                <div className="py-2.5 border-b border-[#efe7d9]">
                  <dt className="text-[12px] text-[#5e5246]">営業期間</dt>
                  <dd className="text-[#1c1915]">{seasonUnknown ? <span className="text-[#5e5246]">公式で確認できていません</span> : <RichText text={camp.season} strongClassName="font-normal" />}</dd>
                </div>
                {camp.closedDays && (
                  <div className="py-2.5 border-b border-[#efe7d9]">
                    <dt className="text-[12px] text-[#5e5246]">定休日</dt>
                    <dd><RichText text={camp.closedDays} strongClassName="font-normal" /></dd>
                  </div>
                )}
                <div className="py-2.5 border-b border-[#efe7d9] last:border-b-0">
                  <dt className="text-[12px] text-[#5e5246]">予約</dt>
                  <dd>
                    {resvValue ? <span className="font-bold">{resvValue}</span> : !phoneOnlyNoTel && <span className="text-[#5e5246]">公式で確認できていません</span>}
                    {phoneOnlyNoTel && camp.officialUrl && (
                      <span className="block">
                        <span className="font-bold">予約は電話（番号は公式サイトで）</span>
                        <a href={camp.officialUrl} target="_blank" rel="noopener noreferrer" className={`flex items-center gap-1 min-h-[44px] text-[14px] font-bold ${LINK}`}>
                          公式サイトで電話番号を見る（{hostOf(camp.officialUrl)}）<Icon name="external" size={16} /><span className="sr-only">（新しいタブ）</span>
                        </a>
                      </span>
                    )}
                    {reservationDetail(f.reservationNote, camp.reservationUrl)}
                  </dd>
                </div>
                {camp.tel && (
                  <div className="py-2.5">
                    <dt className="text-[12px] text-[#5e5246]">電話</dt>
                    <dd>
                      <a href={`tel:${camp.tel}`} className={`inline-flex items-center min-h-[44px] font-bold tabular-nums ${LINK}`}>{camp.tel}</a>
                      {camp.telNote && <span className="block text-[12px] text-[#5e5246]"><RichText text={camp.telNote} strongClassName="font-normal" /></span>}
                    </dd>
                  </div>
                )}
              </dl>
            </Section>

            {f.nearbyOnsen && (
              <Section title="近くの温泉">
                <Note text={f.nearbyOnsen} what="近くの温泉" />
              </Section>
            )}

            {/* 場所：住所・小さな地図（座標がある施設だけ）・行き方 */}
            <Section id="place" title="場所">
              <p className="text-[16px] leading-[1.7]">{camp.address}</p>
              {hasCoord ? (
                <div className="mt-3">
                  <StaticMiniMap lat={camp.lat} lng={camp.lng} name={camp.name} href={mapsUrl} />
                </div>
              ) : (
                <p className="mt-1 text-[12px] text-[#5e5246]">公式の地図から位置を取れていないので、このサイトの地図にはピンを出していません。Googleマップは施設名と住所で開きます。</p>
              )}
              {(facts?.access || facts?.road) && (
                <dl className="mt-3 text-[14px] leading-[1.7]">
                  {facts?.access && (
                    <div className="py-2.5 border-b border-[#efe7d9] last:border-b-0">
                      <dt className="text-[12px] text-[#5e5246]">アクセス（公式）</dt>
                      <dd>
                        <span className="font-bold">{facts.access.status}</span>
                        <Quote fact={facts.access} what="アクセス" />
                      </dd>
                    </div>
                  )}
                  {facts?.road && (
                    <div className="py-2.5">
                      <dt className="text-[12px] text-[#5e5246]">道・路面（公式）</dt>
                      <dd>
                        <span className="font-bold">{facts.road.status}</span>
                        <Quote fact={facts.road} what="道・路面" />
                      </dd>
                    </div>
                  )}
                </dl>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className={BTN_SECONDARY}>
                  <Icon name="pin" size={16} />Googleマップで開く<span className="sr-only">（新しいタブ）</span>
                </a>
                {hasCoord && (
                  <a href={nearbyShoppingUrl(camp)} target="_blank" rel="noopener noreferrer" className={BTN_SECONDARY}>
                    周辺の買い物<Icon name="external" size={16} /><span className="sr-only">（新しいタブ）</span>
                  </a>
                )}
                {hasCoord && (
                  <a href={nearbyBathUrl(camp)} target="_blank" rel="noopener noreferrer" className={BTN_SECONDARY}>
                    周辺の温泉<Icon name="external" size={16} /><span className="sr-only">（新しいタブ）</span>
                  </a>
                )}
                <a href={`https://www.google.com/search?q=${encodeURIComponent(camp.name)}&tbm=isch`} target="_blank" rel="noopener noreferrer" className={BTN_SECONDARY}>
                  写真を検索<Icon name="external" size={16} /><span className="sr-only">（新しいタブ）</span>
                </a>
              </div>
            </Section>

            {camp.source && camp.source.length > 0 && (
              <Section id="sources" title="確認した情報源" meta={verifiedLine}>
                <ul className="text-[14px] leading-[1.7]">
                  {camp.source.map((source) => {
                    const url = source.match(/https?:\/\/\S+/)?.[0];
                    const label = url ? source.replace(url, "").trim() : source;
                    // ラベルが無いときはドメイン＋パスを出す（同じドメインのページが並ぶと見分けられないため）
                    let host = "";
                    try {
                      if (url) {
                        const u = new URL(url);
                        const path = decodeURIComponent(u.pathname).replace(/\/$/, "");
                        host = `${u.hostname}${path.length > 1 ? (path.length > 30 ? path.slice(0, 30) + "…" : path) : ""}`;
                      }
                    } catch {
                      host = url ?? "";
                    }
                    return (
                      <li key={source}>
                        {url ? (
                          <a href={url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 min-h-[44px] break-all ${LINK}`}>
                            {label || host}<Icon name="external" size={16} className="shrink-0" /><span className="sr-only">（新しいタブ）</span>
                          </a>
                        ) : (
                          label
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Section>
            )}

            {/* このサイト側のデータの状況（座標・料金の未取得など）。施設の注意とは分けて小さく出す */}
            {siteStatus.length > 0 && (
              <section className="mt-10 lg:mt-12 border-t border-[#efe7d9] pt-4">
                <h2 className="text-[12px] font-bold text-[#5e5246]">このページのデータの状況</h2>
                <ul className="mt-1 text-[12px] leading-[1.7] text-[#5e5246] list-disc pl-5 space-y-1">
                  {siteStatus.map((c) => (
                    <li key={c}><RichText text={c} strongClassName="font-normal" /></li>
                  ))}
                </ul>
              </section>
            )}

            {related.list.length > 0 && (
              <Section
                title={
                  isWild
                    ? `${prefFull(camp.prefecture)}のほかの野営地`
                    : related.byDistance
                      ? `近くのソロキャンプ場（${prefFull(camp.prefecture)}）`
                      : `${prefFull(camp.prefecture)}のほかのキャンプ場`
                }
              >
                {/* 箱をやめて下罫の行に（審査2）。直線距離は両方に地図の位置がある時だけ（審査5） */}
                <ul className="grid grid-cols-1 sm:grid-cols-2 sm:gap-x-8 border-t border-[#e2d9c8]">
                  {related.list.map(({ c: r, km }) => (
                    <li key={r.slug} className="border-b border-[#e2d9c8]">
                      <Link href={`/camp/${r.slug}`} className="flex items-center justify-between gap-3 min-h-[60px] py-2 hover:text-[#a8400c]">
                        <span className="min-w-0">
                          <span className="block font-bold text-[14px] leading-[1.5] line-clamp-2">{r.name}</span>
                          <span className="block text-[12px] text-[#5e5246]">
                            {r.area}
                            {km !== undefined && <span className="tabular-nums">・直線{kmLabel(km)}</span>}
                          </span>
                        </span>
                        <span className="shrink-0 text-[14px] font-bold tabular-nums text-[#1c1915]">
                          {r.type === "wild" ? "無料" : r.priceVerified === true && r.priceMin > 0 ? `¥${r.priceMin.toLocaleString()}〜` : <span className="font-normal text-[#5e5246]">料金 未確認</span>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {/* 末尾の入口：一覧へ戻る／同じ県で探す（2026-12-25 審査1） */}
            <div className="mt-8 flex flex-wrap gap-2">
              <BackToList className={BTN_SECONDARY}>
                <Icon name="back" size={16} />一覧へ戻る
              </BackToList>
              <Link href={prefListHref} className={BTN_SECONDARY}>
                <Icon name="search" size={16} />{isWild ? `${prefFull(camp.prefecture)}の野営地を一覧で見る` : prefListLabel}
              </Link>
            </div>
          </div>

          {/* 1280px：右に追従する欄（料金・ボタン・確認日・住所） */}
          <aside aria-label="料金と問い合わせ先" className="hidden lg:block lg:sticky lg:top-6">
            <div className="rounded-[4px] border border-[#e2d9c8] bg-[#fffdf8] p-5">
              <p className="text-[12px] text-[#5e5246]">{isWild ? (camp.priceMin > 0 ? "協力金（ひとり）" : "料金") : "ひとり1泊の総額"}</p>
              {priceBlock}
              {price && !isWild && (
                <a href="#price" className="mt-1 inline-flex items-center gap-1 min-h-[44px] text-[12px] font-bold text-[#24613a] hover:underline">
                  <Icon name="check" size={16} />公式で確認（内訳を見る）
                </a>
              )}
              <div className="mt-3 flex flex-col gap-2">
                {actionButtons(true)}
                <FavoriteButton slug={camp.slug} name={camp.name} variant="wide" />
              </div>
              <p className="mt-4 text-[12px] leading-[1.7] text-[#5e5246]">
                {verifiedLine}
                {factsFetchedAt && factsFetchedAt !== camp.lastVerified && <span className="block">設備の原文を取得した日 {factsFetchedAt}</span>}
                {watchLine}
                {staleLine}
              </p>
              <p className="mt-2 text-[12px] leading-[1.7] text-[#5e5246]">{camp.address}</p>
            </div>
          </aside>
        </div>
      </div>

      {/* スマホ下の固定バー：保存／地図／主ボタン（1280px 以上は右の欄があるので出さない） */}
      <div
        className="fixed bottom-0 left-0 right-0 z-50 lg:hidden bg-[#f5f0e6] border-t border-[#e2d9c8]"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="mx-auto flex max-w-[1080px] items-center gap-2 px-4 py-3.5">
          <FavoriteButton slug={camp.slug} name={camp.name} variant="round" />
          {primary.label !== "Googleマップで開く" && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Googleマップで開く（新しいタブ）"
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#1c1915] text-[#1c1915] hover:bg-[#efe7d9]"
            >
              <Icon name="pin" size={20} />
            </a>
          )}
          <a
            href={primary.href}
            {...(primary.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            className={`${BTN_PRIMARY} flex-1 min-w-0 whitespace-nowrap max-[400px]:px-3`}
          >
            {primary.label}
            {primary.external && <Icon name="external" size={16} />}
            {primary.external && <span className="sr-only">（新しいタブ）</span>}
          </a>
        </div>
      </div>
    </>
  );
}

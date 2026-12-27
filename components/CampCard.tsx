import Link from "next/link";
import type { ReactNode } from "react";
import type { Campground } from "@/lib/types";
import { hasEvidence, hasUsableCoord, isToleratedWildSite, isConfirmedFree, isPriceInquiry } from "@/lib/camp-core";
import type { FeatureFilterKey } from "@/lib/camp-core";
import { parseSeason } from "@/lib/season";
import { RestrictionChips, EligibilityChip } from "@/components/RestrictionChip";
import FavoriteButton from "@/components/FavoriteButton";
import { ClosedChip } from "@/components/detail/ClosedNow";
import { cardComment } from "@/lib/card-comment";

/**
 * カードに出す設備。**文字だけ**で、ソロで泊まるときに効くものから並べる（2026-12-24 審査2・4・8）。
 * 先頭4つと「ほか◯」だけ出す。判定はすべて `=== true`（未指定＝未確認は出さない）。
 * key は絞り込みの条件（lib/camp-core の FeatureFilterKey）。絞り込み中の条件は先頭へ回す（審査4：
 * ペット可で絞っても半分のカードに「ペット可」が出ていなかった）
 */
type FeatureLabel = { label: string; keys: FeatureFilterKey[] };
function getFeatureLabels(c: Campground, active: readonly FeatureFilterKey[]): FeatureLabel[] {
  const f = c.features;
  const of = c.officialFacts;
  const out: FeatureLabel[] = [];
  const add = (label: string, ...keys: FeatureFilterKey[]) => out.push({ label, keys });
  if (f.bath === true) add("風呂", "bath");
  if (f.carIn === true) add("車横付け", "carIn");
  // 風呂で絞っている時はシャワーを省く（場所をとる）。シャワーでも絞っている時は省かない
  if (f.shower === true && (!active.includes("bath") || active.includes("shower"))) add("シャワー", "shower");
  if (f.firewood === true) add("薪", "firewood");
  if (of?.jikabi?.status === "可") add("直火OK", "jikabiOk");
  if (of?.jikabi?.status === "一部可") add("直火 一部OK", "jikabiOk");
  if (of?.bike?.status === "可") add("バイク可", "bikeOk");
  if (of?.bike?.status === "制限あり") add("バイク 条件つき");
  if (f.shop === true) add("売店", "shop");
  if (of?.manager?.status === "24時間常駐") add("管理人 夜も常駐", "managerNight", "nightSafe");
  if (of?.women?.status) add(WOMEN_LABEL[of.women.status] ?? "女性専用あり", "womenOnly", "nightSafe");
  if (f.pet === true) add("ペット可", "pet");
  if (f.reservation === "不要") add("予約不要", "noReservation");
  if (f.fishing === true) add("釣り可", "fishing");
  if (f.wifi === true) add("Wi-Fi", "wifi");
  // ここから下は絞り込み中だけ出す（ふだんは設備の行を短く保つ）
  if (active.includes("warmToilet") && (f.toilet === "ウォシュレット" || f.toilet === "温水便座")) add("温水洗浄トイレ", "warmToilet", "westernToilet");
  else if (active.includes("westernToilet") && (f.toilet === "洋式" || f.toilet === "ウォシュレット" || f.toilet === "温水便座")) add("洋式トイレ", "westernToilet");
  if (active.includes("nearbyOnsen") && typeof f.nearbyOnsenMinutes === "number" && f.nearbyOnsenMinutes <= 15) add(`温泉 ${f.nearbyOnsenMinutes}分`, "nearbyOnsen");
  if (active.length === 0) return out;
  // 絞り込み中の条件に当たるものを先頭へ（中の順番はそのまま）
  const hit = (x: FeatureLabel) => x.keys.some((k) => active.includes(k));
  return [...out.filter(hit), ...out.filter((x) => !hit(x))];
}

/** 可否未確認を「焚き火不可」と誤表示しない。明示的な禁止・不可の根拠がある場合だけ出す。 */
function isNoBonfire(f: Campground["features"]): boolean {
  return f.bonfire === false && /禁止|不可|できない|NG/.test(f.bonfireNote ?? "");
}

/** 野営地のトイレ。管理者がいないので、カードの段階で見せる（審査員4） */
function wildToiletLabel(t?: string): string {
  if (!t || t === "不明" || t === "要確認") return "トイレ 不明";
  if (t === "なし") return "トイレ なし";
  return `トイレ ${t}`;
}

const WOMEN_LABEL: Record<string, string> = {
  "女性専用エリア・サイト": "女性専用サイト",
  "女性専用プラン": "女性限定プラン",
  "女性専用の設備": "女性専用の水回り",
};

/** 札（見本 List.dc.html：角丸2px・12px 太字） */
const tag = "inline-flex items-center rounded-[2px] px-2 py-0.5 text-[12px] font-bold leading-[1.5] whitespace-nowrap";
const warnTag = `${tag} bg-[#f6ead6] text-[#7a4a10]`;
const greyTag = `${tag} border border-[#e2d9c8] text-[#5e5246]`;

const yen = (n: number) => `¥${n.toLocaleString()}`;

/** 料金の1行（ひとり1泊の総額）。新しい金額は作らない。公式で確かめた priceMin / priceMax だけを出す */
export function PriceLine({ camp }: { camp: Campground }) {
  const label = <span className="text-[12px] text-[#5e5246]">{camp.type === "wild" ? "ひとり" : "ひとり1泊"}</span>;
  let body: ReactNode;
  if (camp.type === "wild") {
    body = camp.priceMin > 0 ? <span className="text-[24px] font-bold tabular-nums">協力金 {yen(camp.priceMin)}</span> : <span className="text-[24px] font-bold">無料</span>;
  } else if (camp.priceVerified !== true) {
    // 未確認だけ琥珀色で（一覧の上の「料金はすべて、公式で確かめた総額」の例外）
    body = <span className="text-[16px] font-bold text-[#7a4a10]">料金 要確認</span>;
  } else if (isConfirmedFree(camp)) {
    body = <span className="text-[24px] font-bold">無料</span>;
  } else if (isPriceInquiry(camp)) {
    body = <span className="text-[16px] font-bold text-[#7a4a10]">料金は要問合せ</span>;
  } else {
    // 幅がある時は下限を主に（2026-12-25 審査4：上限はオートや繁忙期など別の区分の額で、下限より目立っていた）。
    // 上限は小さく添えるだけ。数字はデータのまま
    body = (
      <span className="tabular-nums">
        <span className="text-[24px] font-bold">{yen(camp.priceMin)}</span>
        {camp.priceMax > camp.priceMin && (
          <>
            <span className="text-[16px] font-bold">〜</span>
            <span className="ml-0.5 text-[14px] text-[#5e5246]">{camp.priceMax.toLocaleString()}</span>
          </>
        )}
      </span>
    );
  }
  return (
    <p className="m-0 flex items-baseline gap-2 whitespace-nowrap overflow-hidden leading-[1.3] text-[#1c1915]">
      {label}
      {body}
    </p>
  );
}

/** 営業期間の1行（2026-12-24 審査4）。読みかえは lib/season.ts、休業中の札は閲覧時の日付で ClosedChip が判定（詳細ページの帯・一覧の並びと同じ判定） */
function SeasonText({ season }: { season: string }) {
  /* 出す物が無い時は null（行ごと省くかどうかはカード側で parseSeason を見て決める） */
  const s = parseSeason(season);
  switch (s.kind) {
    case "yearRound":
      return <span className="text-[14px] font-bold text-[#24613a]">通年営業</span>;
    case "unknown":
      // 未確認は出さない（2026-12-24 審査4・8：68%が未確認で「未確認」が並び、作りかけに見えた）。詳細ページには残る
      return null;
    case "range":
      return <span className="shrink-0 text-[14px] text-[#5e5246]">営業 {s.from}月〜{s.to}月</span>;
    case "seasonal":
      return <span className="text-[14px] text-[#5e5246]">季節営業（詳細で確認）</span>;
    default:
      return <span className="text-[14px] text-[#5e5246]">営業日は詳細で確認</span>;
  }
}

type Props = {
  camp: Campground;
  /** 互換用（県・エリアページ）。風呂で絞っている時と同じ扱いにする */
  bathFilterActive?: boolean;
  /** 絞り込み中の条件。設備の行で先頭に出し、色で示す */
  activeFilters?: readonly FeatureFilterKey[];
  headingLevel?: 2 | 3;
};

/**
 * 一覧のカード（2026-12-24 リニューアル。見本 /soro-design List.dc.html）。
 *
 * 並びは固定：地域12px → 施設名（明朝19px）→ ひとり1泊の料金24px（1行）→ ソロ区分の札と営業期間 →
 * 例外の札（行けない・情報が欠けている時だけ）→ ひとこと（2行に収まる1〜2文）→ 設備（文字で4つ＋ほか◯）。
 * - 「公式で確認」の緑バッジは各カードから外し、一覧の上に1回だけ書く（ほぼ全件に同じ札が付いていた。審査2）
 * - 料金の注記（priceNote）は途中で切れる調査メモになっていたので一覧から外し、詳細ページだけに出す（審査4・8）
 * - 設備は絵文字のチップをやめて文字だけ（審査2）。下端にそろえて、横に並ぶカードの骨格をそろえる
 * - 施設名は見出し（h2/h3）にし、リンクの当たりをカード全体に広げる（審査員6）。DOM は施設名→保存の順
 */
const NO_FILTERS: readonly FeatureFilterKey[] = [];

export default function CampCard({ camp, bathFilterActive = false, activeFilters = NO_FILTERS, headingLevel = 2 }: Props) {
  const H = headingLevel === 3 ? "h3" : "h2";
  const active: readonly FeatureFilterKey[] = bathFilterActive && !activeFilters.includes("bath") ? [...activeFilters, "bath"] : activeFilters;
  const labels = getFeatureLabels(camp, active);
  const shown = labels.slice(0, 4);
  const more = labels.length - shown.length;
  const of = camp.officialFacts;
  const solo = of?.solo?.status === "ソロ専用サイト" ? "ソロ専用サイト" : of?.solo?.status === "ソロ料金・プラン" ? "ソロ料金あり" : null;
  const nightAway = of?.manager?.status === "夜間不在" || of?.manager?.status === "日中のみ";
  const isWild = camp.type === "wild";
  const seasonKind = parseSeason(camp.season).kind;
  /** ソロ区分の札も営業期間も無いカードは、その行ごと省く（空の行で高さをとらない） */
  const showMetaRow = isWild || Boolean(solo) || seasonKind !== "unknown" || Boolean(camp.cautions?.length) || Boolean(camp.restrictions?.length);
  const noBonfire = isNoBonfire(camp.features);
  const tolerated = isToleratedWildSite(camp);
  const evidence = hasEvidence(camp);
  const coord = hasUsableCoord(camp);
  const comment = cardComment(camp.soloComment);
  const hasExceptions =
    Boolean(camp.restrictions?.length) || Boolean(camp.eligibility) || isWild || tolerated || noBonfire ||
    Boolean(camp.needsVerify) || camp.priceWatch?.s === "changed" || !evidence || !coord || nightAway || Boolean(of?.nightGate);

  return (
    <article
      className="relative flex flex-col gap-2 p-4 bg-[#fffdf8] rounded-[4px] border border-[#e2d9c8] hover:border-[#e8611f] focus-within:border-[#e8611f] transition-colors"
      /* 画面外のカードは描画を省く。仮の高さは実測の中央値（390px 240px・1280px 245px。営業期間の未確認行を省いた後の 2026-12-24 実測）。戻ったときの位置合わせは HomeClient */
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 240px" }}
    >
      <div className="flex flex-col gap-0.5">
        <H className="order-2 m-0 font-mincho text-[19px] leading-[1.4] text-[#1c1915] [text-wrap:pretty]">
          <Link href={`/camp/${camp.slug}`} className="after:absolute after:inset-0 after:content-[''] hover:text-[#a8400c]">
            {camp.name}
          </Link>
        </H>
        {/* 保存ボタンの場所は地域の行だけで空ける。施設名は全幅（審査2） */}
        <span className="order-1 pr-10 text-[12px] leading-[1.5] text-[#5e5246] truncate">
          {camp.prefecture}・{camp.area}
        </span>
      </div>
      <div className="absolute top-1 right-1">
        <FavoriteButton slug={camp.slug} name={camp.name} variant="icon" />
      </div>

      <PriceLine camp={camp} />

      {showMetaRow && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-h-[24px] empty:hidden">
          {isWild ? (
            <span className={`${tag} border border-[#e8611f] text-[#a8400c]`}>野営地</span>
          ) : (
            solo && <span className={`${tag} border border-[#e8611f] text-[#a8400c]`}>{solo}</span>
          )}
          <SeasonText season={camp.season} />
          {camp.status === "active" && <ClosedChip src={{ season: camp.season, cautions: camp.cautions, restrictions: camp.restrictions }} />}
        </div>
      )}

      {/* 例外の札。今そこへ行けるか・情報が欠けていないかだけを出す */}
      {hasExceptions && (
        <div className="flex flex-wrap gap-1.5">
          <RestrictionChips restrictions={camp.restrictions} />
          <EligibilityChip eligibility={camp.eligibility} />
          {tolerated && (
            <span className={warnTag} title="自治体が公認した野営地ではありません。黙認されている場所です">公認なし</span>
          )}
          {isWild && <span className={warnTag}>{wildToiletLabel(camp.features.toilet)}</span>}
          {noBonfire && <span className={greyTag}>焚き火不可</span>}
          {camp.priceWatch?.s === "changed" && <span className={warnTag}>料金が変わったかも</span>}
          {!evidence && <span className={warnTag}>情報確認中</span>}
          {camp.needsVerify && <span className={warnTag}>要確認</span>}
          {!coord && <span className={greyTag}>地図の位置は準備中</span>}
          {nightAway && <span className={warnTag}>夜は管理人がいない</span>}
          {of?.nightGate && <span className={greyTag}>夜は出入口を閉める</span>}
        </div>
      )}

      {/* ひとこと（2行に収まる長さの1〜2文。太字にしない）。選び方は lib/card-comment.ts。無い時も2行分を空けて、横に並ぶカードの骨格をそろえる */}
      <p className="m-0 min-h-[calc(2*1.7em)] text-[14px] leading-[1.7] text-[#3d342b] line-clamp-2 [word-break:normal]">{comment}</p>

      {/* 設備（文字だけ・最大4つ＋ほか◯）。カードの下端にそろえる */}
      <p className="m-0 mt-auto border-t border-[#efe7d9] pt-2 text-[14px] leading-[1.5] text-[#3d342b] truncate">
        {shown.length > 0 ? (
          <>
            <span className="sr-only">設備：</span>
            {shown.map((x, i) => {
              const on = active.length > 0 && x.keys.some((k) => active.includes(k));
              return (
                <span key={x.label}>
                  {i > 0 && " ・ "}
                  {on ? <b className="font-bold text-[#a8400c]">{x.label}</b> : x.label}
                </span>
              );
            })}
            {more > 0 && <span className="text-[#5e5246]"> ほか{more}</span>}
          </>
        ) : (
          <span className="text-[#5e5246]">設備は詳細で確認</span>
        )}
      </p>
    </article>
  );
}

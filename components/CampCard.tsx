import Link from "next/link";
import type { ReactNode } from "react";
import type { Campground } from "@/lib/types";
import { hasEvidence, hasUsableCoord, isToleratedWildSite, isConfirmedFree, isPriceInquiry } from "@/lib/camp-core";
import { parseSeason } from "@/lib/season";
import { RestrictionChips, EligibilityChip } from "@/components/RestrictionChip";
import FavoriteButton from "@/components/FavoriteButton";
import OffSeasonChip from "@/components/OffSeasonChip";
import { RichText } from "@/lib/rich";

/**
 * カードに出す設備。**文字だけ**で、ソロで泊まるときに効くものから並べる（2026-12-24 審査2・4・8）。
 * 先頭4つと「ほか◯」だけ出す。判定はすべて `=== true`（未指定＝未確認は出さない）。
 */
function getFeatureLabels(c: Campground, bathFilterActive: boolean): string[] {
  const f = c.features;
  const of = c.officialFacts;
  const out: string[] = [];
  if (f.bath === true) out.push("風呂");
  if (f.carIn === true) out.push("車横付け");
  if (f.shower === true && !bathFilterActive) out.push("シャワー");
  if (f.firewood === true) out.push("薪");
  if (of?.jikabi?.status === "可") out.push("直火OK");
  if (of?.jikabi?.status === "一部可") out.push("直火 一部OK");
  if (of?.bike?.status === "可") out.push("バイク可");
  if (of?.bike?.status === "制限あり") out.push("バイク 条件つき");
  if (f.shop === true) out.push("売店");
  if (of?.manager?.status === "24時間常駐") out.push("管理人 夜も常駐");
  if (of?.women?.status) out.push(WOMEN_LABEL[of.women.status] ?? "女性専用あり");
  if (f.pet === true) out.push("ペット可");
  if (f.reservation === "不要") out.push("予約不要");
  if (f.fishing === true) out.push("釣り可");
  if (f.wifi === true) out.push("Wi-Fi");
  return out;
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
function PriceLine({ camp }: { camp: Campground }) {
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
    body = (
      <span className="text-[24px] font-bold tabular-nums">
        {yen(camp.priceMin)}
        {camp.priceMax > camp.priceMin && <>〜{camp.priceMax.toLocaleString()}</>}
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

/** 営業期間の1行（2026-12-24 審査4）。読みかえは lib/season.ts、今月の休業は閲覧時に OffSeasonChip が判定 */
function SeasonText({ season }: { season: string }) {
  const s = parseSeason(season);
  switch (s.kind) {
    case "yearRound":
      return <span className="text-[14px] font-bold text-[#24613a]">通年営業</span>;
    case "unknown":
      return <span className="text-[14px] text-[#5e5246]">営業期間 未確認</span>;
    case "range":
      return (
        <>
          <span className="text-[14px] text-[#5e5246]">営業 {s.from}月〜{s.to}月</span>
          {s.certain && <OffSeasonChip from={s.from} to={s.to} />}
        </>
      );
    case "seasonal":
      return <span className="text-[14px] text-[#5e5246]">季節営業（詳細で確認）</span>;
    default:
      return <span className="text-[14px] text-[#5e5246]">営業日は詳細で確認</span>;
  }
}

type Props = { camp: Campground; bathFilterActive?: boolean; headingLevel?: 2 | 3 };

/**
 * 一覧のカード（2026-12-24 リニューアル。見本 /soro-design List.dc.html）。
 *
 * 並びは固定：地域12px → 施設名（明朝19px）→ ひとり1泊の料金24px（1行）→ ソロ区分の札と営業期間 →
 * 例外の札（行けない・情報が欠けている時だけ）→ ひとこと2行 → 設備（文字で4つ＋ほか◯）。
 * - 「公式で確認」の緑バッジは各カードから外し、一覧の上に1回だけ書く（ほぼ全件に同じ札が付いていた。審査2）
 * - 料金の注記（priceNote）は途中で切れる調査メモになっていたので一覧から外し、詳細ページだけに出す（審査4・8）
 * - 設備は絵文字のチップをやめて文字だけ（審査2）。下端にそろえて、横に並ぶカードの骨格をそろえる
 * - 施設名は見出し（h2/h3）にし、リンクの当たりをカード全体に広げる（審査員6）。DOM は施設名→保存の順
 */
export default function CampCard({ camp, bathFilterActive = false, headingLevel = 2 }: Props) {
  const H = headingLevel === 3 ? "h3" : "h2";
  const labels = getFeatureLabels(camp, bathFilterActive);
  const shown = labels.slice(0, 4);
  const more = labels.length - shown.length;
  const of = camp.officialFacts;
  const solo = of?.solo?.status === "ソロ専用サイト" ? "ソロ専用サイト" : of?.solo?.status === "ソロ料金・プラン" ? "ソロ料金あり" : null;
  const nightAway = of?.manager?.status === "夜間不在" || of?.manager?.status === "日中のみ";
  const isWild = camp.type === "wild";
  const noBonfire = isNoBonfire(camp.features);
  const tolerated = isToleratedWildSite(camp);
  const evidence = hasEvidence(camp);
  const coord = hasUsableCoord(camp);
  const hasExceptions =
    Boolean(camp.restrictions?.length) || Boolean(camp.eligibility) || isWild || tolerated || noBonfire ||
    Boolean(camp.needsVerify) || !evidence || !coord || nightAway || Boolean(of?.nightGate);

  return (
    <article
      className="relative flex flex-col gap-2 p-4 bg-[#fffdf8] rounded-[4px] border border-[#e2d9c8] hover:border-[#e8611f] focus-within:border-[#e8611f] transition-colors"
      /* 画面外のカードは描画を省く。仮の高さは実測の中央値（390px・1280px とも約246px。2026-12-24）。戻ったときの位置合わせは HomeClient */
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 246px" }}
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

      <div className="flex items-center gap-2 min-h-[24px] overflow-hidden">
        {isWild ? (
          <span className={`${tag} border border-[#e8611f] text-[#a8400c]`}>野営地</span>
        ) : (
          solo && <span className={`${tag} border border-[#e8611f] text-[#a8400c]`}>{solo}</span>
        )}
        <SeasonText season={camp.season} />
      </div>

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
          {!evidence && <span className={warnTag}>情報確認中</span>}
          {camp.needsVerify && <span className={warnTag}>要確認</span>}
          {!coord && <span className={greyTag}>地図の位置は準備中</span>}
          {nightAway && <span className={warnTag}>夜は管理人がいない</span>}
          {of?.nightGate && <span className={greyTag}>夜は出入口を閉める</span>}
        </div>
      )}

      {/* ひとこと（2行まで）。無い時も2行分を空けて、横に並ぶカードの骨格をそろえる */}
      <p className="m-0 min-h-[calc(2*1.7em)] text-[14px] leading-[1.7] text-[#3d342b] line-clamp-2">
        {camp.soloComment && <RichText text={camp.soloComment} strongClassName="font-bold text-[#1c1915]" urls="strip" />}
      </p>

      {/* 設備（文字だけ・最大4つ＋ほか◯）。カードの下端にそろえる */}
      <p className="m-0 mt-auto border-t border-[#efe7d9] pt-2 text-[14px] leading-[1.5] text-[#3d342b] truncate">
        {shown.length > 0 ? (
          <>
            <span className="sr-only">設備：</span>
            {shown.join(" ・ ")}
            {more > 0 && <span className="text-[#5e5246]"> ほか{more}</span>}
          </>
        ) : (
          <span className="text-[#5e5246]">設備は詳細で確認</span>
        )}
      </p>
    </article>
  );
}

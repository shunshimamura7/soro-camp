import { Fragment, type ReactNode } from "react";

/**
 * データ中の強調記法 `**…**` を画面用に描画する（2026-11-05）。
 *
 * soloComment・cautions・priceNote などは人が書いた文で、重要な語を `**` で囲んでいる。
 * 以前はそのまま出していたので「**座標が未取得。**」のように記号が画面に残り、
 * 審査（10人採点）で全員から指摘された。**データは書き換えず、表示側で解釈する。**
 * 対応するのは `**` だけ。閉じていない `**` は記号を外して文字だけ出す。
 *
 * 2026-12-24：文中の生の URL を「公式ページ↗」のリンクに置き換える（長いURLが枠を
 * 1画面以上に伸ばしていた。審査員5）。カードのようにリンクの中で使う場所は urls="strip" で消す。
 * バッククォート（調査メモの名残）は記号だけ外す。
 */
const URL_RE = /https?:\/\/[^\s）)」』、。，]+/g;

/** 施設公式・自治体公式ではないページ（予約サイト・観光協会・まとめ）。リンク名を「参考ページ」にする */
const THIRD_PARTY = /(^|\.)(nap-camp\.com|camp-quests\.com|jalan\.net|hinata\.me|e-sagamihara\.com|tsukui\.ne\.jp|maruchiba\.jp|navitime\.co\.jp|lake-yamanakako\.com|oshino-navi\.com|yamakita\.net|omaezaki\.gr\.jp)$/;

export function linkLabel(url: string): string {
  try {
    return THIRD_PARTY.test(new URL(url).hostname) ? "参考ページ" : "公式ページ";
  } catch {
    return "公式ページ";
  }
}

type UrlMode = "link" | "strip";

function renderPlain(s: string, urls: UrlMode, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of s.matchAll(URL_RE)) {
    const idx = m.index ?? 0;
    out.push(<Fragment key={`${keyBase}-t${i}`}>{s.slice(last, idx)}</Fragment>);
    if (urls === "link") {
      out.push(
        <a
          key={`${keyBase}-u${i}`}
          href={m[0]}
          target="_blank"
          rel="noopener noreferrer"
          className="mx-0.5 font-semibold text-[#b5440e] underline hover:no-underline whitespace-nowrap"
        >
          {linkLabel(m[0])}<span aria-hidden="true">↗</span><span className="sr-only">（新しいタブ）</span>
        </a>
      );
    }
    last = idx + m[0].length;
    i++;
  }
  out.push(<Fragment key={`${keyBase}-end`}>{s.slice(last)}</Fragment>);
  return out;
}

/**
 * 公式の原文を貼ったままの崩れを、表示の時だけ整える（2026-12-25 審査2・5）。
 * 「バリューシーズン　　３，３００円」→「バリューシーズン 3,300円」。
 * 全角の英数字を半角に、数字の間の全角カンマ・ピリオドを半角に、全角空白と連続する空白を空白1つにする。
 * 言葉と記号（「」（）：）は変えない。データは書き換えない。
 */
export function tidy(text: string): string {
  return text
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/(\d)[，．](?=\d)/g, (m, d: string) => d + (m[1] === "，" ? "," : "."))
    .replace(/[ \t\u3000]+/g, " ")
    .replace(/ ?([「」（）]) ?/g, "$1");
}

/** 表示の前に、調査メモの記号（バッククォート）を外し、strip のときは URL と空になった括弧を消す */
function preClean(text: string, urls: UrlMode): string {
  let t = tidy(text).replace(/`([^`]*)`/g, "$1").replace(/`/g, "");
  if (urls === "strip") {
    t = t.replace(URL_RE, "").replace(/[（(]\s*[)）]/g, "").replace(/\s+([。、）)])/g, "$1").replace(/\s{2,}/g, " ").trim();
  }
  return t;
}

export function RichText({
  text,
  strongClassName = "font-bold",
  urls = "link",
}: {
  text?: string | null;
  strongClassName?: string;
  urls?: UrlMode;
}): ReactNode {
  if (!text) return null;
  const parts = preClean(text, urls).split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\*\*[^*]+\*\*$/.test(p) ? (
          <strong key={i} className={strongClassName}>{renderPlain(p.slice(2, -2), urls, `s${i}`)}</strong>
        ) : (
          <Fragment key={i}>{renderPlain(p.replace(/\*\*/g, ""), urls, `p${i}`)}</Fragment>
        )
      )}
    </>
  );
}

/** meta description・JSON-LD・title 属性など、HTML を使えない場所向けに `**`・バッククォート・URL を外す */
export function plainText(text?: string | null): string {
  return preClean((text ?? "").replace(/\*\*/g, ""), "strip");
}

/**
 * 注意事項のうち「施設の注意」ではなく「このサイト側のデータの状況」を書いた行。
 * 例：「**座標が未取得。**地図にピンを出していない」「**料金が公式に載っていない。**…」
 * 施設の注意（定休日・直火禁止など）と同じ重さで並べると、予定に関わる注意が埋もれるので、
 * 詳細ページでは下にまとめて小さく出す（審査員2・7の指摘）。
 */
export function isSiteStatusCaution(text: string): boolean {
  return /座標が未取得|地図にピンを出していない|料金が公式に載っていない|^料金[はが][^。]{0,24}(載っていない|記載がない|記載なし)(（[^）]*）)?[。]?$/.test(plainText(text));
}

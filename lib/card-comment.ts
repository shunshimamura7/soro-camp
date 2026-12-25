/**
 * 一覧カードの「ひとこと」を、2行で読み切れる短い文にする（2026-12-25 審査2・4・8）。
 *
 * もとの soloComment は詳細ページ向けの長い文で、カードでは 91% が2行の途中で切れていた。
 * 公式の引用（**…**）が途中で黒太字になり、切れた引用の金額がカードの料金と食い違って見える例もあった
 * （life outdoor garden：料金 ¥2,000 の下に「1泊¥1,000〜…」）。
 *
 * **データは書き換えない。言葉も足さない。** もとの文から、文の単位で選ぶだけ：
 * - 強調の記号・URL を外す（カードでは太字にしない）
 * - 地名だけの文（「北杜市白州町。」。カードの地域の行と重なる）を飛ばす
 * - 金額のある文を飛ばす（料金はカードの料金の行に任せる。内訳は詳細ページにある）
 * - 「公式に『…』とある」の引用の文を飛ばす（引用は詳細ページで全文が読める）
 * - 残った最初の文を出す。短ければ次の文も足す。1文で長すぎる時は、かっこ書きを外すか、読点で切って「…」
 * - 何も残らない時は、金額より前の読点まで。それも無ければ地名の文。それも無ければ出さない
 *
 * 同じ結果をもう一度通しても変わらない（一覧は lib/lite.ts でこの関数を通した文を受け取り、カードでもう一度通る）
 */

/** 2行に収まる長さ（全角1・半角0.6 で数える）。360px 幅のカードは1行21字。行頭禁則で1〜2字ぶん余るので 39（実測で決めた） */
export const CARD_COMMENT_MAX = 39;

const URL_RE = /https?:\/\/[^\s）)」』、。，]+/g;
const OPEN = "「『（(《〈【";
const CLOSE = "」』）)》〉】";

/** 画面での幅の目安（全角1・半角0.6） */
export function textUnits(s: string): number {
  let n = 0;
  for (const ch of s) n += /[\u0020-\u007e\uff61-\uff9f]/.test(ch) ? 0.6 : 1;
  return n;
}

/** かっこの外の「。！？」で文に分ける。文末の記号は付けたまま返す */
function sentences(t: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of t) {
    cur += ch;
    if (OPEN.includes(ch)) depth++;
    else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && (ch === "。" || ch === "！" || ch === "？")) {
      out.push(cur.trim());
      cur = "";
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((s) => s.replace(/[。！？…]/g, "").length > 0);
}

const body = (s: string) => s.replace(/[。！？…]+$/, "");
/** 地名だけの文（助詞も読点もなく、市町村区郡を含む短い語） */
const isPlaceOnly = (s: string) => {
  const b = body(s);
  return b.length <= 16 && /[市町村区郡]/.test(b) && !/[、のはがをでにへともや]/.test(b);
};
const PRICE_RE = /[¥￥]\s*[\d０-９]|[\d０-９][\d０-９,，.]*\s*円/;
const hasPrice = (s: string) => PRICE_RE.test(s);
const isOfficialQuote = (s: string) => /公式/.test(s) && /[「『]/.test(s);

/** 長い1文を、かっこの外の読点で切る。読点が無ければ字数で切る */
function cutNaturally(s: string, max: number): string {
  const b = body(s);
  let depth = 0;
  let acc = "";
  let best = "";
  for (const ch of b) {
    if (OPEN.includes(ch)) depth++;
    else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === "、" && depth === 0 && textUnits(acc) >= 12 && textUnits(acc) + 1 <= max) best = acc;
    acc += ch;
    if (textUnits(acc) + 1 > max) break;
  }
  if (best) return `${best}…`;
  let hard = "";
  for (const ch of b) {
    if (textUnits(hard + ch) + 1 > max) break;
    hard += ch;
  }
  return `${hard}…`;
}

/** どの文にも金額がある時：最初の文の、金額より前の読点までを出す（金額そのものは出さない）。短すぎれば出さない */
function beforePrice(list: string[], max: number): string {
  for (const s of list) {
    const at = s.search(PRICE_RE);
    if (at <= 0) continue;
    let depth = 0;
    let acc = "";
    let best = "";
    for (const ch of s.slice(0, at)) {
      if (OPEN.includes(ch)) depth++;
      else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
      if (ch === "、" && depth === 0) best = acc;
      acc += ch;
    }
    if (textUnits(best) >= 10) return textUnits(best) + 1 <= max ? `${best}…` : cutNaturally(best, max);
  }
  return "";
}

export function cardComment(text?: string | null, max: number = CARD_COMMENT_MAX): string {
  if (!text) return "";
  const t = text
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(URL_RE, "")
    .replace(/[（(]\s*[)）]/g, "")
    .replace(/\s+([。、）)])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!t) return "";
  const all = sentences(t);
  // 「…」で終わる最後の文は、途中で切れた文（もう切ってある）。ほかに出せる文があればそちらを使う
  const cutAlready = (s: string) => s.endsWith("…");
  const usable = all.filter((s) => !isPlaceOnly(s) && !hasPrice(s));
  const whole = usable.filter((s) => !cutAlready(s));
  const best = whole.filter((s) => !isOfficialQuote(s));
  const list = best.length > 0 ? best : whole.length > 0 ? whole : usable;
  if (list.length === 0) {
    // どの文にも金額がある：金額より前の読点まで。それも無ければ地名の文（地区名まで分かる）
    const head = beforePrice(all.filter((s) => !isPlaceOnly(s) && !cutAlready(s)), max);
    if (head) return head;
    const place = all.find((s) => isPlaceOnly(s) && !hasPrice(s));
    return place ?? "";
  }
  const first = list[0];
  if (cutAlready(first)) return textUnits(first) <= max ? first : cutNaturally(first, max);
  if (textUnits(first) > max) {
    // 長い時は、まず かっこ書きの補足を外してみる（「…小さなキャンプ場（富士市の施設）。」→「…小さなキャンプ場。」）
    const slim = first.replace(/[（(][^（）()]*[）)]/g, "");
    return textUnits(slim) <= max && body(slim).length > 0 ? slim : cutNaturally(first, max);
  }
  const second = list[1];
  if (second && !cutAlready(second) && textUnits(first) + textUnits(second) <= max) return first + second;
  return first;
}

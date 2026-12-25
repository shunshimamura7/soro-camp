/**
 * 営業期間（season）の文を読む（2026-12-24 審査4 → 2026-12-25 審査1・4・9 で日付まで読むように直した）。
 *
 * 1. parseSeason … 一覧カードの1行用（通年／未確認／月の範囲／季節営業）。
 * 2. closedOn … 「閲覧した日が休業中か」を日付で判定する。詳細ページの帯・一覧の並び・カードの札が同じ判定を使う。
 * 3. seasonShort … 詳細ページの要点マス用の短い形（「3月中旬〜12月中旬」「通年」）。
 *
 * closedOn の決まり（誤って「休業中」と出すのが最悪なので、確実に読めるものだけ）：
 * - 休業の期間が書いてある（「冬期休業 2026年12月21日〜2027年3月12日」「12月〜3月は休業」「12/29〜1/3 は休館」）
 *   → その期間の中だけ休業。上旬・中旬・下旬は、確実に休業と言える側に寄せる（「12月中旬〜」は 12/20 から）。
 * - 「2026年は12月13日で営業終了、2027年は3月上旬再開予定」→ 12/14 から、再開月の前の月末まで。
 * - 営業の範囲だけ書いてある（「4月〜11月」「3月上旬〜12月中旬」）→ 範囲の外だけ休業。
 *   上旬・中旬・下旬は、営業していそうな側に広く取る（「〜12月中旬」は 12/20 まで営業の扱い）。
 *   ただし範囲の外にも営業日があると読める文（「12月〜3月は土日のみ営業」「期間外は要相談」「別途案内」「予定」）なら出さない。
 *   範囲の中の条件（「7〜9月以外は金土日祝のみ」）は関係ないので無視する。
 * - 入場の期間制限（restrictions の access / camping）→ その期間。
 * - cautions は「休業・閉鎖」の語が期間に直接ついている文と、「営業は4月〜11月。冬季は休業」の形だけ読む。
 * 判定は閲覧時に行う（静的サイトなので、ビルド時に判定すると翌日には嘘になる）。
 */
export type SeasonInfo =
  | { kind: "yearRound" }
  | { kind: "unknown" }
  | { kind: "range"; from: number; to: number; certain: boolean }
  | { kind: "seasonal" }
  | { kind: "other" };

/** 日付のしるし。「12月21日」「3月上旬」「3月第3金曜」「12/29」「2026年12月21日」 */
type Mark = {
  y?: number;
  m: number;
  d?: number;
  q?: "early" | "mid" | "late" | "end";
  nth?: number;
  /** 画面に出す言い方（「3月12日」「2月末」「3月上旬」） */
  text: string;
};
type Range = { a: Mark; b: Mark; start: number; end: number };

const DASH = "[〜~\\-–−]";
const MARK =
  "(?:(?:(\\d{4})年度?は?|令和(\\d{1,2})年)\\s*)?(\\d{1,2})(?:月(?:(\\d{1,2})日|(上旬|初旬|中旬|下旬|末)|の?(第\\d[月火水木金土日]曜)日?)?|/(\\d{1,2}))";
const RANGE_RE = new RegExp(`${MARK}(?:ごろ|頃)?(?:${DASH}|から)${MARK}`, "g");
const UNSURE = /のみ|要相談|要問合|問い合わせ|要確認|変動|別途|期間外|予定|貸切|限定|場合/;
const UNSURE_NO_MONTH = /要相談|要問合|問い合わせ|要確認|変動|別途|期間外|予定|場合/;
/** 期間のすぐ後ろに付く休業の語（「12月〜3月は休業」「12/29〜1/3を除く」「2月中旬〜3月上旬休）」） */
const CLOSE_AFTER =
  /^(?:ごろ|頃)?(?:の年末年始)?(?:は|を|の間は|まで|ほか)?(?:冬[期季])?(?:休業|休館|休場|休園|休み|休(?=[）)。、]|$)|利用不可|除く|除き|閉園|閉鎖|クローズ)/;
/** 期間のすぐ前に付く休業の語（「冬期休業 2026年…」「休業中：令和8年…」「休園は年末年始 12/29〜」） */
const PART = /シャワー|風呂|温泉|入浴|売店|サウナ|プール|バンガロー|コテージ|ロッジ|レストラン|食堂|カフェ|日帰り|デイ|受付|電話|サイトは|エリアは/;
const CLOSE_BEFORE = /(?:休業中|休業|休園|休館|休場|休み|閉園|閉鎖|クローズ)(?:期間)?(?:は|[:：（(])?(?:年末年始)?$/;

/** 全角英数字→半角、波ダッシュをそろえ、空白と強調記号を取る */
function norm(s: string): string {
  return s.normalize("NFKC").replace(/\*\*/g, "").replace(/[～〜]/g, "〜").replace(/\s+/g, "");
}

function toMark(g: (string | undefined)[], o: number): Mark | null {
  const y = g[o] ? Number(g[o]) : g[o + 1] ? 2018 + Number(g[o + 1]) : undefined;
  const m = Number(g[o + 2]);
  const d = g[o + 3] ? Number(g[o + 3]) : g[o + 6] ? Number(g[o + 6]) : undefined;
  if (!(m >= 1 && m <= 12) || (d !== undefined && !(d >= 1 && d <= 31))) return null;
  const qw = g[o + 4];
  const q = qw === "上旬" || qw === "初旬" ? "early" : qw === "中旬" ? "mid" : qw === "下旬" ? "late" : qw === "末" ? "end" : undefined;
  const nthText = g[o + 5];
  const nth = nthText ? Number(nthText.charAt(1)) : undefined;
  const text = d ? `${m}月${d}日` : qw ? `${m}月${qw}` : nthText ? `${m}月${nthText}` : `${m}月`;
  return { y, m, d, q, nth, text };
}

function findRanges(t: string): Range[] {
  const out: Range[] = [];
  for (const m of t.matchAll(RANGE_RE)) {
    const g = m.slice(1);
    const a = toMark(g, 0);
    const b = toMark(g, 7);
    if (a && b) out.push({ a, b, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  return out;
}

const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();
/** そのしるしが指しうる最初の日 */
function earliest(k: Mark): number {
  if (k.d) return k.d;
  if (k.nth) return (k.nth - 1) * 7 + 1;
  return k.q === "mid" ? 11 : k.q === "late" || k.q === "end" ? 21 : 1;
}
/** そのしるしが指しうる最後の日 */
function latest(k: Mark, y: number): number {
  if (k.d) return k.d;
  if (k.nth) return Math.min(k.nth * 7, lastDay(y, k.m));
  return k.q === "early" ? 10 : k.q === "mid" ? 20 : lastDay(y, k.m);
}

type Span = { from: number; to: number };
const key = (y: number, m: number, d: number) => y * 10000 + m * 100 + d;

/**
 * 期間を、閲覧日のまわりの年に当てはめる。wide=true は広く（営業の範囲）、false は狭く（休業の範囲）取る。
 * 年が書いていない期間は毎年くり返すものとして、去年・今年・来年の3回分を返す。
 */
function spans(r: Range, year: number, wide: boolean): Span[] {
  const out: Span[] = [];
  const years = r.a.y ? [r.a.y] : r.b.y ? [r.b.y - 1, r.b.y] : [year - 1, year, year + 1];
  for (const ya of years) {
    const wraps = r.b.m < r.a.m || (r.b.m === r.a.m && (r.b.d ?? 31) < (r.a.d ?? 1));
    const yb = r.b.y ?? (wraps ? ya + 1 : ya);
    if (r.b.y && !r.a.y && yb !== r.b.y) continue;
    /* 休業の始まりは「12月」なら1日から、「12月中旬」なら20日から（確実な側） */
    const from = key(ya, r.a.m, wide ? earliest(r.a) : !r.a.d && !r.a.q && !r.a.nth ? 1 : latest(r.a, ya));
    /* 休業の終わりは「2月末」「3月」なら月末まで、「3月上旬」なら月初まで（確実な側） */
    const endDay = wide || r.b.d || r.b.q === "end" || (!r.b.q && !r.b.nth) ? latest(r.b, yb) : earliest(r.b);
    const to = key(yb, r.b.m, endDay);
    if (from <= to) out.push({ from, to });
  }
  return out;
}

function monthsOf(r: Range): number[] {
  const out: number[] = [];
  for (let m = r.a.m, i = 0; i < 12; i++, m = (m % 12) + 1) {
    out.push(m);
    if (m === r.b.m) break;
  }
  return out;
}

/** 営業の範囲の外にも営業日がありそうだと読める文か（範囲の中の条件は数えない） */
function unsureOutside(t: string, open: Range, after = 0): boolean {
  const inRange = new Set(monthsOf(open));
  for (const clause of t.slice(after).split(/[。、（）()]/)) {
    if (!UNSURE.test(clause)) continue;
    const months = new Set<number>();
    for (const r of findRanges(clause)) monthsOf(r).forEach((m) => months.add(m));
    for (const m of clause.matchAll(/(\d{1,2})月/g)) months.add(Number(m[1]));
    if (/期間外/.test(clause)) return true;
    if (months.size === 0) {
      if (UNSURE_NO_MONTH.test(clause)) return true;
      continue;
    }
    if ([...months].some((m) => !inRange.has(m))) return true;
  }
  return false;
}

type Parsed = {
  closures: { r: Range; until: string }[];
  /** 年の指定がない営業の範囲（先頭の1つ） */
  open?: Range;
  openUnsure: boolean;
  /** 「2026年は9月19日〜12月5日」のように、その年だけの営業の範囲 */
  yearOpen?: Range;
  yearOpenUnsure: boolean;
  /** 「2026年は12月13日で営業終了、2027年は3月上旬再開予定」 */
  ended?: { from: number; to: number; until: string };
  /** 「2026年度の営業は終了」 */
  fiscalEnd?: number;
};

const untilText = (b: Mark) => (b.d || b.q || b.nth ? `${b.text}まで` : `${b.m}月末まで`);

function parseText(raw: string, isSeason: boolean): Parsed {
  const t0 = norm(raw);
  /* 「12〜2月」「7〜9月」を「12月〜2月」の形にそろえる */
  const t = t0.replace(/(^|[^\d/月年])(\d{1,2})〜(\d{1,2})月/g, "$1$2月〜$3月");
  const p: Parsed = { closures: [], openUnsure: false, yearOpenUnsure: false };
  for (const r of findRanges(t)) {
    const before = t.slice(Math.max(0, r.start - 14), r.start);
    const after = t.slice(r.end, r.end + 14);
    if (CLOSE_AFTER.test(after) || CLOSE_BEFORE.test(before)) {
      /* cautions の「…。雪の状況で変わる」のような但し書きつきは読まない */
      if (!isSeason && /変わる|変動|場合|未定/.test(t)) continue;
      /* 施設の一部（風呂・売店など）の休みは、施設の休業ではない */
      if (!isSeason && PART.test(t.slice(0, r.start))) continue;
      p.closures.push({ r, until: untilText(r.b) });
      continue;
    }
    if (!isSeason) {
      /* cautions の「営業は4月中旬〜12月中旬。冬季は休業」：営業の範囲と冬の休業が同じ文にある時だけ読む */
      if (!p.open && !r.a.y && !r.b.y && /営業(?:期間)?[はが]$/.test(before) && /冬[季期](?:は|も)?(?:休業|クローズ|閉鎖|営業していない)/.test(t) && !/変わる|変動|場合|未定|のみ|要相談/.test(t)) p.open = r;
      continue;
    }
    if (r.a.y && !p.yearOpen) {
      p.yearOpen = r;
      p.yearOpenUnsure = unsureOutside(t, r, r.end);
    } else if (!r.a.y && !r.b.y && !p.open && !p.yearOpen && !t.startsWith("通年") && r.start <= 8) {
      p.open = r;
      p.openUnsure = unsureOutside(t, r);
    }
  }
  const e = t.match(/(?:(\d{4})年は?)?(\d{1,2})月(\d{1,2})日で営業終了/);
  if (e && e[1]) {
    const y = Number(e[1]);
    const from = new Date(y, Number(e[2]) - 1, Number(e[3]) + 1);
    const re = t.slice((e.index ?? 0) + e[0].length).match(/^.{0,6}?(\d{4})年は?(\d{1,2})月(?:(\d{1,2})日|(上旬|初旬|中旬|下旬|末))?(?:に|から)?再開/);
    if (re) {
      const ry = Number(re[1]);
      const rm = Number(re[2]);
      const rd = re[3] ? Number(re[3]) : re[4] === "中旬" ? 11 : re[4] === "下旬" || re[4] === "末" ? 21 : 1;
      const last = new Date(ry, rm - 1, rd - 1);
      p.ended = {
        from: key(from.getFullYear(), from.getMonth() + 1, from.getDate()),
        to: key(last.getFullYear(), last.getMonth() + 1, last.getDate()),
        until: `${rm}月${re[3] ? `${re[3]}日` : re[4] ?? ""}に再開予定`,
      };
    }
  }
  const fe = isSeason ? t.match(/(\d{4})年度の営業は終了/) : null;
  if (fe) p.fiscalEnd = Number(fe[1]);
  return p;
}

export type Closed = {
  /** 「3月12日まで」「2月末まで」「営業は4月から」「3月上旬に再開予定」。分からない時は空 */
  until: string;
  /** 札・要点マス用の短い形。「〜3/12」「〜2月末」「4月から」。分からない時は空 */
  short: string;
};

const shortOf = (until: string) => {
  const d = until.match(/^(\d{1,2})月(\d{1,2})日まで$/);
  if (d) return `〜${d[1]}/${d[2]}`;
  const q = until.match(/^(\d{1,2}月(?:上旬|初旬|中旬|下旬|末|第\d.曜))まで$/);
  if (q) return `〜${q[1]}`;
  const o = until.match(/^営業は(.+)から$/);
  if (o) return `${o[1]}から`;
  const r = until.match(/^(.+)に再開予定$/);
  if (r) return `${r[1]}に再開予定`;
  return "";
};
const closed = (until: string): Closed => ({ until, short: shortOf(until) });

export type SeasonSource = {
  season?: string | null;
  cautions?: readonly string[] | null;
  restrictions?: readonly { type: string; from: string; to: string }[] | null;
};

/**
 * その日が休業中と確実に言えるなら、いつまでかを返す。言えなければ null。
 * today は閲覧時の端末の日付（年・月・日だけ使う）。
 */
export function closedOn(camp: SeasonSource, today: Date): Closed | null {
  const y = today.getFullYear();
  const now = key(y, today.getMonth() + 1, today.getDate());
  const season = (camp.season ?? "").trim();
  const texts: [string, boolean][] = [[season, true], ...(camp.cautions ?? []).map((c): [string, boolean] => [c, false])];

  /* 1. 入場の期間制限（毎年くり返す MM-DD） */
  for (const r of camp.restrictions ?? []) {
    if (r.type !== "access" && r.type !== "camping") continue;
    const a: Mark = { m: Number(r.from.slice(0, 2)), d: Number(r.from.slice(3, 5)), text: "" };
    const b: Mark = { m: Number(r.to.slice(0, 2)), d: Number(r.to.slice(3, 5)), text: `${Number(r.to.slice(0, 2))}月${Number(r.to.slice(3, 5))}日` };
    if (!a.m || !b.m || !a.d || !b.d) continue;
    if (spans({ a, b, start: 0, end: 0 }, y, false).some((s) => now >= s.from && now <= s.to)) return closed(`${b.text}まで`);
  }

  const parsed = texts.map(([t, isSeason]) => parseText(t, isSeason));
  /* 2. 休業の期間・営業終了の告知（season と cautions） */
  for (const p of parsed) {
    for (const c of p.closures) {
      if (spans(c.r, y, false).some((s) => now >= s.from && now <= s.to)) return closed(c.until);
    }
    if (p.ended && now >= p.ended.from && now <= p.ended.to) return closed(p.ended.until);
    if (p.fiscalEnd && now >= key(p.fiscalEnd, 4, 1) && now <= key(p.fiscalEnd + 1, 3, 31)) return closed("");
  }

  /* 3. 営業の範囲の外（season だけ） */
  let s = parsed[0];
  /* season が未確認の時だけ、cautions に書いてある営業の範囲を使う */
  if (!s.open && !s.yearOpen && /^要確認/.test(season)) s = parsed.slice(1).find((p) => p.open) ?? s;
  if (s.yearOpen && s.yearOpen.a.y === y) {
    if (s.yearOpenUnsure) return null;
    const [sp] = spans(s.yearOpen, y, true);
    if (sp && now < sp.from) return closed(`営業は${s.yearOpen.a.text}から`);
    /* その年の営業が終わった後。来年の日程は書いていないので「いつまで」は出さない */
    if (sp && now > sp.to && sp.to < key(y, 12, 31)) return closed("");
    return null;
  }
  if (s.open && !s.openUnsure && !s.yearOpen) {
    const inOpen = spans(s.open, y, true).some((sp) => now >= sp.from && now <= sp.to);
    if (!inOpen) return closed(`営業は${s.open.a.text}から`);
  }
  return null;
}

const RANGE = /(\d{1,2})月[^〜～\-–。（(]{0,12}?[〜～\-–]\s*(\d{1,2})月/;

export function parseSeason(season: string | undefined | null): SeasonInfo {
  const s = (season ?? "").trim();
  if (!s) return { kind: "unknown" };
  if (s.startsWith("通年")) return { kind: "yearRound" };
  if (s.startsWith("要確認")) return { kind: "unknown" };
  const m = s.match(RANGE);
  if (m) {
    const from = Number(m[1]);
    const to = Number(m[2]);
    if (from >= 1 && from <= 12 && to >= 1 && to <= 12) {
      /* certain＝範囲の外は休業と言ってよい。範囲の中の条件（「7〜9月以外は金土日祝のみ」）では落とさない */
      const p = parseText(s, true);
      const certain = p.open ? !p.openUnsure : p.yearOpen ? !p.yearOpenUnsure : false;
      return { kind: "range", from, to, certain };
    }
  }
  if (/通年/.test(s)) return { kind: "yearRound" };
  if (/要確認|未確認|明記|記載なし/.test(s)) return { kind: "unknown" };
  if (/季|シーズン|春|夏|秋|冬|休業|終了/.test(s)) return { kind: "seasonal" };
  return { kind: "other" };
}

/** その月が範囲の中か（11月〜3月のような年またぎも扱う） */
export function inSeason(from: number, to: number, month: number): boolean {
  return from <= to ? month >= from && month <= to : month >= from || month <= to;
}

/**
 * 要点マス用の短い形。「3月中旬〜12月中旬（冬期休業 …。公式）」→「3月中旬〜12月中旬」、「通年（木曜定休…）」→「通年」。
 * 最初の括弧・句点の前だけを使う（言葉は変えない）。短くできない文は null（マスに出さず、下の節で全文を読む）。
 */
export function seasonShort(season: string | undefined | null): { main: string; rest: boolean } | null {
  const s = (season ?? "").normalize("NFKC").replace(/\*\*/g, "").trim();
  if (!s || /^要確認/.test(s)) return null;
  const head = s.split(/[（(。]/)[0].trim().replace(/^通年営業$/, "通年");
  if (!head || head.length > 14 || /要確認|未確認|https?:/.test(head)) return null;
  return { main: head, rest: s.length > head.length };
}

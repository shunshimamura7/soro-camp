'use strict';
/**
 * 公式サイトの中を機械で回って、料金の行を全部集める（2026-12-28。しゅん「Museがミスしない仕組みに」）。AI なし。
 * 使い道：(1) Muse に渡す一覧に載せる＝開き忘れを無くす (2) muse-intake.js が、答えより安い・高い行の見落としを差し戻す
 */
const crypto = require('crypto');
const W = require('./watch-official.js');
const LINK = /料金|価格|利用|案内|プラン|サイト|キャンプ|宿泊|テント|フリー|オート|ソロ|区画|price|charge|fee|plan|guide|camp|site|stay|field|ryokin|riyou/i;
const SKIP_LINK = /blog|news|topics|information|お知らせ|ブログ|\/feed|wp-json|wp-login|\/tag\/|\/category\/|\/20\d\d\/|contact|privacy|access|gallery|recruit|\/en\/|\/zh|\/ko/i;
const FILE = /\.(pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?|css|js|ico|xml)$/i;
const MAX_PAGES = 24;
const AMOUNT = /(?:¥\s*(\d{1,3}(?:[,.]\d{3})+|\d{3,6})(?![\d,]))|(?:(?<![\d,.])(\d{1,3}(?:[,.]\d{3})+|\d{3,6})\s*円)|(?<![\d,.¥])(\d{1,2},\d{3})(?![\d,]|\s*(?:円|m|㎡|平|人|名|坪|台|kg|件|本|冊|歩|年))/g;
const DAY = /日帰り|デイキャンプ|デイ利用|デイユース|day ?camp|休憩/gi;
const STAY = /宿泊|テント泊|1泊|一泊|泊まり|オーバーナイト|ステイ/g;
const NOT = /レンタル|貸出|薪|炭|小学|中学|高校生(?!以上)|小人|子供|子ども|こども|幼児|未就学|小児|ペット|犬|バーベキュー|BBQ|食材|セット|コテージ|バンガロー|ロッジ|ケビン|キャビン|トレーラー|グランピング|コンテナ|ログ|テント付|常設|延長|アーリー|レイト|超過|追加|キャンセル|電源使用|シャワー|入浴|風呂|サウナ|ゴミ|ごみ|洗濯|自販機|体験|釣|カヌー|SUP|半日|時間|割引|引き|団体|貸切|毛布|寝袋|シュラフ|テーブル|チェア|コンロ|タープ|宿泊税|入湯税|駐車|2台目|以上のご利用|送料|商品|増員|寝具|鉄板|ザル|ボール|ランタン|ハンモック|トング|包丁|会員|年あたり|年間|ゴルフ|素泊|1名様につき|1名様ごと|参加費|空き缶|持ち帰り|タ[ーｰ―]プ|マット|電力|定食|ランチ|カレー/i;
const PERSON = /大人|一般|入場|入村|入園|1名|1人|お一人|一人|施設利用|管理費|環境/;
const SITE = /サイト|テント|区画|シーズン|基本料金|平日|休前日|休日|土曜|金曜|ソロ|バイク|オート|フリー|AC/i;

function links(html, base) {
  const out = []; const h = new URL(base).host.replace(/^www\./, '');
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u; try { u = new URL(m[1].replace(/&amp;/g, '&'), base); } catch { continue; }
    if (u.host.replace(/^www\./, '') !== h || !/^https?:$/.test(u.protocol) || FILE.test(u.pathname)) continue;
    u.hash = ''; let p = u.pathname; try { p = decodeURIComponent(p); } catch { /* そのまま */ }
    const label = m[2].replace(/<img[^>]*alt=["']([^"']*)["'][^>]*>/gi, ' $1 ').replace(/<[^>]+>/g, ' ');
    if (SKIP_LINK.test(p + label)) continue;
    const s = (/料金|価格|price|charge|fee|ryokin/i.test(label + p) ? 5 : 0) + (/利用案内|ご利用|プラン|plan|guide|サイト|site|field/i.test(label + p) ? 2 : 0) + (LINK.test(label + p) ? 1 : 0);
    if (s) out.push([s, u.href]);
  }
  return out;
}
const lastOf = (re, s) => { let i = -1; for (const m of s.matchAll(new RegExp(re.source, 'gi'))) i = m.index + m[0].length; return i; };
const CHILD = /(小学|中学|小人|子供|子ども|こども|幼児|未就学|小児|ペット|犬)[^大]{0,12}$/;
/** 金額に一番近い言葉で決める（「タープ数は制限なし ソロキャンプ 1区画」は区画の料金） */
function classify(near, title = '', day = false) {
  const n = lastOf(NOT, near.replace(/(中学|小学|高校)生?(以上|含む)/g, '')); const p = lastOf(PERSON, near); const s = lastOf(SITE, near);
  if (CHILD.test(near.replace(/(中学|小学|高校)生?(以上|含む)/g, ''))) return 'other';
  if (Math.max(n, p, s) < 0) return !day && /サイト|オート|フリー/.test(title) && near.trim().length < 12 ? 'site' : 'other';
  if (n > p && n > s) return 'other';
  return day ? 'day' : s >= p ? 'site' : 'person';
}
/** 本文から金額の行を取る。前の金額からこの金額までの文字を「何の料金か」とみなす */
function lines(text, title) {
  const t = W.norm(text).replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' '); const out = []; let end = 0; let head = null; let col = 1;
  for (const m of t.matchAll(AMOUNT)) {
    const yen = Number((m[1] || m[2] || m[3]).replace(/[,.]/g, '')); const at = m.index; const stop = at + m[0].length;
    const near = t.slice(Math.max(end, at - 45), at); const back = t.slice(Math.max(0, at - 260), at); end = stop;
    if (yen < 100 || yen > 60000) continue;
    const last = (re) => { let i = -1; for (const x of back.matchAll(re)) i = x.index; return i; };
    const day = last(DAY); const stay = last(STAY);
    /* 表の2列目以降（文字が挟まらない金額）は、左の見出しを引き継ぐ */
    if (head && at - head.stop < 12 && !/[ぁ-んァ-ヶ一-龠a-z]/i.test(near)) {
      col += 1; head.stop = stop; out.push({ yen, kind: head.kind, text: `${head.near} [${col}列目] ${m[0]}` }); continue;
    }
    const kind = classify(near, title, day >= 0 && day > stay); col = 1;
    head = { near: near.trim().slice(-30), kind, stop };
    out.push({ yen, kind, text: `${near.trim()} ${m[0]}`.trim() });
  }
  return out;
}
/** 行の番号。題と文字と金額から作るので、公式が変われば番号も変わる＝古い答えは通らない */
const idOf = (title, x) => crypto.createHash('sha1').update(`${title}|${x.text}|${x.yen}`).digest('hex').slice(0, 5);
async function collect(c, read = W.read) {
  const start = [c.officialUrl, ...[c.priceNote, ...(c.source || [])].flatMap((s) => String(s || '').match(/https?:\/\/[^\s）)」、。\]]+/g) || [])].filter((u) => u && !W.BOOKING.test(u) && !FILE.test(u));
  const queue = new Map(start.map((u) => [u, 9])); const seen = new Set(); const pages = []; const fail = [];
  const key = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/(index\.\w+)?$/, '');
  while (seen.size < MAX_PAGES) {
    const next = [...queue].filter(([u]) => !seen.has(key(u))).sort((a, b) => b[1] - a[1])[0];
    if (!next) break;
    const u = next[0]; seen.add(key(u));
    const r = await read(u);
    if (r.kind !== 'ok') { if (r.kind !== 'dead') fail.push(`${u}（${r.why}）`); continue; }
    const title = W.norm(((r.html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const once = new Set();
    const l = lines(r.text, title).map((x) => ({ ...x, id: idOf(title, x) })).filter((x) => !once.has(x.id) && once.add(x.id));
    const sig = title + l.map((x) => x.id).join();
    if (l.length && !pages.some((p) => p.sig === sig)) {
      const t = W.norm(r.text).replace(/\s+/g, ' ');
      /* incl：サイト料金に人数が込みと書いてある／fee：別に入場料・施設利用料がある。自動で直す時の用心（auto-price.js） */
      pages.push({ url: u, title, lines: l, sig, incl: /(\d\s*(名|人)|[一二三四五六]名)(様)?[^。]{0,14}まで[^。]{0,60}(含|込)|(定員|\d\s*(名|人)(様)?まで)[^。]{0,12}(の料金|込み|含む)|人数(に関わらず|分込み)|(入園料|入場料|入村料|施設利用料|施設使用料|施設協力費|管理費)[^。]{0,30}(込|含)/.test(t), cols: /日帰り?(料金|利用)?\s?[\/・|]?\s?(ご?宿泊|1泊|一泊|泊)|(デイ(キャンプ)?|day)\s?[\/・|]?\s?(宿泊|1泊|ステイ)|(ご?宿泊|1泊)\s?[\/・|]?\s?(日帰り|デイ)/i.test(t), solo: /(ソロ|お?一人|1名)[^。]{0,18}(割引|割り引|無料|優待|特典|OFF|オフ)|ソロ割/.test(t), tax: /税抜|税別|消費税(別|は別)|外税|\+税/.test(t), fee: /入場料|入村料|入園料|施設利用料|施設使用料|管理費|清掃協力|環境(整備|保全|協力)/.test(t) });
    }
    for (const [s, x] of links(r.html || '', r.url || u)) queue.set(x, Math.max(s, queue.get(x) || 0));
  }
  const left = [...queue].filter(([u, s]) => !seen.has(key(u)) && s >= 5).length;
  return { pages, fail, left, opened: seen.size };
}
/** 答え（min/max の内訳）より安い・高い行で、まだ説明の無いもの */
function missed(book, min, max, skip = []) {
  const classOf = (p) => { const k = classify(String(p.quote)); return k === 'other' ? classify(`${p.label}`) : k; };
  const by = (l, k, f) => { const a = l.filter((p) => classOf(p) === k).map((p) => p.yen); return a.length ? f(...a) : null; };
  const sum = (l) => l.reduce((s, p) => s + p.yen, 0); const low = []; const high = []; const seen = new Set();
  const inMin = new Set(min.map((p) => p.yen)); const inMax = new Set(max.map((p) => p.yen));
  for (const p of book.pages) for (const x of p.lines) {
    if (x.kind !== 'site' && x.kind !== 'person') continue;
    if (skip.includes(x.id)) continue;
    if (seen.has(x.id)) continue; seen.add(x.id);
    const lo = by(min, x.kind, Math.min); const hi = by(max, x.kind, Math.max);
    if (!inMin.has(x.yen) && x.yen < (lo === null ? (x.kind === 'site' ? sum(min) : 0) : lo)) low.push({ ...x, url: p.url });
    else if (!inMax.has(x.yen) && x.yen > (hi === null ? sum(max) : hi) && x.yen <= 12000) high.push({ ...x, url: p.url });
  }
  return { low: low.sort((a, b) => a.yen - b.yen), high: high.sort((a, b) => b.yen - a.yen) };
}
module.exports = { collect, missed, lines, links };

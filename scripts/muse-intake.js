#!/usr/bin/env node
'use strict';
/**
 * Muse（または人）が出した訂正・追加の提案を、機械だけで確かめて当てる（2026-12-28）。AI は使わない。
 * .github/workflows/muse.yml が、題が「Muse」で始まる Issue から呼ぶ。
 *
 *   node scripts/muse-intake.js --selftest
 *   node scripts/muse-intake.js --in=本文.txt [--out=返信.md] [--pick=1,3] [--write]
 *
 * 通す条件：引用がその公式ページに今も載っている・金額がその引用の中にある・合計はこの台本が足す。
 * 1つでも確かめられなければ、その提案は丸ごと落とす（推測で埋めない）。
 */
const fs = require('fs');
const path = require('path');
const W = require('./watch-official.js');
const P = require('./price-book.js');

const DATA = path.join(__dirname, '..', 'data', 'campgrounds.json');
const PREFS = ['神奈川', '静岡', '山梨', '千葉', '東京'];
const ISLANDS = /大島町|利島村|新島村|神津島村|三宅村|御蔵島村|八丈町|青ヶ島村|小笠原村/;
const CLOSE = /閉鎖|閉業|閉園|閉場|廃業|廃止|営業(を)?終了|閉店/;
const CLOSE_SOFT = /休業|休園|受付終了|予定|冬季|冬期|本日|今季|今シーズン|シーズン/;
const SOLO_NG = /(ソロ|お?一人|お?1人|1名)[^。]{0,12}(不可|お断り|ご遠慮|できません)|(団体|ファミリー|家族)[^。]{0,6}(専用|限定|のみ)|2名(様)?(以上|から)/;
const MAX_ITEMS = 20;
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const yen = (v) => `${v.toLocaleString('en-US')}円`;
const flat = (s) => W.norm(s).replace(/\s+/g, '');
/** 画面と返信に出す短い言葉。記号を落とす */
const clean = (s, n) => W.norm(s).replace(/[<>`@#|*_[\]{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const host = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.host.replace(/^www\./, '') : null; } catch { return null; } };
class Ng extends Error {}
const need = (c, m) => { if (!c) throw new Ng(m); };

/** 本文から提案の配列を取り出す */
function parse(body) {
  const s = String(body || '').replace(/[“”]/g, '"');
  const block = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = block ? block[1] : s.slice(s.indexOf('['), s.lastIndexOf(']') + 1);
  let a; try { a = JSON.parse(src); } catch (e) { throw new Ng(`提案の形が読めない（JSON でない）: ${e.message}`); }
  need(Array.isArray(a), '提案が配列（[ ] で囲んだ形）でない');
  need(a.length <= MAX_ITEMS, `1回に ${MAX_ITEMS} 件まで（${a.length} 件あった）`);
  return a;
}

/** 引用が、そのページに今あること。hosts を渡したら公式のサイトに限る */
async function evidence(read, e, hosts, what) {
  need(e && typeof e.url === 'string' && typeof e.quote === 'string', `${what}：公式の引用か URL が無い`);
  const h = host(e.url);
  need(h, `${what}：URL の形がおかしい`);
  need(!W.BOOKING.test(e.url), `${what}：予約サイト・SNS は根拠にできない`);
  need(!hosts || hosts.has(h), `${what}：登録してある公式サイトと違う所（${h}）`);
  const q = flat(e.quote);
  need(q.length >= 4 && q.length <= 200, `${what}：引用は4〜200字`);
  const r = await read(e.url);
  need(r.kind === 'ok', `${what}：公式ページが読めない（${r.why}）`);
  if (r.url && hosts) need(hosts.has(host(r.url)), `${what}：別のサイトに飛ばされた`);
  need(flat(r.text).includes(q), `${what}：引用が公式ページに無い「${clean(e.quote, 60)}」`);
  return { url: e.url, quote: W.norm(e.quote).replace(/\s+/g, ' ').replace(/[「」]/g, '').trim(), text: r.text };
}
/** 行の後ろから、言葉の切れ目で40字ほど残す（見出しの前のよその文を落とす） */
function short(t) {
  const w = String(t).split(' '); let o = w.pop(); while (w.length && (o.length < 10 || `${w[w.length - 1]} ${o}`.length <= 42) && !/^(予約|PRICE|ご利用料金)$/.test(w[w.length - 1]) && !/[。!]$/.test(w[w.length - 1])) o = `${w.pop()} ${o}`; return o;
}
async function parts(read, list, hosts, what, book) {
  need(Array.isArray(list) && list.length >= 1 && list.length <= 6, `${what}：内訳が無い`);
  const out = [];
  for (const p of list) {
    if (typeof p === 'string') { /* 番号で選ぶ形。文字と金額は機械が公式から取った物を使う */
      const pg = book.pages.find((x) => x.lines.some((l) => l.id === p)); need(pg, `${what}：番号 ${clean(p, 10)} の行が、今の公式に無い`);
      const l = pg.lines.find((x) => x.id === p);
      const q = short(l.text); const nm = pg.title.split(/\s*[|｜〜]\s*|\s-\s/)[0];
      const name = clean(q.replace(/\s*¥?\s*[\d,.]+\s*円?$/, '').replace(/^[^ぁ-んァ-ヶ一-龠a-z【(]+/i, '').replace(/[=:]\s*$/, ''), 40) || '料金';
      out.push({ yen: l.yen, label: /サイト/.test(nm) && !/サイト/.test(name) && nm.length <= 20 ? `${clean(nm, 20)} ${name}` : name, url: pg.url, quote: q, text: '', full: l.text, kind: l.kind, day: l.kind === 'day' }); continue;
    }
    need(Number.isInteger(p.yen) && p.yen >= 100 && p.yen <= 50000, `${what}：金額がおかしい（${clean(p.yen, 12)}）`);
    const e = await evidence(read, p, hosts, what);
    need(W.hasPrice(W.norm(e.quote), p.yen) || new RegExp(`(?<![\\d,.])(?:${p.yen}|${p.yen.toLocaleString('en-US')})(?![\\d,.])`).test(W.norm(e.quote)), `${what}：${yen(p.yen)} が引用の中に無い`);
    need(W.norm(e.quote).replace(/[\d,¥円\s\W_]/gu, '').length + (W.norm(e.quote).replace(/円/g, '').match(/[ぁ-んァ-ヶ一-龠]/g) || []).length >= 2, `${what}：引用が金額だけで、何の料金か分からない（名前も続けて写す）`);
    out.push({ yen: p.yen, label: clean(p.label, 45) || '料金', ...e });
  }
  return out;
}
const sum = (a) => a.reduce((s, p) => s + p.yen, 0);
async function price(read, p, hosts, c) {
  const book = await P.collect(c, read);
  const min = await parts(read, p.min, hosts, '安い時の料金', book);
  const max = p.max ? await parts(read, p.max, hosts, '高い時の料金', book) : min;
  /* 見落としの検査：答えより安い・高い行が公式に残っていたら、外す理由が無い限り差し戻す */
  const all = book.pages.flatMap((x) => x.lines); const skip = Array.isArray(p.skip) ? p.skip : [];
  for (const k of skip) need(k && all.some((l) => l.id === k.id) && clean(k.why, 40).length >= 3, `外す理由の書き方がおかしい（${clean(k && k.id, 10)}）`);
  const m = P.missed(book, min, max, skip.map((k) => k.id)); const rest = [...m.low.map((x) => ['安い', x]), ...m.high.map((x) => ['高い', x])];
  if (rest.length) { const e = new Ng(`答えより安い・高い料金が公式に ${rest.length} 行ある。使うか、外す理由（skip）を付けて出し直して`); e.rest = rest.slice(0, 25).map(([k, x]) => `${x.id} ${k}「${clean(x.text, 60)}」`); throw e; }
  const skipped = skip.map((k) => { const l = all.find((x) => x.id === k.id); return `「${clean(l.text, 45)}」→ ${clean(k.why, 40)}`; });
  const a = sum(min); const b = sum(max);
  need(b >= a, '高い時の合計が、安い時より小さい');
  need(a <= 12000, `1人の合計が 12,000円を超える（${yen(a)}）`);
  need(!p.notes || (Array.isArray(p.notes) && p.notes.length <= 3), '但し書きは3つまで');
  const notes = []; for (const n of p.notes || []) { const e = await evidence(read, n, hosts, '但し書き'); if (!notes.some((x) => flat(x.quote).replace(/~/g, '') === flat(e.quote).replace(/~/g, ''))) notes.push(e); }
  const line = (l) => l.map((x) => `${x.label} ${yen(x.yen)}`).join('＋') + (l.length > 1 ? `＝${yen(sum(l))}` : '');
  const quotes = [...new Set([...min, ...max].map((x) => `「${x.quote}」`))].join('、');
  const urls = [...new Set([...min, ...max].map((x) => x.url))];
  const note = `公式 ${quotes}。ソロ1名の合計は ${line(min)}${b > a ? `、高い時は ${line(max)}` : ''}${notes.length ? `。但し書き ${notes.map((n) => `「${n.quote}」`).join('')}` : ''}（${urls.join(' ')}）`;
  return { a, b, note, urls, skipped, min, max, book, gap: [[...min, ...max].some((x) => x.day) ? '日帰りの料金かもしれない行を選んでいる。公式を開いて確かめて' : '', book.fail.length ? `読めないページが ${book.fail.length} つある` : '', book.left ? `まだ見ていない料金ページが ${book.left} つある` : ''].filter(Boolean) };
}

/** 1件を確かめて { title, lines, warn, apply(list) } を返す。だめなら Ng を投げる */
async function check(p, list, read) {
  need(p && typeof p === 'object', '提案の形がおかしい');
  if (p.type === 'new') return checkNew(p, list, read);
  const c = list.find((x) => x.slug === p.slug);
  need(c, `登録に無い施設（slug: ${clean(p.slug, 40)}）`);
  need(c.status !== 'closed', 'もう閉業になっている');
  const hosts = new Set([c.officialUrl, ...(c.source || [])].flatMap((s) => String(s || '').match(/https?:\/\/[^\s）)」、。]+/g) || []).filter((u) => !W.BOOKING.test(u)).map(host).filter(Boolean));
  need(hosts.size, '公式サイトが登録されていない施設');

  if (p.type === 'price') {
    const r = await price(read, p, hosts, c);
    need(r.a !== c.priceMin || r.b !== c.priceMax || c.priceVerified !== true, '今の料金と同じ（直す所なし）');
    const keep = new Set(W.priceTokens(r.note).concat(r.a, r.b));
    const stale = W.priceTokens(`${c.priceNote}`).concat(c.priceMin, c.priceMax).filter((v) => v > 0 && !keep.has(v));
    const has = (s) => stale.some((v) => W.hasPrice(W.norm(s), v));
    const solo = String(c.soloComment || '').split(/(?<=。)/).filter((s) => !has(s)).join('');
    const caut = (c.cautions || []).filter((s) => !has(s) && !/料金が公式に|料金の数え方|料金幅|税込・|税別の|税込みか/.test(s));
    const cut = (c.cautions || []).filter((s) => !caut.includes(s));
    need(solo.trim() || !c.soloComment, '紹介文が古い金額の文だけなので、機械では直せない');
    const warn = [...r.gap];
    if (c.priceMin > 0 && (r.a > c.priceMin * 2 || r.a < c.priceMin / 2)) warn.push('金額が倍以上ちがう。公式を開いて確かめて');
    if (solo !== (c.soloComment || '')) warn.push('紹介文から古い金額の文を消す');
    if (cut.length) warn.push(`注意書きから料金の行を消す：${cut.map((s) => `「${clean(s, 80)}」`).join('')}`);
    if (c.priceVerified && r.b < c.priceMax) warn.push(`今ある高い時の料金（${yen(c.priceMax)}）が下がる。土日・季節の料金が抜けていないか確かめて`);
    const before = c.priceVerified ? `${yen(c.priceMin)}〜${yen(c.priceMax)}` : '料金は未確認';
    return { detail: r, title: `${c.name}：料金を直す`, lines: [`${before} → **${yen(r.a)}〜${yen(r.b)}**`, r.note, `今の登録：${clean(c.priceNote, 200) || 'なし'}`, ...(r.skipped.length ? [`外した料金：${r.skipped.join(' ／ ')}`] : [])], warn, slug: c.slug, apply() {
      Object.assign(c, { priceMin: r.a, priceMax: r.b, priceNote: r.note, priceVerified: true, lastVerified: today(), soloComment: solo });
      if (c.cautions) c.cautions = caut;
      delete c.needsPrice;
      c.source = [...new Set([...(c.source || []), ...r.urls])];
    } };
  }
  if (p.type === 'closed') {
    const e = await evidence(read, p, hosts, '閉業');
    need(CLOSE.test(e.quote), '引用に閉業・閉鎖の言葉が無い');
    need(!CLOSE_SOFT.test(e.quote), '一時的な休み・予定・季節の終わりかもしれない文なので、機械では閉業にしない');
    return { title: `${c.name}：閉業にして一覧から外す`, lines: [`公式「${e.quote}」（${e.url}）`], warn: ['施設まるごとの閉業か、一部の設備の話か、公式を開いて確かめて'], slug: c.slug, apply() {
      Object.assign(c, { status: 'closed', closedReason: 'closed_business', closedNote: `公式「${e.quote}」（${e.url}）`, season: `閉業（旧: ${c.season || '不明'}）`, lastVerified: today() });
    } };
  }
  throw new Ng(`知らない種類（type: ${clean(p.type, 20)}）`);
}

const nameKey = (s) => flat(s).toLowerCase().replace(/オートキャンプ場|キャンプ場|キャンプフィールド|キャンプ|campsite|camp|[・\-‐ー―（）()&.'’]/g, '');
async function checkNew(p, list, read) {
  const name = clean(p.name, 50); const address = clean(p.address, 80); const h = host(p.officialUrl);
  need(name.length >= 2, '施設名が無い');
  need(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug || '') && p.slug.length <= 50, 'slug は半角の英小文字・数字・ハイフンだけ');
  need(PREFS.includes(p.prefecture), '対象の県でない');
  const m = address.match(/^(神奈川県|静岡県|山梨県|千葉県|東京都)(?:[^市区町村]{1,5}郡)?(.{1,6}?[市区町村])/);
  need(m && m[1].startsWith(p.prefecture), '住所が都県名から始まっていない、または県が違う');
  need(!ISLANDS.test(address), '島は載せない');
  need(h && !W.BOOKING.test(p.officialUrl), '施設か自治体の公式サイトが要る');
  need(!list.some((c) => c.slug === p.slug || c.id === p.slug), 'もう載っている（slug が同じ）');
  const same = list.find((c) => (nameKey(c.name) === nameKey(name) && nameKey(name)) || (flat(c.address) === flat(address)));
  need(!same, `もう載っている（${same && same.name}）`);
  const hosts = new Set([h]);
  const top = await read(p.officialUrl);
  need(top.kind === 'ok', `公式サイトが読めない（${top.why}）`);
  need(flat(top.text + (top.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]).includes(flat(name)), '公式サイトに施設名が無い');
  const ad = await evidence(read, p.addressEvidence, hosts, '住所');
  const tail = flat(address).slice(flat(m[0]).length);
  need(flat(ad.quote).includes(flat(m[2])) && tail && flat(ad.quote).includes(tail), '住所が公式の引用と合わない');
  const tent = await evidence(read, p.tentEvidence, hosts, 'テント泊');
  need(/テント|フリーサイト|オートサイト|区画サイト|持(ち)?込/.test(tent.quote), '自分のテントで泊まれることが引用から分からない');
  const r = await price(read, p, hosts, { officialUrl: p.officialUrl, source: [ad.url, tent.url] });
  const ng = [top.text, ad.text, tent.text].map((t) => W.norm(t).match(SOLO_NG)).find(Boolean);
  need(!list.some((c) => host(c.officialUrl) === h) || p.sameSite === true, 'この公式サイトの施設はもう載っている');
  const warn = ['地図の位置は未確認のまま載る（ピンは出ない）', ...r.gap];
  if (ng) warn.push(`1人で泊まれないかもしれない文がある「${clean(ng[0], 40)}」。公式を開いて確かめて`);
  return { title: `【新しく載せる】${name}（${p.prefecture}）`, lines: [address, `${yen(r.a)}〜${yen(r.b)}`, r.note, `テント「${tent.quote}」`, p.officialUrl], warn, slug: p.slug, apply() {
    const three = { quietness: 3, scenery: 3, value: 3, access: 3, facility: 3 };
    list.push({ id: p.slug, slug: p.slug, name, prefecture: p.prefecture, area: m[2].replace(/(?<=.{2})[市町]$/, ''), status: 'active', address, type: 'campground', lat: 0, lng: 0, needsCoord: true,
      priceMin: r.a, priceMax: r.b, priceNote: r.note, features: {}, scores: three, scoresVerified: false, season: '要確認（公式に営業期間の記載を確認できていない）',
      soloComment: `${m[2]}にあるキャンプ場。自分のテントで1人で泊まると${yen(r.a)}から。`, tel: null, telNote: null, lastVerified: today(), priceVerified: true,
      officialUrl: p.officialUrl, reservationUrl: null, cautions: ['予約の要否と営業日は公式で確認'], source: [...new Set([p.officialUrl, ad.url, tent.url, ...r.urls])] });
  } };
}

async function run(body, list, read, pick) {
  const items = parse(body); const ok = []; const ng = []; const used = new Set();
  for (let i = 0; i < items.length; i++) {
    const n = i + 1;
    if (pick && !pick.includes(n)) continue;
    try {
      const r = await check(items[i], list, read);
      need(!used.has(r.slug), '同じ施設の提案が2つある（先の方だけ使う）');
      used.add(r.slug); ok.push({ n, ...r });
    } catch (e) {
      if (!(e instanceof Ng) && !(e instanceof TypeError)) throw e;
      const it = items[i] || {}; ng.push({ n, title: clean(it.name || it.slug || '?', 50), why: e instanceof Ng ? e.message : '提案の形がおかしい', slug: clean(it.slug, 50), rest: e.rest });
    }
  }
  return { ok, ng };
}
function reply({ ok, ng }, applied) {
  const s = [];
  if (applied) s.push(`### 当てた：${ok.length}件\n`);
  else s.push(`### 確かめられた提案：${ok.length}件\n`);
  for (const r of ok) s.push(`**${r.n}. ${r.title}**\n${r.lines.map((l) => `- ${l}`).join('\n')}${r.warn.length ? `\n${r.warn.map((w) => `- ⚠️ ${w}`).join('\n')}` : ''}\n`);
  if (ng.length) s.push(`### 使わない：${ng.length}件\n\n${ng.map((x) => `- ${x.n}. ${x.title}：${x.why}`).join('\n')}\n`);
  const back = ng.filter((x) => x.rest);
  if (back.length && !applied) s.push(`### Muse に差し戻す文（コピーして貼る）\n\n\`\`\`\n【差し戻し】次の施設は見落としがあるかもしれない。行を確かめて、使うなら min / max を直し、使わないなら skip に {"id":"番号","why":"理由"} を足して、この施設だけ JSON で出し直して。${back.map((x) => `■ ${x.slug}：${x.rest.join('、')}`).join(' ')}\n\`\`\`\n`);
  if (!applied) s.push(ok.length ? '---\n**本番に出すなら `OK` と返信。** 選ぶなら `OK 1,3` のように番号を付ける。出さないなら、この Issue を閉じるだけ。' : '本番に出すものは無い。この Issue は閉じていい。');
  return s.join('\n').replace(/@/g, '＠') + '\n';
}

async function selftest() {
  const ok = (c, m) => { if (!c) { console.error(`selftest 失敗: ${m}`); process.exit(1); } };
  const T = 'テスト山キャンプ場 山梨県南都留郡道志村1234番地 大人 1,200円 テント持込 1張 2,000円 繁忙期 テント 3,000円 当キャンプ場は2026年11月で閉業しました。 冬季休業のお知らせ';
  const read = async (u) => (/t\.example/.test(u) ? { kind: 'ok', text: T, html: `<title>テスト山キャンプ場</title>`, url: u } : { kind: 'error', why: '500' });
  const U = 'https://t.example/';
  const camp = () => [{ id: 'a', slug: 'a', name: '甲', status: 'active', address: '山梨県甲府市1', officialUrl: U, source: [U], priceMin: 1000, priceMax: 1000, priceNote: '「大人 1,000円」', priceVerified: true, soloComment: '川の横。1人1,000円。', cautions: [], season: '通年' }];
  const A = { label: '大人', yen: 1200, quote: '大人 1,200円', url: U }; const B = { label: 'テント', yen: 2000, quote: 'テント持込 1張 2,000円', url: U };
  const one = async (p, l = camp()) => { const r = await run(JSON.stringify([p]), l, read); r.ok.forEach((x) => x.apply()); return { ...r, l }; };
  const bk = (await P.collect(camp()[0], read)).pages[0].lines; const no = (y) => bk.find((x) => x.yen === y).id;
  const MAX = [A, { label: '繁忙期', yen: 3000, quote: '繁忙期 テント 3,000円', url: U }];
  ok((await one({ type: 'price', slug: 'a', min: [A, B] })).ng[0].rest.length === 1, '高い時の料金の見落としを差し戻す');
  ok((await one({ type: 'price', slug: 'a', min: MAX, max: MAX })).ng[0].rest[0].includes('安い'), '安い料金の見落としを差し戻す');
  ok((await one({ type: 'price', slug: 'a', min: [A, B], skip: [{ id: no(3000), why: '別の施設の料金' }] })).ok.length === 1, '理由を付ければ通る');
  ok((await one({ type: 'price', slug: 'a', min: [no(1200), no(2000)], max: [no(1200), no(3000)] })).l[0].priceMax === 4200, '番号で選べる');
  ok((await one({ type: 'price', slug: 'a', min: ['zzzzz'] })).ng.length === 1, '無い番号を落とす');
  let r = await one({ type: 'price', slug: 'a', min: [A, B], max: MAX });
  ok(r.ok.length === 1 && r.l[0].priceMin === 3200 && r.l[0].soloComment === '川の横。', '合計は台本が足し、古い金額の文を消す');
  ok((await one({ type: 'price', slug: 'a', min: [{ ...A, quote: '大人 1,500円', yen: 1500 }] })).ng.length === 1, '公式に無い引用を落とす');
  ok((await one({ type: 'price', slug: 'a', min: [{ ...A, quote: '1,200円' }] })).ng.length === 1, '金額だけの引用を落とす');
  ok((await one({ type: 'price', slug: 'a', min: [{ ...A, yen: 1100 }] })).ng.length === 1, '引用と違う金額を落とす');
  ok((await one({ type: 'price', slug: 'a', min: [{ ...A, url: 'https://t.example.evil.com/' }] })).ng.length === 1, '公式と違うサイトを落とす');
  ok((await one({ type: 'price', slug: 'a', min: [A], notes: [{ quote: '税別です', url: U }] })).ng.length === 1, '公式に無い但し書きを落とす');
  ok((await one({ type: 'price', slug: 'zzz', min: [A] })).ng.length === 1 && (await one(null)).ng.length === 1, '知らない施設・壊れた形を落とす');
  r = await one({ type: 'closed', slug: 'a', quote: '当キャンプ場は2026年11月で閉業しました', url: U }); ok(r.l[0].status === 'closed', '閉業');
  ok((await one({ type: 'closed', slug: 'a', quote: '冬季休業のお知らせ', url: U })).ng.length === 1, '休業は閉業にしない');
  const N = { type: 'new', slug: 'test-yama', name: 'テスト山キャンプ場', prefecture: '山梨', address: '山梨県南都留郡道志村1234番地', officialUrl: U, addressEvidence: { quote: '山梨県南都留郡道志村1234番地', url: U }, tentEvidence: { quote: 'テント持込 1張', url: U }, min: [A, B], max: MAX };
  const other = () => [{ ...camp()[0], officialUrl: 'https://z.example/' }];
  r = await one(N, other()); ok(r.l.length === 2 && r.l[1].needsCoord && r.l[1].area === '道志村', `新規 ${JSON.stringify(r.ng)}`);
  ok((await one({ ...N, address: '東京都八丈町1', prefecture: '東京' }, other())).ng.length === 1, '島は落とす');
  ok((await one({ ...N, address: '山梨県南都留郡道志村9999番地' }, other())).ng.length === 1, '番地が違えば落とす');
  let bad = 0; try { parse('こんにちは'); } catch (e) { bad = e instanceof Ng ? 1 : 0; } ok(bad, 'JSON でない本文');
  ok(!reply({ ok: [], ng: [{ n: 1, title: 'x', why: '@everyone' }] }).includes('@'), '@ で人を呼ばない');
  console.log('muse-intake selftest OK');
}

async function main() {
  const args = process.argv.slice(2); const opt = (k) => (args.find((x) => x.startsWith(`--${k}=`)) || '').slice(k.length + 3);
  await selftest();
  if (args.includes('--selftest')) return;
  const raw = fs.readFileSync(DATA, 'utf8'); const list = JSON.parse(raw); const fmt = (a) => JSON.stringify(a, null, 2) + '\n';
  if (fmt(list) !== raw) throw new Error('campgrounds.json の書式が想定と違う。書き戻すと全行が変わるので止めた');
  const pick = opt('pick') ? opt('pick').split(',').map(Number) : null; const write = args.includes('--write');
  let md; let n = 0;
  try {
    const r = await run(fs.readFileSync(opt('in'), 'utf8'), list, W.read, pick);
    n = r.ok.length; if (write) r.ok.forEach((x) => x.apply());
    md = reply(r, write);
  } catch (e) { if (!(e instanceof Ng)) throw e; md = `### 読めなかった\n\n${clean(e.message, 200)}\n`; }
  await W.closeBrowser();
  if (write && n) fs.writeFileSync(DATA, fmt(list));
  if (opt('out')) fs.writeFileSync(opt('out'), md); console.log(md);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `count=${n}\n`);
}
module.exports = { check, Ng };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });

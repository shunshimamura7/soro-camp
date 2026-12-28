#!/usr/bin/env node
'use strict';
/**
 * 公式サイトの無料の見張り（2026-12-27。しゅん「いいよ」）。AI は使わない＝クレジット0。
 * GitHub Actions（.github/workflows/watch.yml）が週1回まわす。
 *
 * やること
 *  1. 料金：最初の回に「priceNote の金額が公式のどのページに載っているか」を覚え、次から同じページを見る
 *     - 全部の金額がまだ載っている → status ok（詳細ページに「同じ料金を確認」と日付）
 *     - 1つでも消えた → 2回続いたら status changed（「料金が変わったかも」）
 *     - ページが読めない・中身が極端に短い → 何も言わない（消えたことにしない）
 *  2. 休業・閉鎖・料金改定などの語がある文が新しく増えた → report.md に書くだけ（画面には出さない）
 *  3. 公式のリンク切れ（404・410・名前が引けない）が2回続いた → report.md
 *  4. なっぷの sitemap と市町村の一覧に増えた施設 → report.md（掲載はしない。人と Claude が門で確かめる）
 *
 * やらないこと：data/campgrounds.json を書き換えない。金額を読み取って直さない。施設を足さない。
 * robots.txt で断られた所・403 の所は見ない（回避しない）。UA は正直に名乗る。
 *
 * 出力：data/watch-status.json（画面が読む）／data/watch/state.json（覚え書き）／data/watch/report.md（まとめ）
 *
 *   node scripts/watch-official.js --selftest
 *   node scripts/watch-official.js [--only=slug,slug] [--no-discovery] [--dry]
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const F = {
  data: path.join(ROOT, 'data', 'campgrounds.json'),
  status: path.join(ROOT, 'data', 'watch-status.json'),
  state: path.join(ROOT, 'data', 'watch', 'state.json'),
  report: path.join(ROOT, 'data', 'watch', 'report.md'),
};
const UA = 'Mozilla/5.0 (compatible; soro-camp-watch/1.0; +https://soro-camp.pages.dev/about/)';
const TIMEOUT = 25000;
const DELAY = 1500;
const BOOKING = /nap-camp\.com|yadosys|chillnn|select-type|jalan|rakuten|reserva\.be|airrsv|489pro|coubic|489ban|temairazu|hinata|instagram|facebook|twitter|\/\/(?:www\.)?x\.com|line\.me|google\.|youtube|goo\.gl/i;
const PRICE_LINK = /料金|価格|利用案内|ご利用|施設案内|プラン|サイト案内|キャンプ場|price|charge|fee|plan|guide|camp|site/i;
const ALERT = /閉鎖|閉業|閉園|廃業|営業(を)?終了|休業|臨時休|休園|休止|受付(を)?停止|料金(の)?改定|価格(の)?改定|値上げ|新料金/;

/** まるごとの閉業かもしれない文（判断は auto-close.js） */
const PERM = /閉鎖|閉業|閉園|閉場|閉館|廃業|廃止|閉店|営業(を)?終了/;
const args = process.argv.slice(2);
const opt = (k) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : undefined; };
const has = (k) => args.includes(`--${k}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const h8 = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

/* ── 文字の扱い ── */
const norm = (s) => String(s || '').normalize('NFKC').replace(/[，､]/g, ',').replace(/(\d)\s*,\s*(\d{3})/g, '$1,$2');
const htmlToText = (html) => norm(
  html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h\d|dd|dt|section|td|th)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&yen;|&#165;|&#xa5;/gi, '¥').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/g, '&')
).replace(/[ \t\u3000]+/g, ' ');

/** priceNote から見張る金額を取る。公式の引用「…」の中を優先し、無ければ全文 */
function priceTokens(note) {
  const n = norm(note).replace(/https?:\/\/\S+/g, ' ');
  const pick = (t) => [...t.matchAll(/(?:¥\s*(\d{1,3}(?:,\d{3})+|\d{3,6}))|(?:(\d{1,3}(?:,\d{3})+|\d{3,6})\s*円)/g)].map((m) => Number((m[1] || m[2]).replace(/,/g, '')));
  const q = pick([...n.matchAll(/「([^」]*)」/g)].map((m) => m[1]).join('\n'));
  return [...new Set(q.length ? q : pick(n))].filter((x) => x >= 100 && x <= 50000);
}
/** 金額が本文にあるか。コンマ入りはそのまま、コンマ無しは ¥ か 円 が隣にある時だけ（年号・電話を拾わない） */
function hasPrice(text, v) {
  const comma = v.toLocaleString('en-US');
  if (v >= 1000 && new RegExp(`(?<![\\d,])${comma}(?![\\d,])`).test(text)) return true;
  return new RegExp(`¥\\s*(?:${comma}|${v})(?![\\d,])|(?<![\\d,])(?:${comma}|${v})\\s*円`).test(text);
}
const alertLines = (text) => [...new Set(text.split(/[\n。]/).map((s) => s.trim()).filter((s) => s.length >= 6 && s.length <= 160 && ALERT.test(s)))];

/** 前回の覚え書きと今回の本文から、料金の状態を決める（ネットワークに触らない。selftest で見る） */
function judgePrice(prev, pages, date) {
  const readable = prev.pages.every((p) => pages[p.url] && pages[p.url].length >= Math.max(200, p.len * 0.3));
  if (!readable) return { ...prev };
  const text = prev.pages.map((p) => pages[p.url]).join('\n');
  const gone = prev.found.filter((v) => !hasPrice(text, v));
  if (gone.length === 0) return { ...prev, miss: 0, gone: [], status: prev.full ? 'ok' : null, at: date };
  const miss = (prev.miss || 0) + 1;
  return { ...prev, miss, gone, status: miss >= 2 ? 'changed' : prev.status === 'changed' ? 'changed' : null, at: date };
}

/* ── 通信 ── */
const hostQueue = new Map();
function onHost(url, fn) {
  const host = new URL(url).host;
  const p = (hostQueue.get(host) || Promise.resolve()).then(async () => { const r = await fn(); await sleep(DELAY); return r; });
  hostQueue.set(host, p.catch(() => {}));
  return p;
}
const robots = new Map();
/** robots.txt の Disallow（User-agent: *）を守る */
async function allowed(url) {
  const u = new URL(url);
  if (!robots.has(u.origin)) {
    robots.set(u.origin, (async () => {
      try {
        const r = await fetch(`${u.origin}/robots.txt`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
        if (r.status === 403 || r.status === 429) return null; // 断られている
        if (!r.ok) return [];
        const out = []; let on = false; let inAgents = false;
        for (const line of (await r.text()).split(/\r?\n/)) {
          const m = line.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
          if (!m) continue;
          const k = m[1].toLowerCase();
          if (k === 'user-agent') { if (!inAgents) on = false; inAgents = true; if (m[2] === '*') on = true; }
          else { inAgents = false; if (on && (k === 'disallow' || k === 'allow') && m[2]) out.push([k, m[2]]); }
        }
        return out;
      } catch { return []; }
    })());
  }
  const rules = await robots.get(u.origin);
  if (rules === null) return false;
  const p = u.pathname + u.search;
  let best = ['allow', ''];
  for (const [k, pat] of rules) {
    const re = new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(p) && pat.length >= best[1].length) best = [k, pat];
  }
  return best[0] === 'allow';
}
const cache = new Map();
/** 1ページ読む。{ kind: ok|dead|blocked|error, text, html, url } */
function read(url) {
  if (!cache.has(url)) cache.set(url, (async () => {
    if (!(await allowed(url))) return { kind: 'blocked', why: 'robots' };
    return onHost(url, async () => {
      for (let i = 0; i < 2; i++) {
        try {
          const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja' }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT) });
          if (r.status === 404 || r.status === 410) return { kind: 'dead', why: String(r.status) };
          if (r.status === 403 || r.status === 429) return { kind: 'blocked', why: String(r.status) };
          if (!r.ok) { if (i === 0) { await sleep(3000); continue; } return { kind: 'error', why: String(r.status) }; }
          if (!/html|xml|text/.test(r.headers.get('content-type') || 'text/html')) return { kind: 'error', why: 'html でない' };
          const buf = Buffer.from(await r.arrayBuffer());
          const cs = ((r.headers.get('content-type') || '').match(/charset=([\w-]+)/i) || buf.toString('latin1', 0, 3000).match(/charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
          let html; try { html = new TextDecoder(cs).decode(buf); } catch { html = buf.toString('utf8'); }
          let text = htmlToText(html);
          if (text.replace(/\s/g, '').length < 400) { const j = await render(url); if (j) { html = j; text = htmlToText(j); } }
          return { kind: 'ok', html, text, url: r.url };
        } catch (e) {
          const code = (e.cause && e.cause.code) || e.name;
          if (code === 'ENOTFOUND') { if (i === 0) { await sleep(3000); continue; } return { kind: 'dead', why: '名前が引けない' }; }
          if (i === 1) return { kind: 'error', why: code };
          await sleep(3000);
        }
      }
      return { kind: 'error', why: '不明' };
    });
  })());
  return cache.get(url);
}
/** 本文が JS で描かれるページだけ、入っていれば Playwright で開く */
let browser;
async function render(url) {
  if (browser === undefined) {
    browser = (async () => { try { return await require('playwright').chromium.launch(); } catch { return null; } })();
  }
  const b = await browser;
  if (!b) return null;
  const p = await b.newPage({ userAgent: UA, locale: 'ja-JP' });
  try { await p.goto(url, { waitUntil: 'networkidle', timeout: 30000 }); return await p.content(); } catch { return null; } finally { await p.close(); }
}

/** 公式トップから、同じサイトの料金ページらしいリンクを最大6本 */
function priceLinks(html, base) {
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u; try { u = new URL(m[1].replace(/&amp;/g, '&'), base); } catch { continue; }
    if (u.host !== new URL(base).host || !/^https?:$/.test(u.protocol) || /\.(pdf|jpe?g|png|gif|zip|docx?|xlsx?)$/i.test(u.pathname)) continue;
    u.hash = '';
    const label = m[2].replace(/<[^>]+>/g, ' ');
    const s = (/料金|price|charge|fee/i.test(label + u.pathname) ? 3 : 0) + (/利用案内|ご利用|プラン|plan|guide/i.test(label + u.pathname) ? 2 : 0) + (PRICE_LINK.test(label + u.pathname) ? 1 : 0);
    if (s > 0) out.push([s, u.href]);
  }
  return [...new Map(out.sort((a, b) => b[0] - a[0]).map((x) => [x[1], x])).keys()].slice(0, 6);
}
const urlsIn = (s) => (String(s || '').match(/https?:\/\/[^\s）)」、。\]]+/g) || []);

/** 最初の回：金額がどのページに載っているかを覚える */
async function baseline(c, top) {
  const want = priceTokens(c.priceNote);
  if (!c.priceVerified || want.length === 0) return null;
  const urls = [...new Set([c.officialUrl, ...urlsIn(c.priceNote), ...(c.source || []).flatMap(urlsIn)])].filter((u) => u && !BOOKING.test(u));
  const pages = []; let left = want.slice();
  const visit = async (u) => {
    if (left.length === 0) return;
    const r = u === c.officialUrl ? top : await read(u);
    if (!r || r.kind !== 'ok') return;
    const hit = left.filter((v) => hasPrice(r.text, v));
    if (hit.length) { pages.push({ url: u, len: r.text.length }); left = left.filter((v) => !hit.includes(v)); }
  };
  for (const u of urls) await visit(u);
  if (left.length && top.kind === 'ok') for (const u of priceLinks(top.html, top.url)) if (!urls.includes(u)) await visit(u);
  if (pages.length === 0) return null;
  return { pages, found: want.filter((v) => !left.includes(v)), full: left.length === 0, miss: 0, gone: [], status: null, at: today() };
}
const verOf = (c) => h8(JSON.stringify([c.priceMin, c.priceMax, c.priceNote, c.officialUrl]));

async function checkCamp(c, prev, report) {
  const top = await read(c.officialUrl);
  const s = { ver: verOf(c), dead: 0, words: prev && prev.words, price: null };
  if (top.kind === 'dead') {
    s.dead = ((prev && prev.dead) || 0) + 1;
    if (s.dead >= 2) report.dead.push(`${c.name}（${c.prefecture}）: ${c.officialUrl} … ${top.why}`);
  }
  if (top.kind !== 'ok') report.unread.push(`${c.name}: ${top.why}`);
  const same = prev && prev.ver === s.ver && prev.price;
  if (same) {
    const pages = {};
    for (const p of prev.price.pages) { const r = p.url === c.officialUrl ? top : await read(p.url); if (r.kind === 'ok') pages[p.url] = r.text; }
    s.price = judgePrice(prev.price, pages, today());
    if (s.price.status === 'changed') report.price.push(`${c.name}（${c.prefecture}）: ${s.price.gone.map((v) => `${v.toLocaleString()}円`).join('・')} が公式から消えた … ${prev.price.pages.map((p) => p.url).join(' ')}`);
  } else s.price = await baseline(c, top);
  if (top.kind === 'ok') {
    const lines = alertLines(top.text);
    if (prev && prev.words) for (const l of lines) if (!prev.words.includes(h8(l))) report.words.push(`${c.name}（${c.prefecture}）: 「${l.slice(0, 80)}」 … ${c.officialUrl}`);
    s.close = lines.filter((l) => PERM.test(l)).slice(0, 5).map((l) => l.slice(0, 160)); if (!s.close.length) delete s.close;
    s.words = [...new Set([...((prev && prev.words) || []), ...lines.map(h8)])].slice(-60);
  }
  return s;
}

/** 新しい施設の候補：なっぷの sitemap（1〜2回の通信）と、市町村の一覧ページのリンク文字 */
async function discovery(prev, report) {
  const next = { nap: { ...(prev.nap || {}) }, muni: { ...(prev.muni || {}) } };
  try {
    const { listIds } = require('./nap-camp-sitemap.js');
    const by = await listIds();
    for (const p of ['kanagawa', 'shizuoka', 'yamanashi', 'chiba', 'tokyo']) {
      const ids = [...(by.get(p) || [])];
      if (ids.length < 20) { report.notes.push(`なっぷ ${p} が ${ids.length} 件しか取れない（形が変わったかも）`); continue; }
      const old = prev.nap && prev.nap[p];
      if (old) for (const id of ids) if (!old.includes(id)) report.fresh.push(`なっぷ: https://www.nap-camp.com/${p}/${id}`);
      next.nap[p] = [...new Set([...(old || []), ...ids])].sort((a, b) => a - b);
    }
  } catch (e) { report.notes.push(`なっぷの一覧が取れない: ${e.message}`); }
  try {
    const { MUNI_SOURCES } = require('./district-sweep.js');
    const urls = new Map();
    for (const [muni, m] of Object.entries(MUNI_SOURCES)) for (const s of m.sources || []) {
      if (s.layer !== 'L1') continue;
      for (const p of s.pages || []) { const u = typeof p === 'string' ? p : p && p.url; if (u && !BOOKING.test(u)) urls.set(u, muni); }
    }
    await pool([...urls], 6, async ([u, muni]) => {
      const r = await read(u);
      if (r.kind !== 'ok') { report.notes.push(`${muni} の一覧が読めない（${r.why}）: ${u}`); return; }
      const names = [...new Set([...r.html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((x) => htmlToText(x[1]).replace(/\s+/g, ' ').trim()).filter((t) => t.length >= 4 && t.length <= 40 && /キャンプ|camp|野営|バンガロー|自然の家|青少年/i.test(t)))];
      const old = prev.muni && prev.muni[u];
      if (old) for (const n of names) if (!old.includes(n)) report.fresh.push(`${muni}: 「${n}」 … ${u}`);
      next.muni[u] = [...new Set([...(old || []), ...names])];
    });
  } catch (e) { report.notes.push(`市町村の一覧が読めない: ${e.message}`); }
  return next;
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } }));
}

function selftest() {
  const ok = (c, m) => { if (!c) { console.error(`selftest 失敗: ${m}`); process.exit(1); } };
  ok(JSON.stringify(priceTokens('公式「大人８００円、サイト 2,500円」。合計3,300円')) === '[800,2500]', '引用の中の金額だけ取る');
  ok(priceTokens('大人1,000円+普通車2,000円').length === 2, '引用が無ければ全文');
  ok(hasPrice('入場料 800円', 800) && hasPrice('¥800', 800) && !hasPrice('電話 0554-800-123', 800), '1000円未満は円か¥が要る');
  ok(hasPrice('大人 2,500', 2500) && !hasPrice('12,500円', 2500) && !hasPrice('2500年', 2500), 'コンマ入りと桁の境');
  ok(hasPrice(norm('２ ，５００円'), 2500), '全角');
  const b = { pages: [{ url: 'u', len: 1000 }], found: [2500], full: true, miss: 0, gone: [], status: null, at: 'a' };
  const pad = 'あ'.repeat(900);
  ok(judgePrice(b, { u: `${pad}2,500円` }, 'd').status === 'ok', '載っていれば ok');
  ok(judgePrice({ ...b, full: false }, { u: `${pad}2,500円` }, 'd').status === null, '一部しか見張れない施設は ok と言わない');
  const m1 = judgePrice(b, { u: `${pad}3,000円` }, 'd'); ok(m1.status === null && m1.miss === 1, '1回目は黙る');
  ok(judgePrice(m1, { u: `${pad}3,000円` }, 'e').status === 'changed', '2回続いたら changed');
  ok(judgePrice(m1, {}, 'e').miss === 1 && judgePrice(b, { u: 'メンテナンス中' }, 'e').status === null, '読めない時は数えない');
  ok(judgePrice({ ...m1, miss: 2, status: 'changed' }, { u: `${pad}2,500円` }, 'f').status === 'ok', '戻れば ok');
  ok(alertLines('冬季休業のお知らせです。今日は晴れ').length === 1, '告知の語');
  console.log('selftest OK');
}

async function main() {
  if (has('selftest')) return selftest();
  selftest();
  const only = opt('only') && opt('only').split(',');
  const camps = JSON.parse(fs.readFileSync(F.data, 'utf8')).filter((c) => c.status === 'active' && c.officialUrl && (!only || only.includes(c.slug)));
  const prev = fs.existsSync(F.state) ? JSON.parse(fs.readFileSync(F.state, 'utf8')) : { camps: {}, found: {} };
  const report = { price: [], words: [], dead: [], fresh: [], unread: [], notes: [] };
  const next = { ranAt: today(), camps: only ? { ...prev.camps } : {}, found: prev.found || {} };
  let done = 0;
  await pool(camps, 10, async (c) => {
    try { next.camps[c.slug] = await checkCamp(c, prev.camps[c.slug], report); } catch (e) { report.notes.push(`${c.name}: ${e.message}`); if (prev.camps[c.slug]) next.camps[c.slug] = prev.camps[c.slug]; }
    if (++done % 50 === 0) console.log(`${done}/${camps.length}`);
  });
  if (!has('no-discovery') && !only) next.found = await discovery(prev.found || {}, report);
  if (browser) { const b = await browser; if (b) await b.close(); }

  /* 半分以上読めない回は、こちら側の故障とみなして何も書かない（全施設に誤った表示を出さない） */
  if (!only && report.unread.length > camps.length / 2) { console.error(`中止: ${report.unread.length}/${camps.length} が読めない`); process.exit(2); }
  const status = {};
  const bySlug = new Map(camps.map((c) => [c.slug, c]));
  for (const slug of Object.keys(next.camps).sort()) { const p = next.camps[slug].price; const c = bySlug.get(slug); if (c && p && p.status) status[slug] = { s: p.status, at: p.at, min: c.priceMin, max: c.priceMax }; }
  const changed = Object.values(status).filter((x) => x.s === 'changed').length;
  if (!only && changed > camps.length * 0.15) { console.error(`中止: 料金が変わったが ${changed} 件（多すぎる。読み方の故障を疑う）`); process.exit(3); }
  const watch = Object.values(next.camps).filter((x) => x.price);
  const sec = (t, a) => `## ${t}：${a.length}件\n\n${a.length ? a.sort().map((x) => `- ${x.replace(/@/g, '＠')}`).join('\n') : 'なし'}\n`;
  const md = [`# 公式サイトの見張り ${today()}\n`,
    `見た施設 ${camps.length}・読めなかった ${report.unread.length}・料金を見張れる ${watch.length}（うち全部の金額 ${watch.filter((x) => x.price.full).length}）・同じ料金を確認 ${Object.values(status).filter((x) => x.s === 'ok').length}\n`,
    '自動で画面に出るのは「料金が変わったかも」と「同じ料金を確認した日」だけ。ほかはここに書くだけで、直す・足す時は公式を開いて確かめる。\n',
    sec('料金が変わったかも', report.price), sec('休業・閉鎖・料金改定の新しい文', report.words), sec('公式のリンク切れ（2回続いた）', report.dead),
    sec('新しい施設の候補', report.fresh), sec('気づいたこと', report.notes), sec('読めなかった施設', report.unread)].join('\n');
  console.log(md.slice(0, 6000));
  if (has('dry')) return;
  fs.mkdirSync(path.dirname(F.state), { recursive: true });
  fs.writeFileSync(F.state, JSON.stringify(next) + '\n');
  fs.writeFileSync(F.status, JSON.stringify(status, null, 1) + '\n');
  /* 前の回の「やること」が埋もれないよう、告知・候補があった回は日付つきでも残す */
  fs.writeFileSync(F.report, md);
  /* Muse に渡す一覧（make-muse-list.js）の材料。45日で消える */
  const logFile = path.join(path.dirname(F.report), 'log.json');
  const log = fs.existsSync(logFile) ? JSON.parse(fs.readFileSync(logFile, 'utf8')) : [];
  const from = new Date(Date.now() - 45 * 86400e3).toISOString().slice(0, 10);
  for (const kind of ['words', 'dead', 'fresh']) for (const text of report[kind]) if (!log.some((x) => x.text === text)) log.push({ at: today(), kind, text });
  fs.writeFileSync(logFile, JSON.stringify(log.filter((x) => x.at >= from), null, 1) + '\n');
  if (report.price.length + report.words.length + report.dead.length + report.fresh.length > 0) fs.writeFileSync(path.join(path.dirname(F.report), `${today()}.md`), md);
}
const closeBrowser = async () => { if (browser) { const b = await browser; if (b) await b.close(); } };
module.exports = { priceTokens, hasPrice, judgePrice, verOf, norm, read, closeBrowser, BOOKING };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });

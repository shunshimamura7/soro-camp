#!/usr/bin/env node
/**
 * 東京（島を除く）の門の台帳を、なっぷ収穫（scripts/.nap-harvest/tokyo.json、76件・2026-12-24 完了）から組む。
 *
 * build-nap-triage-2026-10-10.js は住所が「◯◯県」で始まる前提なので、東京都用に分けた。仕分けは同じ3段:
 *   1. 島（伊豆諸島・小笠原）の住所は除外（しゅん 2026-12-24「島はなしね」）… islands に記録
 *   2. 既に data/campgrounds.json にある施設を除外（名前 OR 住所）
 *   3. 施設名に【…閉鎖】【…休業】【…営業状況確認中】がある行は `閉鎖疑い`
 *   残りは `UNMEASURED`（門の対象）
 *
 *   node scripts/build-tokyo-triage-2026-12-24.js           # dry run
 *   node scripts/build-tokyo-triage-2026-12-24.js --write
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const WRITE = process.argv.includes('--write');
const harvestPath = path.join(__dirname, '.nap-harvest', 'tokyo.json');
const outPath = path.join(ROOT, 'data', 'tokyo-nap-triage-2026-12-24.json');
if (fs.existsSync(outPath) && !process.argv.includes('--overwrite')) {
  console.error(`中止: ${outPath} が既にある（門の進捗が消えるので上書きしない）`);
  process.exit(1);
}
const prog = fs.readFileSync(harvestPath.replace(/\.json$/, '.progress.txt'), 'utf8');
if (!/完了 76\/76/.test(prog)) {
  console.error(`中止: 収穫が途中（${prog.trim()}）`);
  process.exit(1);
}
const rows = JSON.parse(fs.readFileSync(harvestPath, 'utf8'));
if (rows.some((r) => r.status !== 200)) throw new Error('status 200 でない行がある');

const norm = (s) => String(s || '').normalize('NFKC').replace(/ヶ/g, 'ケ').replace(/[\s　]/g, '');
const decode = (s) => String(s || '').replace(/&amp;/g, '&');
const ISLAND = /東京都(大島町|利島村|新島村|神津島村|三宅|三宅島|御蔵島村|八丈|八丈島|青ヶ島村|小笠原村)/;
const CLOSED = /【[^】]*(閉鎖|閉業|休業|休止|営業終了|営業状況確認中)[^】]*】/;
const muniOf = (a) => {
  const m = String(a || '').replace(/^東京都/, '').match(/^(.+?郡)?(.+?[市区町村])/);
  return m ? m[2] : '(不明)';
};

const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'campgrounds.json'), 'utf8'));
const names = new Set(list.map((c) => norm(c.name)));
const addrs = new Set(list.map((c) => norm(c.address)).filter(Boolean));

const out = [];
const islands = [];
let already = 0;
for (const r of rows) {
  const name = decode(r.name);
  if (!String(r.address).startsWith('東京都')) throw new Error(`東京都でない住所: ${r.id} ${r.address}`);
  if (ISLAND.test(r.address)) {
    islands.push({ napId: String(r.id), name, address: r.address });
    continue;
  }
  if (names.has(norm(name)) || addrs.has(norm(r.address))) {
    already++;
    continue;
  }
  const closed = CLOSED.test(name);
  out.push({
    napId: String(r.id),
    name,
    muni: muniOf(r.address),
    address: r.address,
    napUrl: r.url,
    latCandidate: r.latCandidate || null,
    lngCandidate: r.lngCandidate || null,
    officialUrl: null,
    verdict: closed ? '閉鎖疑い' : 'UNMEASURED',
    reason: closed ? 'なっぷの施設名に閉鎖・休業・営業状況確認中の表記がある' : null,
  });
}
const ledger = {
  generatedAt: '2026-12-24',
  source: 'scripts/.nap-harvest/tokyo.json（76/76 取得・status 200）',
  builtBy: 'scripts/build-tokyo-triage-2026-12-24.js',
  totals: {
    napTotal: rows.length,
    islandsExcluded: islands.length,
    alreadyListed: already,
    closedByName: out.filter((r) => r.verdict === '閉鎖疑い').length,
    gateCandidates: out.filter((r) => r.verdict === 'UNMEASURED').length,
    rows: out.length,
  },
  islands,
  rows: out,
};
console.log(JSON.stringify(ledger.totals));
for (const i of islands) console.log(`  島で除外: ${i.napId} ${i.name} … ${i.address}`);
if (WRITE) {
  fs.writeFileSync(outPath, `${JSON.stringify(ledger, null, 1)}\n`);
  console.log(`書いた: ${outPath}`);
} else console.log('dry run（--write で書く）');

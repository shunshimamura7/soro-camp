/**
 * 2026-12-24 総点検（バグ修正B）で見つかったデータの食い違い2件を直す。
 *
 * - pgf-camp：features.shower が true だったが根拠は「天然湧水の滝」。公式のよくある質問に
 *   「シャワーはございませんが、近くに小糸川温泉があります。」（https://camp.pgf.land/?page_id=84）。
 *   false は公式根拠つきの時だけ → 根拠があるので false＋showerNote に引用。
 * - eureka-camp-village：公式URLが無く、料金の出典がなっぷだけなのに priceVerified が true。
 *   2026-12-24 に検索しても施設公式・自治体公式は見つからず（なっぷのみ）。
 *   掲載の門（予約サイト単独は不可）により、2026-12-18 の9件と同じく unverified＋needsVerify。
 *
 *   node scripts/apply-data-conflicts-2026-12-24.js          # dry run
 *   node scripts/apply-data-conflicts-2026-12-24.js --write
 */
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'data', 'campgrounds.json');
const WRITE = process.argv.includes('--write');
const raw = fs.readFileSync(FILE, 'utf8');
const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
const doc = JSON.parse(raw);
const list = Array.isArray(doc) ? doc : doc.campgrounds;
const get = (slug) => {
  const c = list.find((x) => x.slug === slug);
  if (!c) throw new Error(`見つからない: ${slug}`);
  return c;
};

const pgf = get('pgf-camp');
if (pgf.features.shower !== true) throw new Error('pgf-camp: shower が true でない（前提が変わった）');
pgf.features.shower = false;
pgf.features.showerNote = 'シャワーはございませんが、近くに小糸川温泉があります。（https://camp.pgf.land/?page_id=84）';
console.log('pgf-camp: shower true → false（公式の引用つき）');

const eu = get('eureka-camp-village');
if (eu.status !== 'active' || eu.officialUrl) throw new Error('eureka-camp-village: 前提が変わった');
eu.status = 'unverified';
eu.priceVerified = false;
eu.needsVerify = true;
eu.needsPrice = true;
// 料金はなっぷの記載でしかないので、表示する料金からは外す（priceNote が残ると validate が「付け忘れ」と警告する）。
// 元の文は needsVerifyNote に残す
eu.needsVerifyNote =
  '公式サイトが見つからない（2026-12-24 検索。出るのはなっぷ https://www.nap-camp.com/yamanashi/14539 だけ）。' +
  `料金はなっぷの記載で、公式では確かめていない（なっぷの記載：${eu.priceNote}）`;
delete eu.priceNote;
eu.priceMin = 0;
eu.priceMax = 0;
console.log('eureka-camp-village: active → unverified（公式なし）');

if (WRITE) {
  fs.writeFileSync(FILE, JSON.stringify(doc, null, 2).replace(/\n/g, EOL) + EOL, 'utf8');
  console.log('書き込んだ');
} else console.log('dry run（--write で書く）');

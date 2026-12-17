/**
 * 伊豆のなっぷ以外の洗い出し（2026-12-18）で見つけた候補7件を静岡の台帳に足す。
 * napId は D014〜D020（D001〜D013 は 2026-12-17 の discovery）。判定は merge-gate が書く。
 *
 *   node scripts/add-discovery-izu-2026-12-18.js          # dry run
 *   node scripts/add-discovery-izu-2026-12-18.js --write
 */
const fs = require('fs');
const path = require('path');
const LEDGER = path.join(__dirname, '..', 'data', 'shizuoka-nap-triage-2026-10-10.json');
const WRITE = process.argv.includes('--write');
const SOURCE = 'discovery-2026-12-18（伊豆：なっぷ以外。施設公式・自治体公式から）';

const ROWS = [
  ['D014', '南伊豆Geo Garden Hills（ジオガーデンヒルズ）キャンプ場', '南伊豆町', '静岡県賀茂郡南伊豆町伊浜2686-17', 'https://geo-garden.com/'],
  ['D015', '手石キャンプ場（TEISHI CAMPING GROUND）', '南伊豆町', '静岡県賀茂郡南伊豆町手石1212-1', 'https://teishicamping.github.io/'],
  ['D016', 'はまぼうキャンプ場', '下田市', '静岡県下田市吉佐美1751-3', 'https://ya62626.wixsite.com/hamabou-camp'],
  ['D017', 'ガーデンヴィラ白浜キャンプ場', '下田市', '静岡県下田市白浜2644-1', 'https://gardenvilla.jp/'],
  ['D018', 'negura campground', '函南町', '静岡県田方郡函南町平井1689-55', 'https://negura.website/'],
  ['D019', '森のキャンプベース（The Old Bus）', '沼津市', '静岡県沼津市西浦久料', 'https://theoldbus.net/campbase/'],
  ['D020', '赤沢ベイ -AkazawaBay- 海のキャンプ場', '伊東市', '静岡県伊東市赤沢', 'https://www.holly-izu.com/akazawabay'],
];

const raw = fs.readFileSync(LEDGER, 'utf8');
const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
const doc = JSON.parse(raw);
const have = new Set(doc.rows.map((r) => r.napId));
let added = 0;
for (const [napId, name, muni, address, officialUrl] of ROWS) {
  if (have.has(napId)) continue;
  doc.rows.push({ napId, name, muni, address, napUrl: null, latCandidate: null, lngCandidate: null, officialUrl, verdict: 'UNMEASURED', reason: null, source: SOURCE });
  added++;
}
console.log(`足す行 ${added}`);
if (WRITE && added) {
  fs.writeFileSync(LEDGER, (JSON.stringify(doc, null, 1) + '\n').replace(/\n/g, EOL));
  console.log('書いた');
}

/**
 * 伊豆のなっぷ以外の洗い出し（2026-12-18）で見つけた候補7件を静岡の台帳に足す。
 * napId は D014〜D020（D001〜D013 は 2026-12-17 の discovery）。判定は merge-gate が書く。
 *
 *   node scripts/add-discovery-izu-2026-12-18.js          # dry run
 *   node scripts/add-discovery-izu-2026-12-18.js --write
 */
const fs = require('fs');
const path = require('path');
const LEDGERS = {
  shizuoka: path.join(__dirname, '..', 'data', 'shizuoka-nap-triage-2026-10-10.json'),
  yamanashi: path.join(__dirname, '..', 'data', 'yamanashi-nap-triage-2026-10-06.json'),
};
const WRITE = process.argv.includes('--write');
const SOURCE = {
  shizuoka: 'discovery-2026-12-18（伊豆：なっぷ以外。施設公式・自治体公式から）',
  yamanashi: 'discovery-2026-12-18（山梨：道志村役場・丹波山村役場の一覧、山梨県公式、施設公式から）',
};

const ROWS = [
  // [napId, 名前, 市町村, 住所, 公式URL, 台帳]  ※ D021〜D024 は神奈川の洗い出し候補に使ったが全部門落ちで台帳には足していない
  ['D014', '南伊豆Geo Garden Hills（ジオガーデンヒルズ）キャンプ場', '南伊豆町', '静岡県賀茂郡南伊豆町伊浜2686-17', 'https://geo-garden.com/', 'shizuoka'],
  ['D015', '手石キャンプ場（TEISHI CAMPING GROUND）', '南伊豆町', '静岡県賀茂郡南伊豆町手石1212-1', 'https://teishicamping.github.io/', 'shizuoka'],
  ['D016', 'はまぼうキャンプ場', '下田市', '静岡県下田市吉佐美1751-3', 'https://ya62626.wixsite.com/hamabou-camp', 'shizuoka'],
  ['D017', 'ガーデンヴィラ白浜キャンプ場', '下田市', '静岡県下田市白浜2644-1', 'https://gardenvilla.jp/', 'shizuoka'],
  ['D018', 'negura campground', '函南町', '静岡県田方郡函南町平井1689-55', 'https://negura.website/', 'shizuoka'],
  ['D019', '森のキャンプベース（The Old Bus）', '沼津市', '静岡県沼津市西浦久料', 'https://theoldbus.net/campbase/', 'shizuoka'],
  ['D020', '赤沢ベイ -AkazawaBay- 海のキャンプ場', '伊東市', '静岡県伊東市赤沢', 'https://www.holly-izu.com/akazawabay', 'shizuoka'],
  ['D025', 'リバーサイド・マイシーン', '道志村', '山梨県南都留郡道志村12344', 'https://www.doshi-kanko.jp/camp/riversidemyscene/', 'yamanashi'],
  ['D026', '兜山キャンプ場', '笛吹市', '山梨県笛吹市春日居町下岩下大日向1377', 'https://kabutoyama-camp.com/', 'yamanashi'],
  ['D027', '山梨県立武田の杜保健休養林 キャンプ場', '甲府市', '山梨県甲府市山宮町片山3371', 'https://www.pref.yamanashi.jp/kenyurin/70_003.html', 'yamanashi'],
  ['D028', '金峰山荘キャンプ場', '山梨市', '山梨県山梨市柳平41', 'https://kinpusansou.com/play/camp/', 'yamanashi'],
  ['D029', '奥秋テント村', '丹波山村', '山梨県北都留郡丹波山村', 'http://www.vill.tabayama.yamanashi.jp/kanko/shisetsu.html', 'yamanashi'],
];

for (const key of Object.keys(LEDGERS)) {
  const raw = fs.readFileSync(LEDGERS[key], 'utf8');
  const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
  const doc = JSON.parse(raw);
  const have = new Set(doc.rows.map((r) => r.napId));
  let added = 0;
  for (const [napId, name, muni, address, officialUrl, k] of ROWS) {
    if (k !== key || have.has(napId)) continue;
    doc.rows.push({ napId, name, muni, address, napUrl: null, latCandidate: null, lngCandidate: null, officialUrl, verdict: 'UNMEASURED', reason: null, source: SOURCE[key] });
    added++;
  }
  console.log(`${key}: 足す行 ${added}`);
  if (WRITE && added) {
    fs.writeFileSync(LEDGERS[key], (JSON.stringify(doc, null, 1) + '\n').replace(/\n/g, EOL));
    console.log('書いた');
  }
}

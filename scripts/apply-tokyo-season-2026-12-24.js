/**
 * 東京の新規20件のうち、門の調査で公式に営業期間の記載が見つかったものに season を入れる（2026-12-24）。
 * 根拠は scripts/.gate-raw/tk-out-0*.json の reason にある公式の引用。読めないもの・矛盾するものは
 * 「要確認」のまま残す（川井：通年かどうか不明で休業中、氷川：年始以降の掲示なし、わんダフル・MAGONOTE・TENKOO・境渓谷：記載なし）。
 *
 *   node scripts/apply-tokyo-season-2026-12-24.js          # dry run
 *   node scripts/apply-tokyo-season-2026-12-24.js --write
 */
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'data', 'campgrounds.json');
const WRITE = process.argv.includes('--write');
const SEASON = {
  'ural-village-akiruno': '3月上旬〜12月中旬（冬期休業 2026年12月21日〜2027年3月5日。公式）',
  'shizenjin-mura': '通年（年末年始を除き年中無休。公式）',
  'ootake-camp': '通年（木曜定休・祝日は営業。公式）',
  'yamanofurusato-camp': '通年（休園は年末年始 12/29〜1/3。公式）',
  'hyakkenjaya-camp': '3月〜12月中旬（冬季休業 12月中旬〜2月末。公式）',
  'nakachaya-camp': '3月下旬〜12月上旬（不定休。公式）',
  'seitouen-camp': '3月上旬〜12月中旬（2026年は12月13日で営業終了、2027年は3月上旬再開予定。公式）',
  'lodge-kanotoiwa': '3月中旬〜12月中旬（冬期休業 2026年12月21日〜2027年3月12日。公式）',
  'jonanjima-camp': '通年（毎週水曜定休、年末年始 12月26日〜1月5日は休み。公式）',
  'heiwajima-camp': '通年（12月28日夜間〜1月3日と悪天候時は休場。公式）',
  'nature-factory-machida': '通年（第1・第3火曜、12月28日〜1月4日ほか休館。公式）',
  'yuyakekoyake-camp': '4月〜11月（持ち込みテント。7〜9月以外は金土日祝と祝前日のみ。公式）',
  'kitaakigawa-kyukamura': '4月1日〜11月30日（冬期は休業、毎週月・火曜定休。公式）',
  'tonaka-hinohara': '通年（週末のみの営業。公式「オールシーズン営業」）',
};
const raw = fs.readFileSync(FILE, 'utf8');
const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
const list = JSON.parse(raw);
let n = 0;
for (const [slug, season] of Object.entries(SEASON)) {
  const c = list.find((x) => x.slug === slug);
  if (!c) throw new Error(`見つからない: ${slug}`);
  if (!/^要確認/.test(c.season || '')) throw new Error(`${slug}: season が要確認でない（${c.season}）`);
  c.season = season;
  n++;
  console.log(`${slug}: ${season}`);
}
if (WRITE) {
  fs.writeFileSync(FILE, JSON.stringify(list, null, 2).replace(/\n/g, EOL) + EOL, 'utf8');
  console.log(`書き込んだ: ${n} 件`);
} else console.log(`dry run（${n} 件）`);

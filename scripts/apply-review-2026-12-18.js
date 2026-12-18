/**
 * サイト総点検（2026-12-18、しゅん「このサイトの全てを見直して不具合をチェックして改善して」）で
 * 見つかったデータの不具合を直す。画面側の修正はコミットを見ること。
 *
 *   node scripts/apply-review-2026-12-18.js                  # dry run
 *   node scripts/apply-review-2026-12-18.js --write --force
 */
const fs = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '..', 'data', 'campgrounds.json');
const WRITE = process.argv.includes('--write') && process.argv.includes('--force');

const raw = fs.readFileSync(DATA, 'utf8');
const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
const list = JSON.parse(raw);
const serialize = (l) => (JSON.stringify(l, null, 2) + '\n').replace(/\n/g, EOL);
if (serialize(list) !== raw) { console.error('中止: 往復が原本と一致しない'); process.exit(1); }
const get = (slug, expect = {}) => {
  const c = list.find((x) => x.slug === slug);
  if (!c) throw new Error(`${slug} が無い`);
  for (const [k, v] of Object.entries(expect)) if (c[k] !== v) throw new Error(`${slug}.${k} が想定と違う: ${JSON.stringify(c[k])}`);
  return c;
};
const done = [];

// 1. 料金の上下が逆（priceMin 4,400 > priceMax 4,000）。priceNote は「税抜4,000円（税込4,400円）」で、
//    税込に直したときに max を直し忘れていた。一覧に「¥4,400〜¥4,000」と出ていた
{
  const c = get('yatsugatake-oizumi', { priceMin: 4400, priceMax: 4000 });
  c.priceMax = 4400;
  done.push('yatsugatake-oizumi: priceMax 4000 → 4400');
}

// 2. 紹介文が市内料金（1,700円）だけを書いていて、料金欄（市外 2,500円）と食い違って見えた
{
  const c = get('shimada-yamanoie', { priceMin: 2500 });
  const a = 'キャンプサイト1区画1,600円＋環境整備費100円で市内1,700円。';
  if (c.soloComment.includes(a)) {
    c.soloComment = c.soloComment.replace(a, 'キャンプサイト1区画＋環境整備費で、市外2,500円（島田市内に住む人は1,700円）。');
    done.push('shimada-yamanoie: 紹介文の料金を市外料金に');
  }
}

// 3. 公式URL（施設公式・自治体公式）が無いまま active になっていた10件（掲載の門1に反する）を再調査した結果
//    調査の生データ：scripts/.gate-raw/review-nourl-2026-12-18.json
{
  const c = get('hamaoka-sakyuu-camp', { status: 'active' });
  c.officialUrl = 'https://nagomi-hamaokasakyu.com/camp/';
  done.push('hamaoka-sakyuu-camp: 公式（浜岡砂丘なごみ）を見つけて officialUrl を入れた');
}
const SEEN = {"hadano-togawa-camp": "http://www.kanagawa-park.or.jp/hadanotokawa/about.html", "shizunami-beach-camp": "https://www.nap-camp.com/shizuoka/15655", "komeidoso-auto": "https://yamanakako.info/sisetsu.php?id=220", "magic-hour-camp": "https://www.nap-camp.com/shizuoka/15036/", "kokono-shizuoka": "https://www.city.shizuoka.lg.jp/shisetsu/s0000087.html", "sessokyo-camp": "https://www.nap-camp.com/shizuoka/16796", "ikenoya-family": "https://www.nap-camp.com/shizuoka/11810", "fukushigawa-auto": "https://www.nap-camp.com/yamanashi/11260", "nishitanzawa-nakagawa-lodge": "https://www.yamakita.net/stay/detail.php?id=11&type=2"};
const NOURL = {
  'hadano-togawa-camp': '県公式（秦野戸川公園）と指定管理者のサイトに宿泊キャンプ場の記載が無い。「杭やペグを打つテントやタープはご利用できません」（kanagawa-park.or.jp/hadanotokawa/about.html）。データの「入場500円＋サイト1,000円〜」に当たる記載も見つからない',
  'shizunami-beach-camp': '「静波海岸キャンプサイト」という名称の施設は見つからない。近い名前の「静波リゾートキャンプサイト」（牧之原市）も公式が見つからず、別施設の可能性が高い',
  'komeidoso-auto': '施設公式も自治体公式も見つからない（料金は民間の山中湖観光情報サイトの転載だけ。Instagram はログイン壁で運営者を確認できない）',
  'magic-hour-camp': '施設公式も自治体公式も見つからない（予約ページ reserva.be/magichourcamp は読めず、なっぷ・いこーよだけ）',
  'kokono-shizuoka': '施設公式も自治体公式も見つからない。名称・住所が一致する一次情報が無い',
  'sessokyo-camp': '施設公式も川根本町役場の掲載も見つからない（なっぷに「接岨」「崎平」の2件が別登録）',
  'ikenoya-family': '施設公式も川根本町役場の掲載も見つからない（なっぷ・hinata・静岡新聞系ポータルだけ）',
  'fukushigawa-auto': '施設公式も南部町・山梨県の掲載も見つからない（なっぷだけ。近くの別施設と住所は別）',
  'nishitanzawa-nakagawa-lodge': '施設公式も山北町役場の掲載も見つからない（山北町観光協会のページだけで、協会は公式扱いにしない）',
};
for (const [slug, why] of Object.entries(NOURL)) {
  const c = get(slug, { status: 'active' });
  if (c.officialUrl || c.reservationUrl) throw new Error(`${slug} に URL がある`);
  c.status = 'unverified';
  c.needsVerify = true;
  c.needsVerifyNote = `2026-12-18 総点検：公式URLが無いまま掲載していたので再調査。${why}（調べたページの一つ ${SEEN[slug]} ）。掲載の門1を満たさないので unverified に移した。公式が見つかれば active に戻す`;
  done.push(`${slug}: unverified`);
}

console.log(done.join('\n'));
if (WRITE) { fs.writeFileSync(DATA, serialize(list)); console.log('書いた'); }

/**
 * Google マップの施設ピンを needsCoord の施設に入れる（2026-12-18）。
 *
 * しゅん「地図のピンは Google map でキャンプ場名打てば出てくるからやってよ」（2026-12-18 02:51）。
 * 取得と照合は scripts/gmaps-pins-2026-12-18.py（結果 scripts/gmaps-pins-2026-12-18.json）。
 *
 * ## 採る条件（どれか1つ）
 *   A. verdict OK … Google の施設名がこちらの名前と一致（表記ゆれ除く／2文字組の重なり 0.6 以上）
 *                   かつ Google の住所にこちらの市区町村名が入っている
 *   B. 下の BY_NUMBER … 名前は英語⇔カタカナ等で機械照合に落ちたが、市区町村と番地の先頭の数字まで一致
 *      （2026-12-18 に1件ずつ目で確かめた）
 * ## 採らないもの
 *   - SKIP … 番地が違う（別の地点の可能性）
 *   - Google が施設ではなく「住所の位置」しか返さなかったもの（推定になるので使わない）
 *
 * coordsVerified は立てない（人が地図を見た記録ではない）。coordNote に取り方を残す。
 * GSI の機械検証は、このあと verify-coords-gsi.js → apply-gsi-flags.js で取り直す。
 *
 *   node scripts/apply-gmaps-pins-2026-12-18.js                  # dry run
 *   node scripts/apply-gmaps-pins-2026-12-18.js --write --force
 */
const fs = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '..', 'data', 'campgrounds.json');
const PINS = path.join(__dirname, 'gmaps-pins-2026-12-18.json');
const WRITE = process.argv.includes('--write') && process.argv.includes('--force');

const BY_NUMBER = new Set([
  'campfield-marc-west', 'buenavista-beach-club', 'ready-to-flight-narita', 'satoyama-camp-woodcliff',
  'woodpecker-camp', 'kiyosato-auberge-camp', 'dogs-garden-wildpark', 'camp-fantasea', 'solace-no-oka',
  'lake-lodge-yamanaka-camp', 'nat-park-isumi', 'moss-camp-field', 'ma-saison-otaki',
  'izunokuni-yagai-katsudo-center', 'oregonomi-camper',
  'doshi-9ji17ji', // 2回目（神奈川・山梨の追加分）：「9じ17じ道志オートキャンプ場」道志村10242 で番地一致
]);
const SKIP = new Set([
  'dogrun-camp-fukujuso', // こちら 平野140 / Google「ドッグキャンプ福寿 in 石割」平野1493-1
  'fuji-milkland-camp', // こちら 上井出3690 / Google「富士山キャンプランド」上井出3680
  // 国土地理院の逆ジオで落ちたもの（1回目の適用後に verify-coords-gsi.js で判明・2026-12-18）
  'garage-secret-base', // 住所 長泉町元長窪 / ピンは沼津市岡一色
  'tateyama-club', // 住所 館山市船形 / ピンは南房総市富浦町深名
  'oldbus-mori-campbase', // 海岸ぎりぎりで標高が取れず SUSPECT
  // 2回目（神奈川・山梨の追加分）
  'takeda-no-mori-camp', // Google は「健康の森サービスセンター」羽黒町1748 を返した（キャンプ場ではなく住所も別）
  'doshi-riverside-myscene', // Google は「道志川キャンプ場」12344-2（別名か隣接か不明）
]);

const raw = fs.readFileSync(DATA, 'utf8');
const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
const list = JSON.parse(raw);
const serialize = (l) => (JSON.stringify(l, null, 2) + '\n').replace(/\n/g, EOL);
if (serialize(list) !== raw) { console.error('中止: 往復が原本と一致しない'); process.exit(1); }

const pins = JSON.parse(fs.readFileSync(PINS, 'utf8'));
let n = 0;
const skipped = [];
for (const p of pins) {
  if (SKIP.has(p.slug)) { skipped.push(`${p.slug}（番地が違う）`); continue; }
  let pick = null;
  if (p.verdict === 'OK') pick = p.pick;
  else if (p.verdict === 'NAME_MISMATCH' && BY_NUMBER.has(p.slug)) pick = (p.candidates || [])[0];
  if (!pick) { skipped.push(`${p.slug}（${p.verdict}）`); continue; }
  const c = list.find((x) => x.slug === p.slug);
  if (!c) throw new Error(`${p.slug} が無い`);
  if (c.needsCoord !== true) continue;
  if (!(pick.lat > 24 && pick.lat < 46 && pick.lng > 122 && pick.lng < 154)) throw new Error(`${p.slug} の座標が日本の外`);
  c.lat = pick.lat;
  c.lng = pick.lng;
  delete c.needsCoord;
  delete c.coordsGsiChecked;
  // 「座標が未取得」の注意書きは、ピンが入ったので外す（残すと詳細ページで嘘になる）
  if (Array.isArray(c.cautions)) c.cautions = c.cautions.filter((t) => !/^\*\*座標が未取得。\*\*/.test(t));
  c.coordNote =
    `Googleマップの施設ピン（検索「${p.query}」→「${pick.name}」${pick.address || ''}、2026-12-18取得）。` +
    (p.verdict === 'OK' ? '施設名と市区町村が一致' : '名前は表記違い、市区町村と番地が一致');
  n++;
}
console.log(`入れる ${n} 件 / 入れない ${skipped.length} 件`);
skipped.forEach((s) => console.log('  - ' + s));
if (WRITE) { fs.writeFileSync(DATA, serialize(list)); console.log('書いた'); }

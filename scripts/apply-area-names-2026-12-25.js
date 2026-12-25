/**
 * 地域名（area）の表記ゆれをそろえる（2026-12-25 審査8「伊東／伊東市、沼津／沼津市、甲府／甲府市、
 * 山中湖／山中湖村／富士五湖（山中湖）…」）。**触るのは data/campgrounds.json の area だけ。**
 *
 * 決まり（同じ場所に呼び名が2つ以上あるものだけを直す。新しい呼び名は作らない）：
 * 1. 市は「市」を付けない（伊東・沼津・甲府・三浦 …）。例外は「山梨市」（県名とまぎれる）と、区まで書く政令市
 * 2. 町・村は、同じ町村で書き方が割れているものだけ、多い方（lib/areas.ts にあればその名前）へ
 * 3. 区切りは「・」だけ（かっこ・空白・区切りなしをやめる）。「市町村・地区」の2段まで
 * 4. 住所で確かめて、別の呼び名になっていた同じ場所を1つに（精進湖近く→精進湖 など。住所は変えない）
 *
 * slug と今の area が下の表と一致する時だけ書き換える（照合ガード。食い違えば止まる）。
 * 書き換えの前後で、エリアページ（lib/areas.ts・5件以上）が消えないことも確かめる。
 *
 *   node scripts/apply-area-names-2026-12-25.js          # dry run
 *   node scripts/apply-area-names-2026-12-25.js --write
 */
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'data', 'campgrounds.json');
const WRITE = process.argv.includes('--write');

/** slug: [今の area, 直した area, 住所で確かめた根拠] */
const FIX = {
  // ── 千葉
  'otaki-kenminnomori': ['大多喜町', '大多喜', '大多喜・平沢／大多喜・石神 に合わせる'],
  'otaki-sabo': ['大多喜町', '大多喜', '同上'],
  // ── 山梨：市は「市」なし
  'hiranoda-kyuyoson': ['上野原市', '上野原', '市は「市」なし'],
  'midori-taiyo-oka': ['上野原市', '上野原', '同上'],
  'kananomori-sanso': ['大月市', '大月', '同上'],
  'eureka-camp-village': ['大月市', '大月', '同上'],
  'berrypark-fishon-sisidome': ['都留市', '都留', '同上'],
  'camp-sauna-3set': ['都留市', '都留', '同上'],
  'nagomino-sato-tsuru': ['都留市', '都留', '同上'],
  'osawa-auto-camp': ['都留市', '都留', '同上'],
  'takaranoyama-fureai': ['都留市', '都留', '同上'],
  'natural-cafe-camp': ['甲州市', '甲州', '甲州・一之瀬 に合わせる'],
  'bighorn-auto-camp': ['甲斐市', '甲斐', '市は「市」なし'],
  'northland-campers-village': ['甲斐市', '甲斐', '同上'],
  'kofu-shinrinyoku-hiroba': ['甲府市', '甲府', '甲府／甲府・千代田湖 に合わせる'],
  'sosaku-no-mori-obina': ['甲府市', '甲府', '同上'],
  // ── 山梨：区切り・同じ場所の別名
  'ogayanagawa-keikoku': ['富士川町十谷', '富士川町・十谷', '区切りを「・」に'],
  'oishii-camp': ['富士河口湖町富士ヶ嶺', '富士河口湖町・富士ヶ嶺', '同上'],
  'fujigane-kogen': ['富士河口湖町富士ヶ嶺', '富士河口湖町・富士ヶ嶺', '同上'],
  'fujimiso-camp': ['山中湖村', '山中湖・山中', '住所 山中湖村山中'],
  'toshokan-autocamp-yamanakako': ['山中湖村', '山中湖・平野', '住所 山中湖村平野'],
  'fujinomori-yamanakako': ['富士五湖（山中湖）', '山中湖・平野', '住所 山中湖村平野'],
  'saiko-kohan-camp': ['富士五湖', '西湖', '住所 富士河口湖町西湖'],
  'saiko-tsuhara-camp': ['富士五湖', '西湖', '同上'],
  'camp-akaike': ['精進湖近く', '精進湖', '住所 富士河口湖町精進'],
  'back-yard-camp-shoji': ['河口湖・精進', '精進湖', '住所 富士河口湖町精進（河口湖ではなく精進湖）'],
  'shoji-lakeside-camp': ['河口湖・精進', '精進湖', '同上'],
  'yamabushi-autocamp': ['道志・山伏峠', '道志村・山伏峠', '住所 道志村。エリア名は「道志村」'],
  'folkwood-yatsugatake': ['八ヶ岳・小淵沢', '北杜・小淵沢', '住所 北杜市小淵沢町'],
  // ── 神奈川
  'wadanagahama-kaigan': ['三浦市', '三浦', '市は「市」なし'],
  'naminokomura': ['小田原市・根府川', '小田原・根府川', '小田原・久野 に合わせる'],
  // ── 静岡
  'omuroyama-camp': ['伊東市', '伊東', '市は「市」なし'],
  'usami-shiroyama': ['伊豆（北伊豆）', '伊東・宇佐美', '住所 伊東市宇佐美'],
  'hakamadaki-autocamp': ['沼津市', '沼津', '市は「市」なし'],
  'numazu-shimin-no-mori': ['沼津市', '沼津', '同上'],
  'ose-tent-mura': ['沼津市', '沼津・西浦', '住所 沼津市西浦大瀬崎'],
  'lscamp-nakaizu': ['伊豆市・地蔵堂', '伊豆・地蔵堂', 'エリア名は「伊豆」'],
  'kidachi-camp-kannami': ['函南町', '函南', '函南・平井 に合わせる'],
  'momozawa-tent-site': ['長泉町', '長泉・元長窪', '住所 長泉町元長窪'],
  'longbeach-omaezaki-camp': ['御前崎・御前崎', '御前崎', '同じ語のくり返し'],
  'fuji-milkland-camp': ['朝霧・富士宮', '朝霧高原・上井出', '住所 富士宮市上井出。エリア名は「朝霧高原」'],
  'ogawa-camp-field': ['浜松・天竜 小川', '浜松・天竜', '空白区切りをやめる（住所 天竜区小川）'],
  'okitsugawa-auto': ['清水・オクシズ', '静岡市清水区', '住所 静岡市清水区茂野島'],
  'umegashima-camp': ['オクシズ・梅ケ島', '静岡市葵区・梅ケ島', '住所 静岡市葵区梅ケ島'],
  'okooigawa-lake': ['川根', '川根本町・千頭', '住所 川根本町千頭（島田市川根町ではない）'],
  'sumatakyo-camp': ['川根', '川根本町・千頭', '同上'],
};

const raw = fs.readFileSync(FILE, 'utf8');
const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
const list = JSON.parse(raw);

// lib/areas.ts のエリア定義（名前と県）。area の先頭（「・」の前）が同じ施設をまとめる
const areasSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'areas.ts'), 'utf8');
const AREAS = [...areasSrc.matchAll(/\{ slug: "([^"]+)", pref: "([^"]+)", name: "([^"]+)" \}/g)].map((m) => ({ slug: m[1], pref: m[2], name: m[3] }));
if (AREAS.length < 20) throw new Error('lib/areas.ts のエリア定義が読めない');
const key = (a) => a.split('・')[0];
const countAreas = () =>
  Object.fromEntries(AREAS.map((a) => [a.slug, list.filter((c) => c.status === 'active' && c.type !== 'wild' && c.prefecture === a.pref && key(c.area) === a.name).length]));

const before = countAreas();
const kindsBefore = new Set(list.map((c) => `${c.prefecture}|${c.area}`)).size;
let n = 0;
for (const [slug, [from, to, why]] of Object.entries(FIX)) {
  const c = list.find((x) => x.slug === slug);
  if (!c) throw new Error(`見つからない: ${slug}`);
  if (c.area === to) continue; // もう直してある
  if (c.area !== from) throw new Error(`${slug}: area が表と違う（今「${c.area}」、表「${from}」）`);
  console.log(`${c.prefecture} ${slug}: ${from} → ${to}（${why}）`);
  c.area = to;
  n++;
}
const after = countAreas();
const kindsAfter = new Set(list.map((c) => `${c.prefecture}|${c.area}`)).size;
console.log('\nエリアページの件数（active のキャンプ場。変わったものだけ）');
for (const a of AREAS) {
  if (before[a.slug] !== after[a.slug]) console.log(`  /area/${a.slug}（${a.name}）: ${before[a.slug]} → ${after[a.slug]}`);
  if (before[a.slug] >= 5 && after[a.slug] < 5) throw new Error(`/area/${a.slug} が5件を割ってページが消える`);
}
console.log(`\n地域名の種類: ${kindsBefore} → ${kindsAfter}`);
if (WRITE) {
  fs.writeFileSync(FILE, JSON.stringify(list, null, 2).replace(/\n/g, EOL) + EOL, 'utf8');
  console.log(`書き込んだ: ${n} 件`);
} else console.log(`dry run（${n} 件）`);

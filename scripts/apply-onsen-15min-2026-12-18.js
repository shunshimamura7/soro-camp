/**
 * 「近くに温泉」を「温泉まで車15分以内」に絞る（2026-12-18）。
 *
 * しゅん「ここの近くに温泉情報ほんとか? もう一度チェックして」→「15分以内 タブの温泉のとこに書いといて」。
 *
 * ## 見直しの結果（features.nearbyOnsen が入っていた active 115件）
 *   - 公式サイトの本文を取り直して、温泉名・所要時間が書いてあるかを照合した
 *     （curl → JS 描画 → 同じサイト内を最大30ページ巡回 → 開けないものはしゅんの Chrome で確認）
 *   - 根拠のURLが公式トップで、実際の記載は同じサイトの別ページにあったもの → URL を直す（URL_FIX）
 *   - 根拠が公式でない（なっぷ・予約サイト）、または今の公式に記載が無い → nearbyOnsen を外す（REMOVE）
 *
 * ## 「温泉まで車15分以内」の判定（features.nearbyOnsenMinutes）
 *   公式に「車で◯分」「徒歩◯分」とあって15分以内、または「隣接」「園内」「徒歩圏内」「150m」のように
 *   すぐ近くと書いてあるものだけに分数を入れる（WITHIN）。
 *   km だけ（分に直すと推定になる）、距離の記載なし、駅からの距離、15分超、確認できなかったものは入れない。
 *   nearbyOnsen の文（詳細ページの「近くの温泉」）は、15分を超えるものもそのまま残す。
 *
 *   node scripts/apply-onsen-15min-2026-12-18.js                  # dry run
 *   node scripts/apply-onsen-15min-2026-12-18.js --write --force
 */
const fs = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '..', 'data', 'campgrounds.json');
const WRITE = process.argv.includes('--write') && process.argv.includes('--force');

/** 公式に書いてある所要時間（分）。徒歩・隣接は書いてある分数か、無ければ 1〜5 で「すぐ近く」を表す */
const WITHIN = {
  'asagiri-eichinomori': 10, 'doshi-no-mori': 15, 'shojiko-camping': 10, 'tsubakiso-auto': 5 /* 400m */,
  'ashinoko-camp-mura': 5 /* 徒歩圏内 */, 'hottarakashi-camp': 4, 'westriver-auto-camp': 5, 'pica-fujiyama-camp': 10,
  'tiny-camp-village': 3, 'nelo-gotemba': 6, 'marubi-auto': 2, 'shinozawa-ootaki-camp': 5, 'hayato-hakone': 5,
  'fujimangan-village': 11, 'nagomino-sato-tsuru': 4, 'doshi-mori-cottage': 10, 'fuji-midori-kyuka-auto': 1 /* 隣接 */,
  'ogayanagawa-keikoku': 5, 'fudonotaki-auto': 14, 'apt-ichishiro': 5, 'fukushigawa-seishonen': 1 /* 隣接 */,
  'saiko-tsuhara-camp': 5, 'sengokudai-auto': 5, 'tachibana-fureai-camp': 12, 'umegashima-camp': 10,
  'fuji-anmo-camp': 2, 'kazusa-autocamp': 8, 'ohara-sotobou': 5, 'futtsu-kanaya-hills': 5, 'kurosaka-autocamp': 10,
  'holywoods-kururi': 7, 'breeze-tateyama': 10, 'pgf-camp': 1, 'buenavista-beach-club': 5, 'kujukuri-herb-garden': 15,
  'ichibanboshi-village': 10, 'bee-camp-field': 10, 'ujack-mutsuzawa': 5 /* 徒歩圏内 */, 'saiko-kangakuen': 2,
  'koyodai-camp': 5, 'saiko-camp-village-gnome': 2 /* 150m */, 'suzuri-no-sato': 5, 'hakushu-terrace-villars': 5,
  'kiyosato-auberge-camp': 3, 'dogrun-camp-fukujuso': 3, 'dogs-garden-wildpark': 5, 'liberty-camp-fujikawa': 1 /* 隣 */,
  'superwild-rc-camp': 5, 'heidi-mura-clarakan': 3, 'manten-hoshi-camp': 5, 'adventure-family-kawazu': 13,
  'kumomi-yuhi-shiosai': 7, 'camp-koganezaki': 15 /* 5〜15分 */, 'yamaboushi-autocamp': 5, 'ogawanosato-autocamp': 15,
  'omotefuji-camping': 2, 'shinfuji-autocamp': 5, 'outdoor-hill-village': 1 /* 園内 */, 'ryuyo-marine': 1 /* 隣 */,
  'yagi-camp': 5 /* 歩いて行ける距離 */,
};

/** 根拠が公式でない、または今の公式に記載が無い */
const REMOVE = {
  'bulls-camp': '根拠が予約サイト（tabichat）のページで、施設公式ではない',
  'muraei-yamanakako': '根拠がなっぷのページで、施設公式ではない',
  'doshi-kubo-camp': '今の公式（kubo-camp.jp/facilities/）に紅椿の湯の記載が無い（場内の大浴場は営業中止）',
  'yasokyo-camp': '今の公式（yasokyo.vercel.app）に温泉の記載が無い（Chrome で描画後の本文を確認）',
};

/** 記載が同じ公式サイトの別ページにあったもの：[古いURL, 新しいURL] */
const URL_FIX = {
  norolodge: ['https://norolodge.com/', 'https://norolodge.com/%e5%91%a8%e8%be%ba%e6%96%bd%e8%a8%ad/'],
  'shojiko-camping': [null, 'https://shojiko.jp/doc/infomation.html'],
  'tsubakiso-auto': ['https://doushi-tsubakiso.com/', 'https://doushi-tsubakiso.com/camp.php'],
  'okudoshi-auto': ['https://www.okudoshi.net/index.html', 'https://www.okudoshi.net/ryo/ryoukin.html'],
  'ryokokubashi-camp': ['http://yukawaya.a.la9.jp/index.html', 'http://yukawaya.a.la9.jp/access.html'],
  'new-tashiro-auto-camp': [null, 'https://tashiro-autocamp.com/index.php/root/around-info'],
  'otaki-kenminnomori': ['https://otakikenminnomori.jp/', 'https://otakikenminnomori.jp/sightseeing'],
  'fudonotaki-auto': ['https://ffnpcs.com/', 'https://ffnpcs.com/nearby/'],
  'fujisan-genshijin': ['https://genshijin-fujinomiya.com/sightseeing.html', 'https://genshijin-fujinomiya.com/office.html'],
  'saiko-tsuhara-camp': ['https://tsuhara-camp.jp/price', 'https://tsuhara-camp.jp/faq'],
};
/** 文を公式の原文に差し替えるもの */
const TEXT = {
  'shinozawa-ootaki-camp': '「車で5分ほどで温泉もあります」（公式トップ。施設名の記載なし。場内にお風呂（営業日要確認）とシャワーもあり）（https://shinozawa-ootaki-camp.com/）',
};

const raw = fs.readFileSync(DATA, 'utf8');
const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
const list = JSON.parse(raw);
const serialize = (l) => (JSON.stringify(l, null, 2) + '\n').replace(/\n/g, EOL);
if (serialize(list) !== raw) { console.error('中止: 往復が原本と一致しない'); process.exit(1); }
const bySlug = new Map(list.map((c) => [c.slug, c]));
const need = (slug) => {
  const c = bySlug.get(slug);
  if (!c) throw new Error(`${slug} が無い`);
  if (!String(c.features.nearbyOnsen || '').trim()) throw new Error(`${slug} に nearbyOnsen が無い`);
  return c;
};

let n = { within: 0, removed: 0, url: 0, text: 0 };
for (const [slug, why] of Object.entries(REMOVE)) {
  const c = need(slug);
  delete c.features.nearbyOnsen;
  delete c.features.nearbyOnsenMinutes;
  n.removed++;
  console.log(`  外す ${slug}: ${why}`);
}
for (const [slug, [from, to]] of Object.entries(URL_FIX)) {
  const c = need(slug);
  const v = c.features.nearbyOnsen;
  if (from && v.includes(from)) c.features.nearbyOnsen = v.replace(from, to);
  else if (!v.includes(to)) c.features.nearbyOnsen = v.replace(/（https?:\/\/[^）]+）\s*$/, '') + `（${to}）`;
  n.url++;
}
for (const [slug, t] of Object.entries(TEXT)) { need(slug).features.nearbyOnsen = t; n.text++; }
for (const c of list) {
  if (c.features && 'nearbyOnsenMinutes' in c.features) delete c.features.nearbyOnsenMinutes;
}
for (const [slug, m] of Object.entries(WITHIN)) {
  const c = need(slug);
  if (!(Number.isInteger(m) && m >= 1 && m <= 15)) throw new Error(`${slug} の分数が不正`);
  c.features.nearbyOnsenMinutes = m;
  n.within++;
}
console.log(n);
if (WRITE) { fs.writeFileSync(DATA, serialize(list)); console.log('書いた'); }

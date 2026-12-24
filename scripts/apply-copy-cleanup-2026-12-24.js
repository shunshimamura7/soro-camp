/**
 * 利用者に見える文（soloComment・priceNote・cautions・telNote・suspendedNote）から、
 * 作業メモと、データの実数と合わない比較の言葉を外す（2026-12-24・再審査 2/5/8/9）。
 *
 *   node scripts/apply-copy-cleanup-2026-12-24.js           # dry run（何が変わるかを表示）
 *   node scripts/apply-copy-cleanup-2026-12-24.js --write   # 書き込む
 *   node scripts/apply-copy-cleanup-2026-12-24.js --write --force  # 照合ガードを押し切る
 *
 * ## なぜ
 *
 * 再審査で、詳細ページの料金欄・注意欄に「priceMax は」「静的HTMLから取得できず」
 * 「JS描画で未取得」「台帳（なっぷ）の値」「親が公式ページで照合できなかった」などの
 * 調査の経緯がそのまま出ていると指摘された（審査員5・9）。
 * また紹介文の「山梨でいちばん安いソロ料金」（玉川キャンプ村 ¥1,500）は、同じデータの山梨に
 * 220円・500円・1,000円があり誤り。千葉の「いちばん安い」も 1,000円・1,230円の2施設にあり、
 * 千葉には300円がある（審査員8）。順位は時点で変わるので「いちばん」系は全部外す。
 *
 * ## 方針
 *
 * - 1件ずつ「施設 slug ＋ 欄 ＋ 元の文の一部（完全一致・1回だけ出ること）」で照合してから置き換える。
 *   文が変わっていたら止まる（--force で押し切り）。
 * - **料金の数字と事実は変えない。**経緯の部分だけ削るか、同じ事実を利用者向けの言い方にする。
 *   料金未確認の施設の「調査役の読み」の金額は、確かめていない金額なので外す（台帳に残す）。
 * - 外した原文は scripts/copy-cleanup-removed-2026-12-24.json に残す（捨てない）。
 * - priceNote は料金確認済み（priceVerified === true）の施設だけ画面に出るので、それを中心に直す。
 */
const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '../data/campgrounds.json');
const LEDGER_PATH = path.join(__dirname, 'copy-cleanup-removed-2026-12-24.json');
const write = process.argv.includes('--write');
const force = process.argv.includes('--force');

/**
 * field: 'soloComment' | 'priceNote' | 'telNote' | 'suspendedNote'（文字列）か 'cautions'（配列。from を含む要素を探す）
 * from: 今の文の一部（その欄にちょうど1回だけ出ること）
 * to:   置き換える文（'' なら削る）。cautions で要素全体が from と同じで to が null なら要素ごと削除。
 *       telNote で to が null なら欄ごと削除。
 */
const EDITS = [
  // ── 料金の説明（priceNote）：priceMax / priceMin・採用などの作業語 ──
  { slug: 'okudoshi-auto', field: 'priceNote', from: '旧データの2,000円はサイト料だけで人数課金が抜けていた。', to: '', why: '旧データを直した経緯' },
  { slug: 'breeze-tateyama', field: 'priceNote', from: '下限のみ公表のため priceMax も同値。', to: '公式は下限のみの公表。', why: 'フィールド名' },
  { slug: 'pgf-camp', field: 'priceNote', from: '1名単価の明示がないため下限のみ採用', to: '1名単価の明示がない', why: '採用の経緯' },
  { slug: 'campsite-torami', field: 'priceNote', from: '公式は下限（〜）のみ提示のため priceMax も同額。', to: '公式は下限（〜）のみの提示。', why: 'フィールド名' },
  { slug: 's-eagle-camp', field: 'priceNote', from: '公式は下限（〜）のみ提示のため priceMax も同額。', to: '公式は下限（〜）のみの提示。', why: 'フィールド名' },
  { slug: 'ichihara-quad-forest', field: 'priceNote', from: '**市外居住者料金を priceMax に採用**。', to: '', why: 'フィールド名（市外料金は前の文にある）' },
  { slug: 'sunnyside-auto-camp', field: 'priceNote', from: '公式は下限のみ掲載のため priceMax も同額。', to: '公式は下限のみの掲載。', why: 'フィールド名' },
  { slug: 'shelter-base', field: 'priceNote', from: '公式が下限のみ表示のため priceMax も同額', to: '公式は下限のみの表示', why: 'フィールド名' },
  { slug: 'render-fika-sammu', field: 'priceNote', from: '公式は下限のみ掲載のため priceMax も同額。', to: '公式は下限のみの掲載。', why: 'フィールド名' },
  { slug: 'okuyoro-village', field: 'priceNote', from: '（下限のみ公開のため priceMax も同額）', to: '（下限のみの公開）', why: 'フィールド名' },
  { slug: 'ichibanboshi-village', field: 'priceNote', from: '＝4,500円で priceMax。', to: '＝4,500円。', why: 'フィールド名' },
  { slug: 'ichibanboshi-village', field: 'priceNote', from: 'priceMin の2,000円は徒歩で行った場合。', to: '徒歩なら2,000円。', why: 'フィールド名' },
  { slug: 'chiba-ushino-hiroba', field: 'priceNote', from: '4,000円として priceMax に入れた（車なしなら3,080円）', to: '4,000円になる（車なしなら3,080円）', why: 'フィールド名' },
  { slug: 'bamboo-grove-camp', field: 'priceNote', from: '下限のみの公開でシーズン変動するため priceMax も同額。', to: '下限のみの公開で、シーズンにより変わる。', why: 'フィールド名' },
  { slug: 'camp-bancho-riders-base99', field: 'priceNote', from: '料金は「〜」の下限のみ公開のため priceMax も同額。', to: '料金は「〜」の下限のみの公開。', why: 'フィールド名' },
  { slug: 'minna-no-satoyama', field: 'priceNote', from: 'なため priceMax を4,000円とした（公共交通なら3,000円）', to: 'なので、車なら4,000円（公共交通なら3,000円）', why: 'フィールド名' },
  { slug: 'ready-to-flight-narita', field: 'priceNote', from: '下限のみ公開（「から」表記）のため priceMax も同額。', to: '下限のみの公開（「から」表記）。', why: 'フィールド名' },
  { slug: 'kashiwa-shonan-yumefarm', field: 'priceNote', from: '11,000円**なので priceMax に採用。', to: '11,000円**。', why: 'フィールド名' },
  { slug: 'shibireko-suimeiso', field: 'priceNote', from: 'ので priceMax は繁忙期3,200円＋駐車1,000円。', to: 'ので、繁忙期に車で行くと3,200円＋駐車1,000円。', why: 'フィールド名' },
  {
    slug: 'osawa-auto-camp', field: 'priceNote',
    from: 'なので priceMax は4,000円。1ページのみの Wix サイトで「WEB予約」ボタンのリンク先は静的HTMLから取得できず公式予約先URLは未確認',
    to: 'なので、車で行くと4,000円。予約は公式サイトの「WEB予約」ボタンから',
    why: 'フィールド名と、予約先URLを取れなかった調査メモ',
  },
  { slug: 'motosuko-ikoinomori', field: 'priceNote', from: '可能性があり、予約システム側の金額はJS描画で未取得。', to: '可能性がある。', why: '取得できなかった調査メモ' },
  { slug: 'pica-fujiyoshida', field: 'priceNote', from: '表示だったため上限はその最高値を採用。**', to: '表示だった（上限はその最高値）。**', why: '採用の経緯' },
  { slug: 'tamagawa-camp-mura', field: 'priceNote', from: '下限表記のみでシーズン別の上限は非公開のため priceMax を同額にした。', to: '下限表記のみで、シーズン別の上限は非公開。', why: 'フィールド名' },
  { slug: 'horenbo-no-mori', field: 'priceNote', from: 'priceMax はトップシーズンの税込4,400円。', to: '上限はトップシーズンの税込4,400円。', why: 'フィールド名' },
  {
    slug: 'okuaki-camp', field: 'priceNote',
    from: 'priceMin＝通常平日1,650＋バイク440＝2,090円（公共交通なら1,650円）、priceMax＝ハイシーズン1,980＋車770＝2,750円。',
    to: '通常平日にバイクで行くと1,650＋440＝2,090円（公共交通なら1,650円）、ハイシーズンに車で行くと1,980＋770＝2,750円。',
    why: 'フィールド名',
  },
  { slug: 'suzuri-no-sato', field: 'priceNote', from: 'これを priceMax に採った。', to: '', why: 'フィールド名' },
  {
    slug: 'mitsutoge-green-center', field: 'priceNote',
    from: '公式指定の予約エンジン側のデータでも「テントスペース 1泊キャンプ」最小宿泊人数1名・最低料金4,000円で一致。',
    to: '公式が指定する予約ページでも、1名から・最低料金4,000円。',
    why: '照合の記録',
  },
  {
    slug: 'toshokan-autocamp-yamanakako', field: 'priceNote',
    from: '読み取れないため、含めた場合の4,300円を priceMax にした**',
    to: '読み取れない。含めると4,300円**',
    why: 'フィールド名',
  },
  {
    slug: 'andgreen-fuji', field: 'priceNote',
    from: '季節・曜日別のカレンダー価格はJS描画のため上限を確認できていない。**確認できた下限だけを入れてある',
    to: '季節・曜日で変わる上限は確認できていない。**',
    why: '取得できなかった調査メモ',
  },
  { slug: 'lowkeys-farm', field: 'priceNote', from: 'と見られるが本文は未取得。**', to: 'と見られる。**', why: '取得できなかった調査メモ' },
  {
    slug: 'oregonomi-camper', field: 'priceNote',
    from: '、料金ページの額を採った。番地は公式に無く台帳（なっぷ）の値',
    to: '、ここでは料金ページの額を載せている。番地は公式に無く、なっぷの記載による',
    why: '台帳という作業語',
  },
  { slug: 'camp-koganezaki', field: 'priceNote', from: 'でより高額だが、標準サイトの最安を代表値にした', to: 'でより高額。ここでは標準サイトの最安を載せている', why: '代表値という作業語' },
  { slug: 'liberty-camp-fujikawa', field: 'priceNote', from: '消費税10%を足した額を入れた。', to: '消費税10%を足した額を載せている。', why: '入力の経緯の言い方' },
  { slug: 'natural-cafe-camp', field: 'priceNote', from: '8,800円を入れてある。', to: '8,800円を載せている。', why: '入力の経緯の言い方' },
  { slug: 'camp-and-cabins-yamanakako', field: 'priceNote', from: 'ここは最安区分だけを採った', to: 'ここでは最安区分だけを載せている', why: '採用の経緯の言い方' },
  {
    slug: 'shizenjin-mura', field: 'priceNote',
    from: '料金は公式の予約フォームの中にしか無く、親が公式ページで照合できなかった（調査役の読み：大人2,000円＋普通車1,200円、12〜3月分）。料金は未確認として載せる',
    to: '料金は公式の予約フォームの中にしか無く、このサイトでは確かめられていない。料金は未確認',
    why: '作業分担の記録と、確かめていない金額',
  },

  // ── 紹介文（soloComment）：データと合わない「いちばん」・順位 ──
  { slug: 'oto-camp-hiroba', field: 'soloComment', from: 'とソロを名指しで載せていて、南房総でいちばん分かりやすい。', to: 'とソロを名指しで載せている。', why: '順位の言葉（時点で変わる）' },
  { slug: 'ichihara-quad-forest', field: 'soloComment', from: '入園料も駐車場も無料で、今回調べた千葉のなかでいちばん安い。', to: '入園料も駐車場も無料。', why: '誤り：千葉には300円・330円・600円がある' },
  { slug: 'ujack-mutsuzawa', field: 'soloComment', from: '千葉でいちばん安いソロ専用サイト。', to: '', why: '順位の言葉（時点で変わる）' },
  { slug: 'fuji-saiko-hamanoya', field: 'soloComment', from: '**という今回いちばん安い水準で、', to: '**で、', why: '誤り：山梨には220円・500円がある' },
  { slug: 'tamagawa-camp-mura', field: 'soloComment', from: 'とあり、山梨でいちばん安いソロ料金**', to: 'とある**', why: '誤り：山梨には220円・500円・1,000円がある' },
  { slug: 'shojiko-camping', field: 'soloComment', from: '5つの富士五湖で最も静かな精進湖畔の', to: '富士五湖のひとつ、精進湖畔の', why: '比べようのない最上級' },
  { slug: 'shojiko-camping', field: 'soloComment', from: '静けさと価格で他を圧倒する。', to: '静けさと価格が魅力。', why: 'ほかの施設との比較' },
  { slug: 'camp-sauna-3set', field: 'soloComment', from: 'ソロで区画1つ分を負担させられない数少ない型。', to: 'ソロでも区画1つ分を負担しなくていい。', why: 'ほかの施設との比較（時点で変わる）' },

  // ── 行く前に知っておくこと（cautions） ──
  { slug: 'kazusa-autocamp', field: 'cautions', from: '**ソロ割引（1,000円引き）は公式の料金表に明記されている**数少ない施設', to: '**ソロ割引（1,000円引き）が公式の料金表に明記されている**', why: 'ほかの施設との比較' },
  { slug: 'kazusa-autocamp', field: 'cautions', from: '公式サイトはフレーム構成で、料金は k-ryoukinn2020.htm に分かれている', to: null, why: '調査メモ（ファイル名）' },
  { slug: 'natural-cafe-camp', field: 'cautions', from: '**当サイトの中では高めの価格帯', to: '**', why: 'ほかの施設との比較' },
  { slug: 'manten-hoshi-camp', field: 'cautions', from: '**当サイトの中では高い', to: '**', why: 'ほかの施設との比較' },
  { slug: 'bamboo-grove-camp', field: 'cautions', from: 'で、今回調べた千葉のなかでは高いほう', to: '', why: '「今回調べた」の比較' },
  { slug: 'otaki-wanpaku-camp', field: 'cautions', from: 'で、今回の千葉のなかでは高いほう', to: '', why: '「今回」の比較' },
  { slug: 'nagisaen-hamamatsu', field: 'cautions', from: '今回の料金はフリーキャンプのもの', to: '掲載の料金はフリーキャンプのもの', why: '「今回」' },
  {
    slug: 'osawa-auto-camp', field: 'cautions',
    from: '公式は1ページだけのサイトで、**「WEB予約」ボタンのリンク先が静的HTMLから取れず予約先URLが未確認**',
    to: '予約は公式サイト（1ページだけのサイト）の**「WEB予約」ボタンから**',
    why: '予約先URLを取れなかった調査メモ',
  },
  {
    slug: 'kisarazu-camp-organic', field: 'cautions',
    from: '**名称が割れている。**千葉県公式（ちば観光ナビ）と運営者のきさらづDMO は「きさらづCAMP ORGANIC FIELD in みたて」。**木更津市公式だけ旧称「きさらづCAMP in MITATE」**（更新日 2024-02-29）。2023-04-15 の DMO の告知でリニューアル改称しているので、市公式が追いついていない',
    to: '**木更津市公式だけ旧称「きさらづCAMP in MITATE」で載っている。**今の名前は「きさらづCAMP ORGANIC FIELD in みたて」（2023年4月にリニューアル改称）',
    why: '照合の記録の言い方',
  },
  {
    slug: 'kisarazu-camp-organic', field: 'cautions',
    from: '**借用ではなく、ちば観光ナビのキャンプ場自身のページに「住所」ラベルで独立して書かれている値**',
    to: '', why: '照合の記録',
  },
  { slug: 'jikkoku-auto-camp', field: 'cautions', from: '公式表記を採用した（施設名一致・同じ大字・公式地図のピンが約130m）', to: 'ここでは公式の住所を載せている', why: '照合の記録' },
  { slug: 'akiha-autocamp', field: 'cautions', from: '（料金・設備は公式サイト本文から採った）', to: '', why: '採用の経緯' },
  {
    slug: 'andgreen-fuji', field: 'cautions',
    from: 'までで、位置は公式のマップリンクを国土地理院で逆引きして確認した。',
    to: 'まで。', why: '位置を確かめた作業の記録',
  },
  {
    slug: 'eleven-autocamp', field: 'cautions',
    from: '**料金ページを特定できなかった。**公式トップに料金表が無く、/price /ryokin /guide /charge /info はいずれも404',
    to: '**公式サイトに料金表が見当たらない。**料金は予約時に確認すること',
    why: '調べたURLの記録',
  },
  {
    slug: 'kofu-shinrinyoku-hiroba', field: 'cautions',
    from: '（条例・要綱が特定できていないという意味で、市有・直営であること自体は台帳で確認できる）',
    to: '', why: '調べた経緯の補足',
  },
  { slug: 'eureka-camp-village', field: 'cautions', from: '（施設公式サイトは未取得）', to: '（施設公式サイトでは確認できていない）', why: '作業語' },

  // ── 電話の補足（telNote）・休業の説明 ──
  {
    slug: 'kisarazu-camp-organic', field: 'telNote',
    from: '千葉県公式（ちば観光ナビ）は施設名義で、DMO のページは観光協会名義で、同じ番号を出している。',
    to: '', why: '照合の記録',
  },
  { slug: 'chojayashiki-camp', field: 'telNote', from: '。旧データの 046-288-1743 は一次情報に出てこない', to: '', why: '旧データを直した経緯' },
  {
    slug: 'doshi-no-mori', field: 'telNote',
    from: '**要確認**: 道志村役場 観光情報サイト（自治体公式）は 0554-52-2440 と掲載（2026-08-16 実測）。施設公式 doshinomori.jp が403で三点目を取れていない。電話は「施設公式 > 自治体公式」の順で見るため、村公式1本では書き換えない',
    to: '道志村の観光情報サイト（自治体公式）は 0554-52-2440 と載せている',
    why: '照合の記録と作業方針',
  },
  {
    slug: 'otaki-kenminnomori', field: 'telNote',
    from: '**precheck が電話番号を控えていない。**第2弾 precheck の表の「電話 ✔」は番号が一致したという意味で、番号そのものが残っていない。**書くと捏造になるので null にしてある。**施設公式か森林課ページから取ること',
    to: null, why: '作業メモ（今は tel が入っていて内容とも食い違う）',
  },
  {
    slug: 'chojayashiki-camp', field: 'suspendedNote',
    from: '村公式が一覧から削除するか「廃止」と書いた場合は closed / abolished に移すこと',
    to: '', why: '作業の指示',
  },
];

function countOf(hay, needle) {
  let n = 0;
  let i = hay.indexOf(needle);
  while (i >= 0) { n++; i = hay.indexOf(needle, i + needle.length); }
  return n;
}

/** 置き換えたあとの空白・句読点の重なりを整える（文の意味は変えない） */
function tidy(s) {
  return s.replace(/。{2,}/g, '。').replace(/、。/g, '。').replace(/\s{2,}/g, ' ').replace(/^\s+|\s+$/g, '').replace(/\*\*\*\*/g, '');
}

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf-8'));
const bySlug = new Map(data.map((c) => [c.slug, c]));
const problems = [];
const ledger = [];

for (const e of EDITS) {
  const c = bySlug.get(e.slug);
  if (!c) { problems.push(`${e.slug}: 施設が見つからない`); continue; }
  if (e.field === 'cautions') {
    const list = c.cautions ?? [];
    const hits = list.map((s, i) => [s, i]).filter(([s]) => s.includes(e.from));
    if (hits.length !== 1 || countOf(hits[0][0], e.from) !== 1) { problems.push(`${e.slug}: cautions に元の文がちょうど1回ない（${hits.length}件）`); continue; }
    const [before, i] = hits[0];
    if (e.to === null) {
      if (before !== e.from) { problems.push(`${e.slug}: 要素ごと消すには文全体が一致する必要がある`); continue; }
      list.splice(i, 1);
      ledger.push({ slug: e.slug, field: `cautions[${i}]`, removed: before, now: null, why: e.why });
    } else {
      const after = tidy(before.replace(e.from, e.to));
      list[i] = after;
      ledger.push({ slug: e.slug, field: `cautions[${i}]`, removed: before, now: after, why: e.why });
    }
    c.cautions = list;
  } else {
    const before = c[e.field];
    if (typeof before !== 'string' || countOf(before, e.from) !== 1) { problems.push(`${e.slug}: ${e.field} に元の文がちょうど1回ない`); continue; }
    if (e.to === null) {
      if (before !== e.from) { problems.push(`${e.slug}: ${e.field} を消すには文全体が一致する必要がある`); continue; }
      delete c[e.field];
      ledger.push({ slug: e.slug, field: e.field, removed: before, now: null, why: e.why });
    } else {
      const after = tidy(before.replace(e.from, e.to));
      c[e.field] = after;
      ledger.push({ slug: e.slug, field: e.field, removed: before, now: after, why: e.why });
    }
  }
}

for (const l of ledger) {
  console.log(`- ${l.slug} ${l.field}（${l.why}）`);
  console.log(`    前: ${l.removed}`);
  console.log(`    後: ${l.now === null ? '（削除）' : l.now}`);
}
console.log(`\n変更 ${ledger.length} 件 / 照合できず ${problems.length} 件`);
for (const p of problems) console.log(`  ! ${p}`);

if (problems.length && !force) {
  console.log('\n照合できないものがあるので書き込まない（--force で押し切る）');
  process.exit(write ? 1 : 0);
}
if (!write) { console.log('\n（dry run。--write で書き込む）'); process.exit(0); }

fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2) + '\n');
const prev = fs.existsSync(LEDGER_PATH) ? JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf-8')).items : [];
fs.writeFileSync(
  LEDGER_PATH,
  JSON.stringify({ date: '2026-12-24', note: '利用者向けの欄から外した作業メモ・誤った比較の原文（捨てずに残す）', items: [...prev, ...ledger] }, null, 2) + '\n'
);
console.log(`\n書き込んだ: ${path.relative(process.cwd(), DATA_PATH)} / ${path.relative(process.cwd(), LEDGER_PATH)}`);

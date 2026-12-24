/**
 * 利用者向けの注意書き（cautions）と閉業の説明（closedNote）から、作業メモを外す（2026-12-24）。
 *
 *   node scripts/apply-cautions-cleanup-2026-12-24.js           # dry run（何が変わるかを表示）
 *   node scripts/apply-cautions-cleanup-2026-12-24.js --write   # 書き込む
 *   node scripts/apply-cautions-cleanup-2026-12-24.js --write --force  # 照合ガードを押し切る
 *
 * ## なぜ
 *
 * 審査（2026-12-24・審査員5／9）で「行く前に知っておくこと」の枠に
 * 「ORPHAN は不在の証明ではない」「chiba-sources.js に登録すれば IN_DATA に変わる」「.md」
 * などの調査メモが出ていると指摘された。旧データの誤りを直した経緯
 * （「旧データの『ソロサイト3,500円〜』は…」）も利用者には意味がない。
 *
 * ## 方針
 *
 * - 1件ずつ「施設 slug ＋ 元の文の完全一致」で照合してから変える（文が変わっていたら止まる）。
 * - **利用者に意味のある注意は残す。**経緯の部分だけ削り、事実（料金の出る場所・営業期間が
 *   確定していないこと）は短い文にして残す。金額は新しく作らない。
 * - 取り除いた文は捨てずに scripts/cautions-cleanup-removed-2026-12-24.json に残す（台帳）。
 * - 文中の URL はそのまま残す。画面側で「公式ページ↗」のリンクに置き換えて出す。
 */
const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '../data/campgrounds.json');
const LEDGER_PATH = path.join(__dirname, 'cautions-cleanup-removed-2026-12-24.json');
const write = process.argv.includes('--write');
const force = process.argv.includes('--force');

/**
 * field: 'cautions'（配列の1要素）か 'closedNote'（文字列）
 * from: 今の文（完全一致で照合）
 * to:   null なら削除、文字列なら置き換え
 */
const EDITS = [
  {
    slug: 'woodsman-camp', field: 'cautions',
    from: '料金は施設公式の料金表で確認（2026-08-12） https://woodsman.jp/menu 。旧データの「ソロサイト3,500円〜」は週末料金のみを指しており、平日の2,500円が反映されていなかった',
    to: null, why: '旧データを直した経緯。料金は priceNote に出ている',
  },
  {
    slug: 'woodsman-camp', field: 'cautions',
    from: '2026-08-12: 正式名称を施設公式に合わせて「WOODSMAN CAMP」→「WOODSMAN CAMPGROUND」に、住所を「道志村2438」→「道志村馬場5876」に修正 https://woodsman.jp/ 。旧住所の出所は不明',
    to: null, why: '名称・住所を直した作業記録',
  },
  {
    slug: 'minamiizu-camping-terrace', field: 'cautions',
    from: '料金は施設公式の料金ページで確認（2026-08-12） https://camp.imagining.jp/price2/ 。旧データの「ソロサイト5,000円〜」は施設使用料が抜けており、実際のソロ最安は7,700円で2,700円低く出ていた',
    to: null, why: '旧データを直した経緯。料金は priceNote に出ている',
  },
  {
    slug: 'hamaoka-sakyuu-camp', field: 'cautions',
    from: '住所は御前崎市池新田9122-1。旧データの「白羽3870-1」は誤り https://www.omaezaki.gr.jp/contents/detail.html?s=1090',
    to: null, why: '住所を直した作業記録。住所は場所欄に出ている',
  },
  {
    slug: 'fujikawa-camp', field: 'cautions',
    from: '料金は施設公式の料金ページで確認（2026-08-12） https://fujikawa-camp.jp/price/ 。サイト利用料と駐車場使用料が別建てで、旧データの「大人1,000円+サイト1,000円〜」（priceMin 2,000／priceMax 4,000）は1人あたり課金の形になっており、実際の課金体系とも金額とも違っていた',
    to: null, why: '旧データを直した経緯。別建ての料金は priceNote に出ている',
  },
  {
    slug: 'fuji-midori-kyuka-auto', field: 'cautions',
    from: '料金・営業期間は運営の富士観光開発の公式リリースで確認（2026-08-12） https://www.fujikanko.co.jp/newsrelease/2569 ／ 施設情報 https://www.fujikanko.co.jp/business/60 。旧データの休前日5,500円は開業時（2022年）の額で、現在は6,600円',
    to: null, why: '旧データを直した経緯。料金は priceNote に出ている',
  },
  {
    slug: 'akeno-fureai-camp', field: 'cautions',
    from: '料金は2026-08-12 時点で一次情報から確定できなかった。PICA は区画単位・日付変動制で、公式の料金はオンライン予約カレンダー https://booking.pica-resort.jp/v3/calendar/stay/5 でしか出ない。旧データの「大人500円+サイト1,000円〜」は1人あたり課金の形で、PICA の課金体系と合わない',
    to: '料金は区画単位で、日付によって変わる。公式の料金はオンライン予約カレンダー https://booking.pica-resort.jp/v3/calendar/stay/5 でしか出ない',
    why: '旧データの経緯を削り、料金の出る場所だけ残す',
  },
  {
    slug: 'akeno-fureai-camp', field: 'cautions',
    from: 'season「5月〜10月」も要再確認。なっぷは通年営業、PICA公式の営業時間表は火・水定休の通年運用に見える https://www.nap-camp.com/yamanashi/11354',
    to: '営業期間は公式で確定できていない（PICA公式の営業時間表は、火・水が定休の通年営業に見える）。行く前に公式で確かめること',
    why: 'フィールド名（season）と予約サイトの話を削り、営業期間が未確定という注意だけ残す',
  },
  {
    slug: 'kisarazu-camp-organic', field: 'cautions',
    from: '**施設独立の公式サイトが無い。**運営者であるきさらづDMO のサイト内ページが実質の公式で、ちば観光ナビの外部リンクも `kisarazu-dmo.jp` を指している',
    to: '**施設独立の公式サイトが無い。**運営者であるきさらづDMO のサイト内ページが実質の公式',
    why: 'バッククォートつきのドメイン（調査メモ）を削る',
  },
  {
    slug: 'kisarazu-camp-organic', field: 'cautions',
    from: '登録済みソース（千葉県台帳・なっぷ・じゃらん）のどれにも載っていないため、地区スイープでは ORPHAN になる。**ORPHAN は不在の証明ではない**（§6-7）。なお**ちば観光ナビには載っている**ので、これを chiba-sources.js に登録すれば IN_DATA に変わる（層が未決・`chiba-kanko-navi-layer-2026-08-17.md`）',
    to: null, why: '掲載漏れ検査の内部メモ（ORPHAN・chiba-sources.js・.md）',
  },
  {
    slug: 'fujigane-kogen', field: 'closedNote',
    from: '2020年6月開業、現在は閉業。所在地は静岡県富士宮市ではなく山梨県富士河口湖町富士ヶ嶺 https://camp-quests.com/39367/ 2026-08-12: 営業当時の料金 `priceMin: 2200` / `priceMax: 5000` / `priceNote: "大人1,100円+テント1,100円〜"` を削除した。捏造値ではなく実際の料金だが、閉業済みの施設に現役価格として表示されていたため。',
    to: '2020年6月開業、現在は閉業。所在地は静岡県富士宮市ではなく山梨県富士河口湖町富士ヶ嶺 https://camp-quests.com/39367/',
    why: '料金フィールドを消した作業記録を削る',
  },
  {
    slug: 'yadoriki-camp', field: 'closedNote',
    from: 'キャンプ場として運営された記録が確認できないレコード。閉業ではなく誤登録。神奈川県公式（環境農政局水源環境保全課／かながわトラストみどり財団）がやどりき水源林の利用上の注意に「たき火禁止」「キャンプ等禁止」「禁煙」と明記 https://www.pref.kanagawa.jp/docs/pb5/j/suigen-shinrin/2/yadorikisuigenrin.html 松田町のキャンプ場一覧にも掲載なし https://town.matsuda.kanagawa.jp/site/kankou-sub/camp.html 。2026-05-27 fb9bddc で投入。調査の全文は scripts/yadoriki-check.md',
    to: 'キャンプ場として運営された記録が確認できない場所。閉業ではなく誤登録。神奈川県公式（環境農政局水源環境保全課／かながわトラストみどり財団）がやどりき水源林の利用上の注意に「たき火禁止」「キャンプ等禁止」「禁煙」と明記 https://www.pref.kanagawa.jp/docs/pb5/j/suigen-shinrin/2/yadorikisuigenrin.html 松田町のキャンプ場一覧にも掲載なし https://town.matsuda.kanagawa.jp/site/kankou-sub/camp.html',
    why: 'コミット番号と .md への参照（作業メモ）を削る。「レコード」も利用者向けの言葉に',
  },
];

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf-8'));
const bySlug = new Map(data.map((c) => [c.slug, c]));
const problems = [];
const ledger = [];

for (const e of EDITS) {
  const c = bySlug.get(e.slug);
  if (!c) { problems.push(`${e.slug}: 施設が見つからない`); continue; }
  if (e.field === 'cautions') {
    const list = c.cautions ?? [];
    const i = list.indexOf(e.from);
    if (i < 0) { problems.push(`${e.slug}: cautions に元の文が無い（もう直っているか、文が変わった）`); continue; }
    if (e.to === null) list.splice(i, 1); else list[i] = e.to;
    c.cautions = list;
  } else {
    if (c[e.field] !== e.from) { problems.push(`${e.slug}: ${e.field} が元の文と一致しない`); continue; }
    c[e.field] = e.to;
  }
  ledger.push({ slug: e.slug, field: e.field, removed: e.from, now: e.to, why: e.why });
  console.log(`${e.to === null ? '削除' : '置換'}  ${e.slug}.${e.field}  — ${e.why}`);
}

// 残っていないかの確認（利用者に見える欄だけ）
const MEMO = /ORPHAN|IN_DATA|\.js\b|\.md\b|`/;
for (const c of data) {
  for (const t of [...(c.cautions ?? []), c.closedNote, c.suspendedNote].filter(Boolean)) {
    if (MEMO.test(t)) problems.push(`${c.slug}: 作業メモが残っている: ${t.slice(0, 60)}…`);
  }
}

console.log(`\n${ledger.length}/${EDITS.length} 件を変更対象にした`);
if (problems.length) {
  console.log('\n照合で止まったもの:');
  problems.forEach((p) => console.log('  - ' + p));
  if (!force) { console.log('\n書き込みを中止（--force で押し切れるが、先に原因を見ること）'); process.exit(1); }
}

if (!write) { console.log('\ndry run（--write で書き込む）'); process.exit(0); }
fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2) + '\n', 'utf-8');
fs.writeFileSync(LEDGER_PATH, JSON.stringify({ date: '2026-12-24', note: '利用者向けの欄から外した作業メモの原文（捨てずに残す）', items: ledger }, null, 2) + '\n', 'utf-8');
console.log(`\n書き込んだ: ${path.relative(process.cwd(), DATA_PATH)} と ${path.relative(process.cwd(), LEDGER_PATH)}`);

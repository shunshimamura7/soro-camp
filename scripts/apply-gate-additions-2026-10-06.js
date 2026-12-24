/**
 * 門を通った千葉の候補を掲載する（2026-10-06・並列調査の第1弾）。
 *
 *   node scripts/apply-gate-additions-2026-10-06.js                  # dry run
 *   node scripts/apply-gate-additions-2026-10-06.js --write --force  # 実際に書く
 *
 * ## 機械が持ってきた分と人が書く分を分ける
 *
 * 施設名・住所・料金・設備・URL・座標は `scripts/gate-additions-2026-10-06.json`（台帳）から取る。
 * **台帳の値は公式の引用と根拠URLが付いたものだけ**で、merge-gate が照合して残したもの。
 *
 * ここで人が書くのは `EDIT` の 4 つだけ。
 *
 *   slug  … URL になる識別子
 *   area  … 一覧の地域ラベル（既存の千葉の area 表記に合わせる）
 *   soloComment … ソロ目線の紹介文。**台帳の根拠から逸脱しないこと**
 *   cautions … 予約前に知っておくべき落とし穴。料金の内訳・別途費用・座標未取得などを書く
 *
 * ## ガード（1つでも引っかかったら書かずに止まる）
 *
 *   1. `--write` と `--force` の両方が必要
 *   2. EDIT の napId が台帳に無い／台帳に EDIT の無い napId がある
 *   3. slug が既存レコードと衝突する
 *   4. `priceMin` / `priceMax` が整数でない
 *      … `priceMax` は非必須フィールドではないので、欠けると詳細ページのビルドが落ちる（実際に落ちた）
 *   5. 公式の住所に台帳の市町村名が入っていない
 *      … 他県の同名施設を拾う事故が実際に起きている
 *   6. 無変更の往復が原本と一致しない（改行コードを含む整形のずれ）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data', 'campgrounds.json');
const LEDGER = path.join(__dirname, 'gate-additions-2026-10-06.json');
const WRITE = process.argv.includes('--write') && process.argv.includes('--force');
const ASKED_WRITE = process.argv.includes('--write');
// 実行日（JST）。2026-11-05 まで '2026-10-06' 固定で、10-30・11-05 の追加分の lastVerified が誤っていた（訂正済み）
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
const NEUTRAL = { quietness: 3, scenery: 3, value: 3, access: 3, facility: 3 };

/** 人が書く分。キーは napId */
/** 人が書く分（slug / area / soloComment / cautions）。キーは napId。**JSON に分離してある** */
const EDIT = JSON.parse(fs.readFileSync(path.join(__dirname, 'gate-edit-2026-10-06.json'), 'utf8'));;

// ── ここから下は機械処理 ────────────────────────────────────────────────────
const ledger = JSON.parse(fs.readFileSync(LEDGER, 'utf8'));
const byId = new Map(ledger.map((r) => [String(r.napId), r]));

const raw = fs.readFileSync(DATA, 'utf8');
const list = JSON.parse(raw);
const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
const serialize = (l) => (JSON.stringify(l, null, 2) + '\n').replace(/\n/g, EOL);
if (serialize(list) !== raw) {
  console.error('中止: 無変更の往復が原本と一致しない（整形が想定と違う）');
  process.exit(1);
}
const existingSlugs = new Set(list.map((c) => c.slug));

const norm = (s) => String(s || '').normalize('NFKC').replace(/ヶ/g, 'ケ').replace(/\s+/g, '');
const stop = (msg) => { console.error('中止: ' + msg); process.exit(1); };

// 台帳は束が返るたびに増えるので、**まだ掲載していない分だけ** EDIT を求める。
// 既に掲載済みかどうかは施設名で見る（slug は EDIT 側にしか無いため）。
// ## 二重掲載の判定は3つの鍵で見る
//
// 施設名だけでは足りなかった。実際に擦り抜けた例：
//
//   「西湖 津原キャンプ場」 vs 既存「西湖津原キャンプ場」  … 空白違い → 正規化で解決
//   「RetreatCamp まほろば」 vs 既存「リトリートキャンプまほろば」 … 表記がカタカナ／英字で別物
//
// 後者は名前をどう正規化しても一致しない。**住所と公式URLでも照合する。**
const nameKey = (s) => String(s || '').normalize('NFKC').replace(/ヶ/g, 'ケ').replace(/[\s　]/g, '');
const urlKey = (u) => String(u || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '').toLowerCase();

const existingNames = new Set(list.map((c) => nameKey(c.name)).filter(Boolean));
const existingAddrs = new Set(list.map((c) => nameKey(c.address)).filter(Boolean));
const existingUrls = new Set(list.map((c) => urlKey(c.officialUrl)).filter(Boolean));

/** `--allow-dup napId[,napId]` で名指しされた「公式URLだけ衝突しているが別施設」 */
const ALLOW_DUP = new Set(
  (process.argv.includes('--allow-dup') ? process.argv[process.argv.indexOf('--allow-dup') + 1] || '' : '')
    .split(',').map((x) => x.trim()).filter(Boolean)
);

const hitName = (r) => existingNames.has(nameKey(r.name));
const hitAddr = (r) => !!r.address && existingAddrs.has(nameKey(r.address));
const hitUrl = (r) => !!r.officialUrl && existingUrls.has(urlKey(r.officialUrl));

/** 既に載っている施設か（名前・住所・公式URL のどれかが一致したら同じ施設と見る）
 *
 * **URLだけの一致は誤検知する。**1つの公式サイトが複数のキャンプ場を載せている例がある
 * （御殿場市営の gotemba-otome.jp が第1／第2キャンプ場の両方を扱っていた）。
 * そういう行は `--allow-dup <napId>` で名指しして通す。**名前か住所が一致している行は
 * 名指しでも通さない**（同じ施設を二重登録する事故を防ぐ）。 */
const alreadyListed = (r) => {
  if (hitName(r) || hitAddr(r)) return true;
  if (hitUrl(r)) return !ALLOW_DUP.has(String(r.napId));
  return false;
};

const pending = [...byId.keys()].filter((id) => !alreadyListed(byId.get(id)));
for (const id of pending) if (!EDIT[id]) stop(`台帳の napId ${id}（${byId.get(id).name}）に EDIT が無い`);
for (const id of Object.keys(EDIT)) if (!byId.has(id)) stop(`EDIT の napId ${id} が台帳に無い`);
const skipped = [...byId.keys()].filter((id) => alreadyListed(byId.get(id)));
if (skipped.length) {
  console.log(`既に掲載済みとして飛ばす: ${skipped.length} 件`);
  for (const id of skipped) {
    const r = byId.get(id);
    const why = existingNames.has(nameKey(r.name)) ? '施設名'
      : (r.address && existingAddrs.has(nameKey(r.address))) ? '住所'
      : '公式URL';
    console.log(`  = ${r.name}（${why}が既存と一致）`);
  }
  console.log('');
}

const FEATURE_NOTE = {
  bath: 'bathNote', shower: 'showerNote', firewood: 'firewoodNote',
  shop: 'shopNote', pet: 'petNote',
};

const added = [];
for (const [id, edit] of Object.entries(EDIT)) {
  const r = byId.get(id);
  if (alreadyListed(r)) continue;   // もう掲載してある

  if (existingSlugs.has(edit.slug)) stop(`slug が既存と衝突: ${edit.slug}`);
  if (!Number.isInteger(r.priceMin) || !Number.isInteger(r.priceMax)) {
    stop(`料金が整数でない: ${r.name}（min=${r.priceMin} max=${r.priceMax}）`);
  }
  if (r.priceMax < r.priceMin) stop(`priceMax < priceMin: ${r.name}`);
  /* needsPrice（2026-11-05）：公式が予約先をなっぷと案内しているが、料金は公式に無い施設。
   * なっぷの金額は使わない。料金0・priceVerified:false・needsPrice:true で載せる */
  if (r.needsPrice === true && (r.priceMin !== 0 || r.priceMax !== 0)) stop(`needsPrice なのに料金が0でない: ${r.name}`);
  if (!['千葉', '山梨', '静岡', '神奈川', '東京'].includes(r.pref)) stop(`県が想定外: ${r.name} / ${r.pref}`);
  if (r.muni && !norm(r.address).includes(norm(r.muni))) {
    stop(`公式住所に市町村名「${r.muni}」が無い: ${r.name} / ${r.address}`);
  }

  // 設備。台帳にある（＝引用と根拠URLが付いた）ものだけを入れる
  /* 予約の要否は既定で「要」。公式が「予約受付なし」と書いている施設があるので
   * EDIT 側で上書きできるようにする（値は data の実績に合わせて 要／不要／ハイシーズンのみ） */
  const RESV = ['要', '不要', 'ハイシーズンのみ'];
  if (edit.reservation !== undefined && !RESV.includes(edit.reservation)) {
    stop(`EDIT の reservation が想定外: ${edit.slug} / ${edit.reservation}`);
  }
  const features = { reservation: edit.reservation || '要' };
  for (const [k, noteKey] of Object.entries(FEATURE_NOTE)) {
    const v = (r.features || {})[k];
    if (!v || (v.value !== true && v.value !== false)) continue;
    features[k] = v.value;
    features[noteKey] = `${v.quote}（${v.evidenceUrl}）`;
  }
  const on = (r.features || {}).nearbyOnsen;
  if (on && typeof on.value === 'string' && on.value.trim()) {
    features.nearbyOnsen = `${on.value.trim()}（${on.evidenceUrl}）`;
  }
  if (edit.reservationNote) features.reservationNote = edit.reservationNote;
  else if (r.reservationUrl) features.reservationNote = `公式が案内する予約先: ${r.reservationUrl}`;

  const coord = r.coordsFromOfficialMap;
  const rec = {
    id: edit.slug,
    slug: edit.slug,
    name: r.name,
    prefecture: r.pref,          // 台帳の県。**固定値にすると山梨が千葉として入る（実際にやりかけた）**
    area: edit.area,
    status: 'active',
    address: r.address,
    type: 'campground',
    lat: coord ? Number(coord.lat) : 0,
    lng: coord ? Number(coord.lng) : 0,
    ...(coord ? {} : { needsCoord: true }),
    priceMin: r.priceMin,
    priceMax: r.priceMax,
    priceNote: r.priceNote,
    features,
    scores: { ...NEUTRAL },
    scoresVerified: false,
    season: '要確認（公式に営業期間の記載を確認できていない）',
    soloComment: edit.soloComment,
    tel: null,
    telNote: null,
    lastVerified: TODAY,
    priceVerified: r.needsPrice !== true,
    ...(r.needsPrice === true ? { needsPrice: true } : {}),
    officialUrl: r.officialUrl || null,
    reservationUrl: r.reservationUrl || null,
    cautions: [
      ...edit.cautions,
      ...(coord ? [] : []),
    ],
    source: [r.officialUrl, r.reservationUrl].filter(Boolean),
  };
  // 座標が公式地図から取れたものは coordsVerified を立てない（機械検証は別途）
  if (coord) rec.coordsVerified = false;

  added.push(rec);
}

console.log(`${WRITE ? '書込' : 'dry '} 門を通った千葉の候補を掲載\n`);
for (const r of added) {
  console.log(`  + ${r.slug.padEnd(26)} ${r.name}`);
  console.log(`      ${r.area} / ${r.priceMin}〜${r.priceMax}円 / 座標${r.needsCoord ? '未取得' : `${r.lat.toFixed(5)},${r.lng.toFixed(5)}`} / 注意${r.cautions.length}件`);
}
const withCoord = added.filter((r) => !r.needsCoord).length;
console.log(`\n  ${added.length} 件（座標あり ${withCoord} / 未取得 ${added.length - withCoord}）`);
for (const pref of [...new Set(added.map((r) => r.prefecture))]) {
  const before = list.filter((c) => c.prefecture === pref && c.status === 'active' && c.type !== 'wild').length;
  const n = added.filter((r) => r.prefecture === pref).length;
  console.log(`  ${pref}の active キャンプ場: ${before} → ${before + n}`);
}

if (!WRITE) {
  console.log(`\ndry run。書くには --write --force${ASKED_WRITE ? '（--force が足りない）' : ''}`);
  process.exit(0);
}

list.push(...added);
fs.writeFileSync(DATA, serialize(list));
console.log(`\n書き込んだ: ${added.length} 件`);

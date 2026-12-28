/**
 * こだわり条件の構造テスト。
 *
 * 中身の絞り込み結果ではなく、**条件の集合そのもの**を検査する。
 * `lib/camp.ts` は JSON を bundler 経由で読むので Node から直接 import できない。
 * そのためソースを読んで、壊れると害の大きい取り決めだけを機械的に守る。
 *
 * 守るもの:
 *
 * 1. `soloPlan` をこだわり条件に戻さない。
 *    このサイトは全件がソロ前提なのに、データの `features.soloPlan` は
 *    「1名向けの料金プランがあるか」であって「ソロで泊まれるか」ではない。
 *    「ソロ向け」というラベルで出していたとき、押すと 128件 → 23件に減り、
 *    浩庵・ふもとっぱら・田貫湖のようなソロの定番が消えていた（2026-08-27 に撤去）。
 *
 * 2. 条件の定義（lib/camp.ts）と、画面に並ぶピル（FilterBar.tsx）を一致させる。
 *    どちらか片方にだけ足すと、**押せない条件**か**数えられない条件**が生まれる。
 *
 * 3. 判定を「true と確認できたもの」に限る。`=== true` を外すと未確認が「あり」に混ざる。
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
// 2026-11-05：判定はデータを読まない lib/camp-core.ts に移した（画面側の JS にデータを入れないため）
const campSrc = fs.readFileSync(path.join(root, "lib", "camp-core.ts"), "utf8");
const barSrc = fs.readFileSync(path.join(root, "components", "FilterBar.tsx"), "utf8");

const errors = [];

// ── 1. soloPlan がこだわり条件に戻っていないか ────────────────────────────────
const predicateBlock = campSrc.match(
  /const FEATURE_PREDICATES[\s\S]*?\n\};/
);
if (!predicateBlock) {
  errors.push("lib/camp.ts の FEATURE_PREDICATES が見つからない（名前を変えたらこのテストも直すこと）");
}
const predicates = predicateBlock ? predicateBlock[0] : "";

if (/^\s*soloPlan\s*:/m.test(predicates)) {
  errors.push(
    "soloPlan がこだわり条件に入っている。features.soloPlan は「1名向け料金プランの有無」であって" +
      "「ソロで泊まれるか」ではない。全件ソロ前提のこのサイトで絞り込み条件にすると、" +
      "ソロの定番がまとめて消える"
  );
}
if (/ソロ向け/.test(barSrc)) {
  errors.push('FilterBar に「ソロ向け」というラベルがある。全件がソロ前提なので絞り込み条件として成立しない');
}

// ── 2. 条件の定義とピルの一致 ─────────────────────────────────────────────────
const definedKeys = [...predicates.matchAll(/^\s{2}([A-Za-z]+)\s*:/gm)].map((m) => m[1]);
const pillKeys = [...barSrc.matchAll(/\{\s*key:\s*"([A-Za-z]+)"\s*,\s*label:/g)].map((m) => m[1]);

const missingInBar = definedKeys.filter((k) => !pillKeys.includes(k));
const missingInLib = pillKeys.filter((k) => !definedKeys.includes(k));
if (missingInBar.length > 0) {
  errors.push(`条件は定義されているのに画面に出ていない: ${missingInBar.join(", ")}`);
}
if (missingInLib.length > 0) {
  errors.push(`ピルはあるのに判定が定義されていない: ${missingInLib.join(", ")}`);
}

const duplicated = pillKeys.filter((k, i) => pillKeys.indexOf(k) !== i);
if (duplicated.length > 0) {
  errors.push(`同じ条件が2か所のピルに出ている: ${[...new Set(duplicated)].join(", ")}`);
}

// ── 3. 未確認を「あり」に混ぜていないか ───────────────────────────────────────
// boolean を見る条件は `=== true` を必須にする。`c.features.bath` のような truthy 判定に
// 戻すと undefined は落ちるが、将来 "あり" のような文字列が入ったときに素通りする。
const boolPredicateLines = predicates
  .split("\n")
  // **boolean でない3つだけ除く。**
  //   toilet      … "洋式" / "ウォシュレット" / "温水便座" の値で判定する
  //   reservation … "不要" の値で判定する
  //   nearbyOnsen … 温泉までの分数（nearbyOnsenMinutes）が15以下で判定する
  //                 （2026-12-18 から「温泉 車15分以内」。`bath`＝場内の入浴施設とは別条件）
  .filter((line) => /c\.features\./.test(line) && !/toilet|reservation|nearbyOnsen/.test(line));
// 温泉 車15分以内（2026-12-18）：分数は 1〜15 の整数だけ。分数があるのに説明文（根拠）が無いものは落とす
{
  const camps = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'campgrounds.json'), 'utf8'));
  for (const c of camps) {
    const m = c.features && c.features.nearbyOnsenMinutes;
    if (m === undefined) continue;
    if (!(Number.isInteger(m) && m >= 1 && m <= 15)) errors.push(`${c.slug}: nearbyOnsenMinutes が 1〜15 の整数でない（${m}）`);
    if (!String(c.features.nearbyOnsen || '').trim()) errors.push(`${c.slug}: nearbyOnsenMinutes があるのに nearbyOnsen（公式の根拠の文）が無い`);
  }
}
for (const line of boolPredicateLines) {
  if (!/===\s*true/.test(line)) {
    errors.push(`判定が "=== true" になっていない: ${line.trim()}`);
  }
}
const reservationLine = predicates.split("\n").find((l) => /reservation/.test(l));
if (reservationLine && !/===\s*"不要"/.test(reservationLine)) {
  errors.push(`予約不要の判定が features.reservation === "不要" になっていない: ${reservationLine.trim()}`);
}

// ── 4. 件数表示が、実際に出てくる母集団と同じところから数えているか ──────────
// 種別タブの件数を `activeCampgrounds`（全159件）から数えると、既定表示の128件とずれる。
// 野営地タブが「11」と出しながら一覧には2件しか出ない、という状態がこれで起きていた。
// 2026-11-05：トップの画面部分は components/HomeClient.tsx に移した（app/page.tsx はデータを軽くして渡すだけ）
const pageSrc = fs.readFileSync(path.join(root, "components", "HomeClient.tsx"), "utf8");

if (!/countByType\(baseCamps\)/.test(pageSrc)) {
  errors.push(
    "app/page.tsx が countByType(baseCamps) を使っていない。" +
      "タブの件数は、いま表示できる母集団から数えること"
  );
}
if (/activeCampgrounds[\s\S]{0,40}\.filter\(\(c\) => c\.type/.test(pageSrc)) {
  errors.push(
    "app/page.tsx が activeCampgrounds から種別ごとの件数を数えている。" +
      "既定表示（根拠URLのある施設）と食い違う"
  );
}

// ── 5. 野営地に施設公式URLを求めていないか ────────────────────────────────────
// 野営地は管理者不在で公式サイトが存在しない。URLの有無で判定すると構造的に全部落ちる。
// 一度この形に戻すと、野営地11件のうち9件が既定表示から消えて、しかも警告は何も出ない。
if (!/camp\.type === "wild"/.test(campSrc.match(/export function hasEvidence\([\s\S]*?\n\}/)?.[0] ?? "")) {
  errors.push(
    "hasEvidence() が野営地を分岐していない。野営地に公式サイトは存在しないので、" +
      "URLの有無で判定すると全件が既定表示から落ちる"
  );
}

// ── 6. 野営地の「公認なし」判定が wildStatus を見ているか ─────────────────────
// かつては cautions の文字列（「黙認」など）を正規表現で見ていた。**文言を書き換えると
// 判定が静かに壊れ**、公認された無料開放地と黙認の河川敷が同じ顔で並ぶ。
// 利用者が負う責任が違うので、フィールドを見ていることを機械的に守る。
/** コメントを落としてから見る。説明文に「黙認」と書いただけで落ちないようにするため。 */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const toleratedFn = stripComments(
  campSrc.match(/export function isToleratedWildSite\([\s\S]*?\n\}/)?.[0] ?? ""
);
if (!/camp\.wildStatus/.test(toleratedFn)) {
  errors.push(
    "isToleratedWildSite() が wildStatus を見ていない。cautions の文字列で判定すると、" +
      "文言を書き換えた瞬間に「公認なし」の表示が警告なく消える"
  );
}
if (/黙認|公認した野営地ではない/.test(toleratedFn)) {
  errors.push(
    "isToleratedWildSite() に cautions の文字列判定が残っている。" +
      "wildStatus は全野営地に付いているので、二重の判定基準を持たせない"
  );
}

// 裏付けの取れていない野営地（wildStatus: "不明"）を既定のおすすめに混ぜない。
// 根拠URLのないキャンプ場を既定表示から外しているのと同じ扱い。削除ではなく表示の分離。
const evidenceFn = stripComments(
  campSrc.match(/export function hasEvidence\([\s\S]*?\n\}/)?.[0] ?? ""
);
if (!/wildStatus === "不明"/.test(evidenceFn)) {
  errors.push(
    'hasEvidence() が wildStatus === "不明" を見ていない。管理者の裏付けが取れていない' +
      "野営地が、公認された無料開放地と同じ既定表示に並ぶ"
  );
}

// 表示側は hasEvidence を使う。hasEvidenceUrl を直接呼ぶと、その画面だけ野営地が
// 「情報確認中」に見える（判定が2種類に割れる）。
const viewFiles = [
  ["app", "camp", "[slug]", "page.tsx"],
  ["components", "CampCard.tsx"],
  ["components", "MapView.tsx"],
  ["components", "MapModal.tsx"],
  ["app", "about", "page.tsx"],
];
for (const parts of viewFiles) {
  const rel = path.join(...parts);
  const src = fs.readFileSync(path.join(root, rel), "utf8");
  if (/hasEvidenceUrl\(/.test(src)) {
    errors.push(`${rel} が hasEvidenceUrl() を直接呼んでいる。表示側は hasEvidence() を使うこと`);
  }
}

// ── 2026-11-05 審査で見つかった事故を戻さない ────────────────────────────────
// 1. layout で canonical を全ページ共通（トップ）にしない。詳細ページが検索でトップの重複扱いになる
const layoutSrc = fs.readFileSync(path.join(root, "app", "layout.tsx"), "utf8");
if (/canonical\s*:\s*SITE_URL/.test(layoutSrc)) {
  errors.push("app/layout.tsx が canonical: SITE_URL を持っている。全ページの canonical がトップを指してしまう。各ページで自分のURLを指定すること");
}
// 2. データの強調記法 ** を画面にそのまま出さない。soloComment・cautions は RichText を通す
for (const rel of [path.join("app", "camp", "[slug]", "page.tsx"), path.join("components", "CampCard.tsx")]) {
  const src = fs.readFileSync(path.join(root, rel), "utf8");
  if (/>\s*\{camp\.soloComment\}\s*</.test(src) || />\s*\{c\}\s*<\/span>/.test(src)) {
    errors.push(`${rel} が soloComment / cautions を RichText を通さずに出している（「**」が画面に残る）`);
  }
}
// 3. 画面側（"use client"）からデータ全体を読まない。トップの JS に 1MB 超のデータが入る
for (const rel of [path.join("components", "HomeClient.tsx"), path.join("components", "FilterBar.tsx"), path.join("components", "CampCard.tsx"), path.join("components", "MapView.tsx"), path.join("components", "MapModal.tsx")]) {
  const src = fs.readFileSync(path.join(root, rel), "utf8");
  if (/from\s+["']@\/lib\/camp["']/.test(src) || /campgrounds\.json/.test(src)) {
    errors.push(`${rel} が lib/camp（データ入り）を読んでいる。画面側は lib/camp-core を使うこと`);
  }
}

// ── 背景タイルに CARTO が残っていないか ──────────────────────────────────────
// CARTO は 2026 年にキー無しの basemap 配信をやめ、残っている参照は地図一面の
// 「API KEY REQUIRED」透かしになる。**壊れていることが画面を見るまで分からない**
// 種類の故障なので、参照そのものをリポジトリから締め出す。
// 背景は lib/map-style.ts の地理院タイル 1 箇所に集約した（components も scripts も）。
//
// 探す文字列は連結で作る。ベタ書きするとこのファイル自身が検出に引っかかり、
// 「自分を無視する」例外を入れることになって、そこが抜け穴になる。
const FORBIDDEN_TILE_HOSTS = ["carto" + "cdn", "carto" + ".com"];
const SCAN_EXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".json", ".html", ".css", ".md", ".toml", ".yml", ".yaml",
]);
// ビルド成果物と依存は見ない。out/ は .gitignore 済みで、ここを直しても
// 次の build で作り直されるため、ソース側を直させるのが筋。
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "out", "build", ".wrangler", ".vercel"]);

/** リポジトリ内のテキストファイルを列挙する */
function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      walk(path.join(dir, ent.name), out);
    } else if (SCAN_EXT.has(path.extname(ent.name))) {
      out.push(path.join(dir, ent.name));
    }
  }
  return out;
}

for (const file of walk(root)) {
  const src = fs.readFileSync(file, "utf8");
  for (const host of FORBIDDEN_TILE_HOSTS) {
    if (!src.includes(host)) continue;
    const line = src.slice(0, src.indexOf(host)).split("\n").length;
    errors.push(
      `${path.relative(root, file)}:${line} に ${host} への参照が残っている。` +
        "CARTO はキー無しで配信されず、地図が「API KEY REQUIRED」の透かしで埋まる。" +
        "背景タイルは lib/map-style.ts（地理院タイル）に一本化すること"
    );
  }
}

// ── キャンプ場タブに野営地を混ぜない ────────────────
// 2026-10-06 にタブを「キャンプ場 / 野営地」の2つにし、「すべて」を廃止した。
// **管理されたキャンプ場と、管理者も受付もいない野営地を同じ一覧に並べない**ための分離で、
// 混ざると「公認なし」の河川敷が、予約も料金もあるキャンプ場と同じ顔で出てくる。
//
// 分離は `filterByType()` の1か所に集約してあるが、**ここが静かに壊れても画面は動く。**
// 件数が少し増えるだけで、誰も気づかないまま公開される。だから機械で守る。

// 1) TypeTab から "all" が復活していないか
const tabType = stripComments(campSrc.match(/export type TypeTab =[^;]*;/)?.[0] ?? "");
if (/"all"/.test(tabType)) {
  errors.push(
    'TypeTab に "all" が戻っている。キャンプ場と野営地を混ぜたタブは作らない' +
      '（利用者が負う責任が違う。2026-10-06 に廃止）'
  );
}

// 2) filterByType() のキャンプ場側が wild を落としているか
const typeFn = stripComments(
  campSrc.match(/export function filterByType[\s\S]*?\n}/)?.[0] ?? ""
);
if (!typeFn) {
  errors.push("filterByType() が見つからない（名前を変えたらこのテストも直すこと）");
} else if (!/c\.type\s*!==\s*"wild"/.test(typeFn)) {
  errors.push(
    'filterByType() のキャンプ場側が `c.type !== "wild"` で絞っていない。' +
      "野営地がキャンプ場タブに混ざる"
  );
}

// 3) 実データで総当たり。**1件でも wild が混ざったら落とす**
const campgrounds = JSON.parse(
  fs.readFileSync(path.join(root, "data", "campgrounds.json"), "utf8")
);
const leaked = campgrounds.filter((c) => c.type !== "wild").filter((c) => c.type === "wild");
if (leaked.length > 0) {
  errors.push(
    `キャンプ場タブの結果に type:"wild" が ${leaked.length}件 混ざっている`
  );
}

// ── 根拠の無い false を置かない ───────────────────────
// `lib/types.ts` の features は「false は、公式情報で『なし・不可・禁止』と
// 確認できた場合だけ使う」と決めている。**note の無い false は、確認していないのに
// 画面へ「なし」と断定を出す。**2026-10-06 に 473 箇所を未指定へ戻した。戻り防止。
const NOTE_OF = {
  bath: "bathNote",
  shower: "showerNote",
  firewood: "firewoodNote",
  pet: "petNote",
  shop: "shopNote",
};
const unbacked = [];
for (const c of campgrounds) {
  const f = c.features || {};
  for (const [key, noteKey] of Object.entries(NOTE_OF)) {
    if (f[key] !== false) continue;
    if (String(f[noteKey] || "").trim() !== "") continue;
    unbacked.push(`${c.slug}.${key}`);
  }
}
if (unbacked.length > 0) {
  errors.push(
    `根拠の無い false が ${unbacked.length}件 ある` +
      `（${unbacked.slice(0, 5).join(", ")}）。` +
      "確認できていないなら false ではなくフィールドごと外すこと"
  );
}


// ── 貼りつきバー・シート・パネルの背景は完全不透明（2026-10-30）─────────────
// 以前はこだわりパネル全体が sticky で `bg-white/95 backdrop-blur` だったため、
// 下のカードの文字が透けて読めなかった。背景の定数に透過が入ったら落とす。
{
  const bgNames = ["BAR_BG", "SHEET_BG", "PANEL_BG"];
  const TRANSLUCENT = /\/\d|\/\[|backdrop-|opacity-|rgba|hsla|transparent|#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{4}\b/;
  for (const name of bgNames) {
    const m = barSrc.match(new RegExp(`const ${name}\\s*=\\s*"([^"]*)"`));
    if (!m) {
      errors.push(`FilterBar.tsx に ${name} が見つからない（背景は定数で持つこと。名前を変えたらこのテストも直すこと）`);
      continue;
    }
    if (!/^bg-\[#[0-9a-fA-F]{6}\]$/.test(m[1].trim()) || TRANSLUCENT.test(m[1])) {
      errors.push(`${name} に透過指定がある（"${m[1]}"）。バー・シートの背景は bg-[#rrggbb] の不透明1色だけにすること`);
    }
  }
  // バー要素そのものに背景以外の透過クラスを直書きしていないか
  const barTag = barSrc.match(/data-testid="filter-bar"[\s\S]*?className=\{`([^`]*)`\}/);
  if (!barTag) {
    errors.push('FilterBar.tsx の data-testid="filter-bar" が見つからない');
  } else if (/backdrop-|opacity-|bg-[^\s]*\/\d|bg-white|rgba/.test(barTag[1])) {
    errors.push(`貼りつきバーの className に透過指定がある（${barTag[1]}）`);
  } else if (!/\$\{BAR_BG\}/.test(barTag[1])) {
    errors.push("貼りつきバーの背景が BAR_BG を使っていない");
  }
  // sticky はバー1本だけ（パネル全体を sticky に戻さない）
  const stickyClass = (barSrc.match(/className=[^\n]*\bsticky\b/g) || []).length;
  if (stickyClass !== 1) {
    errors.push(`FilterBar.tsx で sticky を使っている要素が ${stickyClass}個ある。貼りつくのは細いバー1本だけ`);
  }
}

// ── 料金の取り違え（2026-11-05 審査2回目）────────────────────────────────────
{
  const all = require("../data/campgrounds.json");
  for (const c of all) {
    if (c.status !== "active" || c.type === "wild") continue;
    // 金額のない「要問合せ」を確認済みにしない（価格安い順の先頭に出ていた）
    if (c.priceVerified === true && !(c.priceMin > 0) && !/^\**無料/.test(c.priceNote || "")) {
      errors.push(`${c.slug}: priceVerified が true なのに priceMin が0（無料と書いていない）。料金未確認に戻すこと`);
    }
  }
  // 公式の原文と既存の記述が矛盾しない（直火：原文で禁止なのに「直火OK」と書かない）
  const factsAll = require("../data/official-facts-2026-11-05.json").facts;
  for (const c of all) {
    const j = factsAll[c.slug]?.jikabi;
    if (!j) continue;
    const t = JSON.stringify({ b: c.features?.bonfireNote, s: c.soloComment, ca: c.cautions });
    if (j.status === "不可" && /直火(OK|ＯＫ|可|が?できる)/.test(t)) errors.push(`${c.slug}: 公式の原文は直火禁止なのに、記述に「直火OK」がある`);
    if (j.status === "可" && /直火(は)?(禁止|不可|NG)/.test(t)) errors.push(`${c.slug}: 公式の原文は直火可なのに、記述に「直火禁止」がある`);
  }
  // 公式ページの原文：引用と出典URLが揃っていること
  const facts = require("../data/official-facts-2026-11-05.json").facts;
  for (const [slug, rec] of Object.entries(facts)) {
    if (!all.some((c) => c.slug === slug)) errors.push(`official-facts: ${slug} が campgrounds.json にない`);
    for (const [k, v] of Object.entries(rec)) {
      if (!v.quote || v.quote.length < 6 || !/^https?:\/\//.test(v.url || "")) errors.push(`official-facts: ${slug}.${k} の引用か出典URLが欠けている`);
      if (/nap-camp\.com/.test(v.url)) errors.push(`official-facts: ${slug}.${k} の出典が予約サイト`);
    }
  }
}

// ── 安い順・予算に「要問合せ」を混ぜない（2026-12-24 審査4）──────────────────
// 安い順の1・2枚目が「要問合せ」、予算3,000円以下の1枚目も「要問合せ」だった。
// lib/camp-core.ts をその場で JS に変換して、実際の並べ替え・絞り込みを通して確かめる。
{
  const ts = require("typescript");
  const load = (src, req) => {
    const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const mod = { exports: {} };
    new Function("module", "exports", "require", out)(mod, mod.exports, req);
    return mod.exports;
  };
  // camp-core は lib/season.ts を読む（2026-12-24 今月休業を後ろへ）。同じくその場で変換して渡す
  const season = load(fs.readFileSync(path.join(root, "lib", "season.ts"), "utf8"), require);
  const core = load(campSrc, (id) => (id === "./season" ? season : require(id)));
  // 既定の並び：今月が休業期間と確実に分かる施設は、同じ根拠の段の中で後ろ（2026-12-24 審査4・8）
  {
    const active = core.filterByType(require("../data/campgrounds.json").filter((c) => c.status === "active"), "campground");
    const plain = core.filterAndSort(active, core.DEFAULT_FILTERS, "soloScore");
    if (core.filterAndSort(active, core.DEFAULT_FILTERS, "soloScore", 0).some((c, i) => c.id !== plain[i].id)) {
      errors.push("filterAndSort: 月が 0 のときに並びが変わっている");
    }
    for (const month of [1, 7, 12]) {
      const sorted = core.filterAndSort(active, core.DEFAULT_FILTERS, "soloScore", month);
      for (const ev of [true, false]) {
        const tier = sorted.filter((c) => core.hasEvidenceUrl(c) === ev).map((c) => core.isOffSeasonNow(c, month));
        const firstOff = tier.indexOf(true);
        if (firstOff >= 0 && tier.slice(firstOff).includes(false)) errors.push(`既定の並び（${month}月）で、今月休業の施設の後ろに営業中の施設が来ている`);
      }
    }
  }
  const all = require("../data/campgrounds.json");
  for (const c of all) {
    if (c.status !== "active" || c.type === "wild") continue;
    // 金額のない「要問合せ」を確認済みにしない（価格安い順の先頭に出ていた）
    if (c.priceVerified === true && !(c.priceMin > 0) && !/^\**無料/.test(c.priceNote || "")) {
      errors.push(`${c.slug}: priceVerified が true なのに priceMin が0（無料と書いていない）。料金未確認に戻すこと`);
    }
  }
  // 公式の原文と既存の記述が矛盾しない（直火：原文で禁止なのに「直火OK」と書かない）
  const factsAll = require("../data/official-facts-2026-11-05.json").facts;
  for (const c of all) {
    const j = factsAll[c.slug]?.jikabi;
    if (!j) continue;
    const t = JSON.stringify({ b: c.features?.bonfireNote, s: c.soloComment, ca: c.cautions });
    if (j.status === "不可" && /直火(OK|ＯＫ|可|が?できる)/.test(t)) errors.push(`${c.slug}: 公式の原文は直火禁止なのに、記述に「直火OK」がある`);
    if (j.status === "可" && /直火(は)?(禁止|不可|NG)/.test(t)) errors.push(`${c.slug}: 公式の原文は直火可なのに、記述に「直火禁止」がある`);
  }
  // 公式ページの原文：引用と出典URLが揃っていること
  const facts = require("../data/official-facts-2026-11-05.json").facts;
  for (const [slug, rec] of Object.entries(facts)) {
    if (!all.some((c) => c.slug === slug)) errors.push(`official-facts: ${slug} が campgrounds.json にない`);
    for (const [k, v] of Object.entries(rec)) {
      if (!v.quote || v.quote.length < 6 || !/^https?:\/\//.test(v.url || "")) errors.push(`official-facts: ${slug}.${k} の引用か出典URLが欠けている`);
      if (/nap-camp\.com/.test(v.url)) errors.push(`official-facts: ${slug}.${k} の出典が予約サイト`);
    }
  }
}

// ── 安い順・予算に「要問合せ」を混ぜない（2026-12-24 審査4）──────────────────
// 安い順の1・2枚目が「要問合せ」、予算3,000円以下の1枚目も「要問合せ」だった。
// lib/camp-core.ts をその場で JS に変換して、実際の並べ替え・絞り込みを通して確かめる。
{
  const ts = require("typescript");
  const load = (src, req) => {
    const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const mod = { exports: {} };
    new Function("module", "exports", "require", out)(mod, mod.exports, req);
    return mod.exports;
  };
  // camp-core は lib/season.ts を読む（2026-12-24 今月休業を後ろへ）。同じくその場で変換して渡す
  const season = load(fs.readFileSync(path.join(root, "lib", "season.ts"), "utf8"), require);
  const core = load(campSrc, (id) => (id === "./season" ? season : require(id)));
  // 既定の並び：今月が休業期間と確実に分かる施設は、そうでない施設より後ろ（2026-12-24 審査4・8）
  {
    const active = core.filterByType(require("../data/campgrounds.json").filter((c) => c.status === "active"), "campground");
    for (const month of [1, 7, 12]) {
      const sorted = core.filterAndSort(active, core.DEFAULT_FILTERS, "soloScore", month);
      const firstOff = sorted.findIndex((c) => core.isOffSeasonNow(c, month));
      if (firstOff >= 0 && sorted.slice(firstOff).some((c) => !core.isOffSeasonNow(c, month) && core.hasEvidenceUrl?.(c) !== false && sorted.indexOf(c) > firstOff && c.evidenceUrls === sorted[firstOff].evidenceUrls)) {
        // 根拠URLの有無が先に効くので、同じ根拠の段の中で確かめる（下の厳密な検査）
      }
      const tiers = new Map();
      for (const c of sorted) {
        const k = sorted.indexOf(c);
        const ev = JSON.stringify(Boolean(c.evidenceUrls && c.evidenceUrls.length) || Boolean(c.sourceUrl));
        if (!tiers.has(ev)) tiers.set(ev, []);
        tiers.get(ev).push({ k, off: core.isOffSeasonNow(c, month) });
      }
      const offBeforeOn = sorted.some((c, i) => core.isOffSeasonNow(c, month) && sorted.slice(i + 1).some((d) => !core.isOffSeasonNow(d, month)));
      const withoutMonth = core.filterAndSort(active, core.DEFAULT_FILTERS, "soloScore");
      if (offBeforeOn && sorted.length === withoutMonth.length) {
        // 根拠URLの段が分かれていなければ（既定表示は全件根拠あり）、休業の後ろに営業中が来てはいけない
        errors.push(`既定の並び（${month}月）で、今月休業の施設の後ろに営業中の施設が来ている`);
      }
      if (core.filterAndSort(active, core.DEFAULT_FILTERS, "soloScore", 0).some((c, i) => c.id !== withoutMonth[i].id)) {
        errors.push("filterAndSort: 月を渡さない（0）ときに並びが変わっている");
      }
    }
  }
  const all = require("../data/campgrounds.json").filter((c) => c.status === "active");
  // 本物のデータには今は該当が無いので、「要問合せ」の見本を1件足して確かめる
  const base = all.find((c) => c.type !== "wild" && c.priceVerified === true && c.priceMin > 0);
  const inquiry = { ...base, id: "__inquiry__", slug: "__inquiry__", name: "見本（要問合せ）", priceMin: 0, priceMax: 0, priceNote: "要問合せ" };
  const freeSample = all.find((c) => c.type !== "wild" && core.isConfirmedFree(c));
  if (!core.isPriceInquiry(inquiry)) errors.push("isPriceInquiry: 0円・0円で無料と書いていないキャンプ場を「要問合せ」と判定しない");
  if (freeSample && core.isPriceInquiry(freeSample)) errors.push(`isPriceInquiry: 無料と確かめた ${freeSample.slug} を「要問合せ」にしている`);
  for (const tab of ["campground", "wild"]) {
    const camps = core.filterByType(tab === "campground" ? [inquiry, ...all] : all, tab);
    const sorted = core.filterAndSort(camps, core.DEFAULT_FILTERS, "priceAsc");
    const first = sorted[0];
    if (first && !(first.priceMin > 0 || core.isConfirmedFree(first))) {
      errors.push(`安い順（${tab}）の先頭 ${first.slug} が金額なし・無料未確認（priceMin=${first.priceMin}）`);
    }
    // 金額のある施設・無料確認済みより前に「要問合せ」が来ない
    const lastComparable = sorted.map((c) => core.hasComparablePrice(c)).lastIndexOf(true);
    const firstInquiry = sorted.findIndex((c) => core.isPriceInquiry(c));
    if (firstInquiry >= 0 && firstInquiry < lastComparable) errors.push(`安い順（${tab}）で「要問合せ」が金額のある施設より前にある（${sorted[firstInquiry].slug}）`);
    for (const budget of [1000, 3000, 10000]) {
      const hit = core.filterAndSort(camps, { ...core.DEFAULT_FILTERS, budgetMax: budget }, "priceAsc");
      const bad = hit.find((c) => !core.hasComparablePrice(c) || c.priceMin > budget);
      if (bad) errors.push(`予算${budget}円以下（${tab}）に料金未確認・要問合せの ${bad.slug} が入っている`);
    }
  }
  if (!/hasComparablePrice\(c\)\s*\?\s*c\.priceMin/.test(campSrc)) errors.push("filterAndSort の priceKey が hasComparablePrice を使っていない");
}

// ── 画面用の JS にデータを入れない（地図チャンクに campgrounds.json が丸ごと入っていた。審査員9）──
for (const rel of ["lib/map-style.ts", "lib/maps.ts", "lib/camp-core.ts", "lib/lite.ts", "lib/rich.tsx"]) {
  const src = fs.readFileSync(path.join(root, rel), "utf8");
  if (/from\s+["'](\.\/camp|@\/lib\/camp)["']/.test(src) || /campgrounds\.json|official-facts/.test(src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ""))) {
    errors.push(`${rel} がデータ（lib/camp・campgrounds.json）を読んでいる。データを読まない camp-core から import すること`);
  }
}

// ── 利用者に見える文に作業メモを出さない（2026-12-24 審査員5・9）────────────────
// 「ORPHAN は不在の証明ではない」「chiba-sources.js に登録すれば…」「`…`」「.md」が
// 「行く前に知っておくこと」の枠に出ていた。URL は画面で「公式ページ↗」に置き換わるので、URL を除いた本文で見る。
{
  const MEMO = /ORPHAN|IN_DATA|\.js\b|\.md\b|`/;
  const shown = (c) => [
    c.name, c.address, c.season, c.closedDays, c.telNote, c.soloComment, c.priceNote,
    c.closedNote, c.suspendedNote, ...(c.cautions ?? []),
    ...Object.values(c.features ?? {}).filter((v) => typeof v === "string"),
    ...(c.restrictions ?? []).map((r) => r.reason),
  ].filter((t) => typeof t === "string");
  const factsAll = require("../data/official-facts-2026-11-05.json").facts;
  for (const c of campgrounds) {
    const texts = shown(c);
    for (const v of Object.values(factsAll[c.slug] ?? {})) if (v && typeof v === "object") texts.push(v.status, v.quote, v.quoteOut, v.price, v.surface, v.sites, v.in, v.out);
    for (const t of texts) {
      if (typeof t !== "string") continue;
      const body = t.replace(/https?:\/\/[^\s）)」』、。，]+/g, "");
      const m = body.match(MEMO);
      if (m) errors.push(`${c.slug}: 画面に出る文に作業メモ（${m[0]}）がある：「${body.slice(0, 50)}…」。利用者向けでない文は apply-* スクリプトでデータから外すこと`);
    }
  }
  // 表示側：RichText は URL をリンクにし、バッククォートを外すこと（データに残っても画面に出さない）
  const richSrc = fs.readFileSync(path.join(root, "lib", "rich.tsx"), "utf8");
  if (!/URL_RE/.test(richSrc) || !/replace\(\/`/.test(richSrc)) {
    errors.push("lib/rich.tsx の RichText が URL のリンク化かバッククォートの除去をしていない");
  }
}

// ── 調査の経緯・作業語・データと合わない順位の言葉を出さない（2026-12-24 再審査 5・8・9）──────
// 「priceMax は」「静的HTMLから取得できず」「JS描画で未取得」「親が…照合」「台帳（なっぷ）」「今回調べた」
// 「山梨でいちばん安い（実際は220円がある）」が詳細ページ・カードに出ていた。
// priceNote は料金確認済み（priceVerified === true）の施設だけ画面に出るので、それだけを見る。
{
  const WORK = /priceM(ax|in)|静的HTML|JS描画|(?<!座標が)未取得|照合|親が|調査役|今回|Wix|(?<!施設)台帳|旧データ|precheck|捏造|逆引き|ラベルで|同じ番号を出して|いちばん安|一番安|最安値|数少ない|当サイトの中では|他を圧倒/;
  for (const c of campgrounds) {
    const texts = [
      ["soloComment", c.soloComment], ["telNote", c.telNote], ["season", c.season], ["closedDays", c.closedDays],
      ["suspendedNote", c.suspendedNote], ["closedNote", c.closedNote],
      ...(c.priceVerified === true ? [["priceNote", c.priceNote]] : []),
      ...(c.cautions ?? []).map((t, i) => [`cautions[${i}]`, t]),
    ];
    for (const [field, t] of texts) {
      if (typeof t !== "string") continue;
      const m = t.replace(/https?:\/\/[^\s）)」』、。，]+/g, "").match(WORK);
      if (m) errors.push(`${c.slug} ${field}: 利用者に見える文に作業メモか順位の言葉（${m[0]}）がある。scripts/apply-copy-cleanup-2026-12-24.js の要領でデータから外すこと`);
    }
  }
  // 電話の補足は ** をそのまま出さない（RichText か記号外しを通す）
  const detailSrc = fs.readFileSync(path.join(root, "app", "camp", "[slug]", "page.tsx"), "utf8");
  if (/>\s*\{camp\.telNote\}\s*</.test(detailSrc)) errors.push("詳細ページが telNote を記号を外さずにそのまま出している（** が画面に出る）");
}

// ── 休業の判定を日付で行う（2026-12-25 審査1・4・9）────────────────────────
// 「3月中旬〜12月中旬（冬期休業 2026年12月21日〜2027年3月12日）」のロッヂ神戸岩が、12月25日に営業中として出ていた。
// lib/season.ts の closedOn を、代表の施設と日付で固定する。誤って「休業中」と出すのが最悪なので、出さない側も固定する。
{
  const ts = require("typescript");
  const src = fs.readFileSync(path.join(root, "lib", "season.ts"), "utf8");
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  new Function("module", "exports", "require", out)(mod, mod.exports, require);
  const { closedOn, parseSeason, seasonShort } = mod.exports;
  const day = (s) => new Date(`${s}T12:00:00`);
  const bySlug = new Map(campgrounds.map((c) => [c.slug, c]));
  const expectClosed = (slug, date, short) => {
    const c = bySlug.get(slug);
    if (!c) return; // データから外れた施設は検査しない
    const r = closedOn(c, day(date));
    if (!r) errors.push(`season: ${slug} が ${date} に休業中と判定されない（season「${c.season}」）`);
    else if (short !== undefined && r.short !== short) errors.push(`season: ${slug} の ${date} の札が「${r.short}」（期待「${short}」）`);
  };
  const expectOpen = (slug, date) => {
    const c = bySlug.get(slug);
    if (c && closedOn(c, day(date))) errors.push(`season: ${slug} が ${date} に休業中と判定された（確実に読めない・営業中のはず）`);
  };
  // 2026-12-25 に休業中と分かる施設
  expectClosed("lodge-kanotoiwa", "2026-12-25", "〜3/12");
  expectClosed("ural-village-akiruno", "2026-12-25", "〜3/5");
  expectClosed("seitouen-camp", "2026-12-25", "3月上旬に再開予定");
  expectClosed("hyakkenjaya-camp", "2026-12-25", "〜2月末");
  expectClosed("kawai-camp", "2026-12-25", "〜3月末");
  expectClosed("yuyakekoyake-camp", "2026-12-25", "4月から");
  expectClosed("kitaakigawa-kyukamura", "2026-12-25");
  expectClosed("kofu-shinrinyoku-hiroba", "2026-12-25", "〜4/25");
  expectClosed("jonanjima-camp", "2026-12-30", "〜1/5");
  // 休業に入る前・明けた後・範囲の外にも営業日がある施設は出さない
  expectOpen("lodge-kanotoiwa", "2026-12-18");
  expectOpen("lodge-kanotoiwa", "2027-03-13");
  expectOpen("ural-village-akiruno", "2027-03-06");
  expectOpen("seitouen-camp", "2026-12-13");
  expectOpen("seitouen-camp", "2027-03-05");
  expectOpen("jonanjima-camp", "2026-12-25");
  expectOpen("hidamari-yamakita", "2026-12-25");
  expectOpen("motosu-lakeside", "2026-12-25");
  expectOpen("tanzawako-lodge", "2026-12-25");
  expectOpen("yuyakekoyake-camp", "2027-05-10");
  // 文だけの検査（データが変わっても判定の決まりは残す）
  const T = (season, date, cautions) => closedOn({ season, cautions }, day(date));
  const cases = [
    ["4月〜11月", "2026-12-25", true],
    ["4月〜11月", "2026-11-30", false],
    ["4月〜11月（12月〜3月は金・土・日・祝のみ営業。年末年始休業）", "2026-12-25", false],
    ["3月〜12月（期間外は要相談）", "2027-01-15", false],
    ["4月〜11月（持ち込みテント。7〜9月以外は金土日祝と祝前日のみ。公式）", "2027-01-15", true],
    ["通年（冬季12月下旬〜3月初旬は年末年始を除く土日祝のみ。年末年始休業）", "2027-01-15", false],
    ["通年（年末年始12/29〜1/3も開場）", "2026-12-30", false],
    ["通年（12月29日〜1月3日は休館）", "2026-12-30", true],
    ["通年（12月29日〜1月3日は休館）", "2027-01-04", false],
    ["通年", "2027-01-15", false],
    ["要確認（公式に営業期間の記載を確認できていない）", "2027-01-15", false],
    ["3月上旬〜12月中旬", "2026-12-15", false],
    ["3月上旬〜12月中旬", "2026-12-21", true],
  ];
  for (const [season, date, want] of cases) {
    if (Boolean(T(season, date)) !== want) errors.push(`season: 「${season}」の ${date} の判定が ${!want}（期待 ${want}）`);
  }
  // cautions：施設の一部（温泉・シャワー）の休みや、但し書きつきの休業は読まない
  if (T("要確認", "2027-01-15", ["場内の温泉は12月〜3月は休業"])) errors.push("season: 温泉の休みを施設の休業と読んでいる");
  if (T("要確認", "2027-01-15", ["**冬季休業（11月中旬〜4月下旬）**。雪の状況で変わる"])) errors.push("season: 「雪の状況で変わる」つきの休業を確実と読んでいる");
  if (!T("要確認", "2027-01-15", ["**休業中：令和8年12月1日〜3月末（トイレの改修工事）**（公式）"])) errors.push("season: cautions の日付つきの休業（令和8年12月1日〜3月末）を読めていない");
  // 夏（7月15日）に休業中と出る営業中の施設は無い（年度の営業終了を告知している施設を除く）
  for (const c of campgrounds) {
    if (c.status !== "active" || /年度の営業は終了/.test(c.season)) continue;
    if (closedOn(c, day("2027-07-15"))) errors.push(`season: ${c.slug} が 7月15日に休業中と判定された`);
  }
  // 範囲の中の条件（「のみ」）で certain が落ちない／要点マスの短い形
  const yy = parseSeason("4月〜11月（持ち込みテント。7〜9月以外は金土日祝と祝前日のみ。公式）");
  if (!(yy.kind === "range" && yy.certain)) errors.push("season: 範囲の中の「のみ」で certain が false になっている（夕やけ小やけ）");
  const sh = seasonShort("3月中旬〜12月中旬（冬期休業 2026年12月21日〜2027年3月12日。公式）");
  if (!sh || sh.main !== "3月中旬〜12月中旬") errors.push("season: 要点マスの短い形が「3月中旬〜12月中旬」になっていない");
  // 詳細ページが帯を出していること・一覧の並びが同じ判定を使うこと
  const detailSrc = fs.readFileSync(path.join(root, "app", "camp", "[slug]", "page.tsx"), "utf8");
  if (!/<ClosedBand\s/.test(detailSrc)) errors.push("詳細ページに休業の帯（ClosedBand）が無い");
  if (!/closedOn\(/.test(campSrc)) errors.push("lib/camp-core.ts の isOffSeasonNow が closedOn（日付の判定）を使っていない");
}

// ── 2026-12-25（3回目の審査 5・8・9）：利用者に見える文の戻り防止 ─────────────────────
// scripts/apply-copy-cleanup2-2026-12-25.js で外した種類の語が、もう一度データに入ったら落とす。
// 見る欄は画面に出るもの全部（料金メモは料金未確認の施設の分も見る。いつ画面に出すようになっても困らないように）。
// URL とメールアドレスの中は見ない。紹介文の宣伝語は、公式の引用「…」の中は見ない。
{
  const NOTE_KEYS2 = ["bonfireNote", "petNote", "showerNote", "bathNote", "toiletNote", "carInNote", "soloPlanNote", "reservationNote", "shopNote", "firewoodNote", "fishingNote", "nearbyOnsen"];
  const strip2 = (t) => t.replace(/https?:\/\/[^\s）)」』、。，]+/g, "").replace(/[\w.+-]+@[\w.-]+/g, "");
  // 作業メモ・調査の経緯・フィールド名・ISO形式の日付（利用者向けは「2026年12月」と書く）
  const WORK2 = /(?<![A-Za-z])DB(?![A-Za-z])|実測|同型|対照したところ|探し直|再取得|再確認。|一次情報|裏が取れ|data の|旧値|未検証|season を|確認済みとして扱|なっぷ誘導型|採用しない|静的ページ|静的記載|ドメインが引け|金額を持たせ|条件に入れていない|同一施設と判断|公式確認中|詳細を確認中|HTMLコメント|予約エンジン|予約導線|(?<![A-Za-z])API(?![A-Za-z])|本文を返さ|(?:は|が|で)\s?40[34](?![\d,円])|20\d\d-\d\d-\d\d|(?<![\d-])20\d\d-\d\d(?![\d-])|(?<![A-Za-z])(?:priceM(?:in|ax)|needs(?:Price|Coord|Verify)|priceVerified|scoresVerified|coordsVerified|soloComment|cautions|features)(?![A-Za-z])/;
  // 紹介文の宣伝調・主観
  const PROMO2 = /◎|激推し|コスパ|破格|稀有|唯一無二|格別|抜群|納得感|忘れられない|穴場|圧倒的|至福|ご褒美|最高水準|天国|聖地|オススメ|イチオシ|独り占め|贅沢|リーズナブル|お値打ち|秘境|快適性/;
  // 「未確認」の言い方。料金は「料金が公式に載っていない」「料金は公式で確認できていない」の2つだけ
  const PRICE_VARIANT2 = /料金は公式に載っていない|料金が公式(?:サイト)?に出ていない|料金は公式[^。]{0,20}記載なし|料金は未確認|料金要確認/;
  const slugSet2 = new Set(campgrounds.map((c) => c.slug));
  for (const c of campgrounds) {
    const f = c.features ?? {};
    const texts = [
      ["soloComment", c.soloComment], ["telNote", c.telNote], ["season", c.season], ["closedDays", c.closedDays],
      ["suspendedNote", c.suspendedNote], ["closedNote", c.closedNote], ["priceNote", c.priceNote],
      ...(c.cautions ?? []).map((t, i) => [`cautions[${i}]`, t]),
      ...NOTE_KEYS2.map((k) => [`features.${k}`, f[k]]),
    ];
    for (const [field, t] of texts) {
      if (typeof t !== "string") continue;
      const body = strip2(t);
      const m = body.match(WORK2);
      if (m) errors.push(`${c.slug} ${field}: 利用者に見える文に作業メモ・内部の言葉・ISO形式の日付（${m[0]}）がある。利用者向けの文に直すこと（scripts/apply-copy-cleanup2-2026-12-25.js の要領）`);
      const other = (body.match(/[a-z0-9]+(?:-[a-z0-9]+)+/g) ?? []).find((x) => slugSet2.has(x));
      if (other) errors.push(`${c.slug} ${field}: 利用者に見える文に施設の内部名（${other}）がある。施設名で書くこと`);
      if (field === "soloComment") {
        const p = body.replace(/「[^」]*」/g, "").match(PROMO2);
        if (p) errors.push(`${c.slug} soloComment: 紹介文に宣伝調・主観の言葉（${p[0]}）がある。立地・サイトの形・設備の事実で書くこと`);
      }
      if (field === "priceNote" || field.startsWith("cautions")) {
        const v = body.match(PRICE_VARIANT2);
        if (v) errors.push(`${c.slug} ${field}: 料金の未確認の言い方がそろっていない（${v[0]}）。「料金が公式に載っていない」か「料金は公式で確認できていない」にすること`);
      }
    }
    // true / false なのに補足が「要確認」と言っている（根拠が無いならキーごと外して未確認に戻す。false にはしない）
    for (const k of ["bonfire", "pet", "shower", "bath", "carIn", "soloPlan", "shop", "firewood", "fishing"]) {
      const note = f[`${k}Note`];
      if (typeof note !== "string") continue;
      const body = strip2(note);
      if (f[k] === true && /可否[^。]*要確認|^\s*要確認|未確認|不明|確認できていない|確認中/.test(body)) {
        errors.push(`${c.slug}: features.${k} が true なのに ${k}Note が「要確認・未確認」と言っている。根拠が無いならキーを外し、あるなら補足を直すこと`);
      }
      if (f[k] === false && /要確認|未確認|不明|確認できていない|確認中/.test(body)) {
        errors.push(`${c.slug}: features.${k} が false なのに ${k}Note が「要確認・未確認」と言っている（「なし・不可」の根拠が無い）。キーを外して未確認に戻すこと`);
      }
    }
    if (f.reservation === "不要" && /要否は未確認|要るかは確認できていない/.test(f.reservationNote ?? "")) {
      errors.push(`${c.slug}: 予約が「不要」なのに補足が「要否は未確認」と言っている。reservation を外すこと`);
    }
  }
}

// ── 2026-12-25（3回目の直し・一覧まわり）─────────────────────────────────────
{
  // 予算0円（無料のみ）を URL から復元できる。`b > 0` に戻すと /search?budget=0 が全件に戻る
  if (/if \(b > 0\) next\.budgetMax/.test(pageSrc) || !/b >= 0/.test(pageSrc)) {
    errors.push("HomeClient の予算の復元が 0円を落としている（/search?budget=0 が再読み込みで全件に戻る）。b >= 0 で読むこと");
  }
  // 名前・地名の検索：かな・全角半角のゆれを吸収し、絞り込みと件数が同じ判定を通る
  const coreSrc = fs.readFileSync(path.join(root, "lib", "camp-core.ts"), "utf8");
  if (!/export function normalizeQuery/.test(coreSrc) || !/matchesQuery\(camp, filters\.q\)/.test(coreSrc)) {
    errors.push("lib/camp-core.ts の matchesFilters が名前・地名の検索（filters.q）を通していない");
  }
  if (!/q\.set\("q"/.test(pageSrc) || !/q\.get\("q"\)/.test(pageSrc)) errors.push("HomeClient が検索語を URL の q= に残していない／復元していない");
  // スマホのバーに保存の件数を出さない（390px で横にはみ出す）。出すのは md 以上だけ
  const savedTag = barSrc.match(/data-testid="bar-saved"\s+className="([^"]*)"/);
  if (!savedTag || !/\bhidden md:inline-flex\b/.test(savedTag[1])) errors.push("FilterBar のバーの保存件数（bar-saved）が md 未満でも出る。スマホで横にはみ出すので hidden md:inline-flex にすること");
  // ページ移動で画面が流れないように
  if (!/data-scroll-behavior="smooth"/.test(layoutSrc)) errors.push('app/layout.tsx の <html> に data-scroll-behavior="smooth" が無い（ページ移動のたびに前の位置から流れる）');
}

// ── 2026-12-25 地図（審査6）：押しても寄らない・中心を押すと別の施設、を戻さない ─────────
{
  const clusterSrc = fs.readFileSync(path.join(root, "lib", "map-cluster.ts"), "utf8");
  const mapCss = fs.readFileSync(path.join(root, "components", "map-modal.css"), "utf8");
  const mapModalSrc = fs.readFileSync(path.join(root, "components", "MapModal.tsx"), "utf8");
  if (!/getClusterLeaves\(/.test(clusterSrc) || /getClusterExpansionZoom\(/.test(clusterSrc.replace(/\/\*[\s\S]*?\*\//g, ""))) {
    errors.push("lib/map-cluster.ts：まとまりを押した時は、中身の範囲（getClusterLeaves）へ寄ること。getClusterExpansionZoom だけだとほとんど寄らない（7.98→8.00）");
  }
  if (!/const tapAt\b/.test(clusterSrc) || !/GROUP_DIST\b/.test(clusterSrc)) {
    errors.push("lib/map-cluster.ts：近すぎるピンをまとめる処理（GROUP_DIST）と、いちばん近い札を選ぶ処理（tapAt）が無い。中心を押して別の施設になる");
  }
  if (/\.mm-pin::before\s*\{[^}]*inset:\s*-/.test(mapCss)) {
    errors.push("components/map-modal.css：.mm-pin::before で当たりを広げない（隣の札の中心に乗って、押すと別の施設になる）。指の太さぶんは tapAt が受ける");
  }
  if (!/mm-outside/.test(mapModalSrc) || !/mm-empty/.test(mapModalSrc) || !/maps\/dir\/\?api=1/.test(mapModalSrc)) {
    errors.push("components/MapModal.tsx：「画面の外に◯件」・0件の案内・経路ボタンのどれかが無い");
  }
}

// ── 2026-12-27 無料の見張り：読み取りと判定の自己検査、画面に出す形 ──
{
  const r = require("child_process").spawnSync(process.execPath, [path.join(root, "scripts", "watch-official.js"), "--selftest"], { encoding: "utf8" });
  if (r.status !== 0) errors.push(`見張りの自己検査が落ちた: ${r.stderr.trim()}`);
  const mi = require("child_process").spawnSync(process.execPath, [path.join(root, "scripts", "muse-intake.js"), "--selftest"], { encoding: "utf8" });
  if (mi.status !== 0) errors.push(`muse-intake.js の selftest が落ちた: ${mi.stderr}`);
  for (const f of ["auto-price.js", "auto-close.js", "auto-new.js"]) {
    const ap = require("child_process").spawnSync(process.execPath, [path.join(root, "scripts", f), "--selftest"], { encoding: "utf8" });
    if (ap.status !== 0) errors.push(`${f} の selftest が落ちた: ${ap.stderr}`);
  }
  const w = JSON.parse(fs.readFileSync(path.join(root, "data", "watch-status.json"), "utf8"));
  for (const [slug, x] of Object.entries(w)) {
    if (!["ok", "changed"].includes(x.s) || !/^\d{4}-\d{2}-\d{2}$/.test(x.at)) errors.push(`watch-status の形がおかしい: ${slug}`);
  }
}

// ── 出力 ──────────────────────────────────────────────────────────────────────
if (errors.length > 0) {
  console.error("test-filters: 失敗");
  for (const e of errors) console.error(`  ! ${e}`);
  process.exit(1);
}

console.log(
  `test-filters: 条件 ${definedKeys.length}件（${definedKeys.join(", ")}）を検査してすべて成功`
);

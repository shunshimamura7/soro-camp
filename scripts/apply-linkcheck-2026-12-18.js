/**
 * 公式・予約リンクの生死確認（2026-12-17 夜）で見つかった4件を直す（2026-12-18）。
 * 確認の記録はプロジェクト資料 claude/リンク確認-2026-12-17.md。
 *
 *   kobitto-asagiri       … 公式トップに「2027年1月10日の宿泊、11日12時のチェックアウトをもって営業終了」。
 *                           それまでは予約できるので active のまま、注意書きの先頭に出す。
 *                           **2027-01-11 以降に closed / closed_business へ移すこと**
 *   folkwood-yatsugatake  … reservationUrl の folkwood.jp がドメインごと引けない（日本の回線の Chrome でも
 *                           ERR_NAME_NOT_RESOLVED）。公式トップが案内する予約先 chillnn に差し替え
 *   doshi-mori-cottage    … 料金ページが 404。公式トップ（/moricote/）は生きていて
 *                           「2026年度の営業は、終了しました」（2026.10.26 更新）。officialUrl をトップに替え、
 *                           営業期間を直し、料金の出典ページが消えたことを priceNote に残す
 *   kawaguchiko-newbridge … 公式（fujigoko.tv/newbridge/）がサブページごと 404。新しい公式は見つからない
 *                           （検索で出るのは walkerplus・mapple・hinata だけ＝門4で不可）。
 *                           掲載の門1を満たさなくなったので unverified にして needsVerify を立てる
 *
 *   node scripts/apply-linkcheck-2026-12-18.js                  # dry run
 *   node scripts/apply-linkcheck-2026-12-18.js --write --force  # 実際に書く
 */
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data', 'campgrounds.json');
const WRITE = process.argv.includes('--write') && process.argv.includes('--force');
const raw = fs.readFileSync(DATA, 'utf8');
const EOL = raw.includes('\r\n') ? '\r\n' : '\n';
const list = JSON.parse(raw);
const serialize = (l) => (JSON.stringify(l, null, 2) + '\n').replace(/\n/g, EOL);

function get(slug, expect) {
  const c = list.find((x) => x.slug === slug);
  if (!c) throw new Error(`${slug} が無い`);
  for (const [k, v] of Object.entries(expect)) {
    if (c[k] !== v) throw new Error(`${slug}.${k} が想定と違う: ${JSON.stringify(c[k])}（想定 ${JSON.stringify(v)}）`);
  }
  return c;
}

// 1. あさぎりキャンプフィールド
{
  const c = get('kobitto-asagiri', { status: 'active', officialUrl: 'https://www.kobitto-asagiri.com/' });
  const note =
    '**2027年1月10日（日）の宿泊・11日12時のチェックアウトで営業終了**と公式が告知（2026-12-18 確認 https://www.kobitto-asagiri.com/ ）。それより後の予約はできない';
  if (!c.cautions.some((s) => s.includes('営業終了'))) c.cautions.unshift(note);
}

// 2. FOLKWOOD VILLAGE 八ヶ岳
{
  const c = get('folkwood-yatsugatake', { reservationUrl: 'https://folkwood.jp/', officialUrl: 'https://folkwood-camp.com/' });
  c.reservationUrl = 'https://folkwood-camp.booking.chillnn.com/ja/';
  c.features.reservationNote =
    '公式が案内する予約先: https://folkwood-camp.booking.chillnn.com/ja/ （2026-12-18 確認。旧 folkwood.jp はドメインが引けなくなっていた）';
}

// 3. 道志森のコテージ
{
  const c = get('doshi-mori-cottage', {
    officialUrl: 'https://doshi-kanko.com/moricote/moricote_ryokin/moricote_ryokin.html',
  });
  c.officialUrl = 'https://doshi-kanko.com/moricote/';
  c.season = '2026年度の営業は終了（公式 2026.10.26 更新 https://doshi-kanko.com/moricote/ ）。来季の営業開始日は未掲載';
  const add =
    ' ／ 2026-12-18：出典の料金ページ（/moricote/moricote_ryokin/）は 404 になった。上の金額は 2026-08-07 に公式で確認したもので、来季の料金は未確認';
  if (!c.priceNote.includes('2026-12-18')) c.priceNote += add;
  const caution = '**2026年度の営業は終了**（公式トップ 2026.10.26 更新）。来季の営業開始日と料金は公式で確認すること';
  if (!c.cautions.some((s) => s.includes('2026年度の営業は終了'))) c.cautions.unshift(caution);
}

// 4. 河口湖ニューブリッヂキャンプ場
{
  const c = get('kawaguchiko-newbridge', { status: 'active', officialUrl: 'https://www.fujigoko.tv/newbridge/' });
  c.status = 'unverified';
  c.needsVerify = true;
  // 出典が消えたので、公式リンクと「公式で確認した料金」の印も外す（金額と内訳は priceNote に記録として残す）
  c.officialUrl = null;
  c.priceVerified = false;
  c.needsPrice = true;
  c.priceMin = 0; // validate の規則：needsPrice なら 0。元の 1,650 円は priceNote に残っている
  c.priceMax = 0;
  if (!c.priceNote.includes('2026-12-18')) {
    c.priceNote += ' ／ 2026-12-18：出典の公式ページが 404 になったため、この金額は確認済みとして扱わない';
  }
  c.needsVerifyNote =
    '2026-12-18：公式 https://www.fujigoko.tv/newbridge/ と料金ページ /newbridge/fee がともに 404。新しい公式サイトを検索したが、出てくるのは walkerplus・mapple・hinata など民間ポータルだけ（門4で不可）。掲載の門1を満たさなくなったので unverified に移した。公式が見つかれば active に戻す';
}

const out = serialize(list);
if (!WRITE) {
  console.log('dry run（--write --force で書く）');
  process.exit(0);
}
fs.writeFileSync(DATA, out);
console.log('書いた');

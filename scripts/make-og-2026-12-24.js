#!/usr/bin/env node
/**
 * OG画像（public/og.png 1200×630）を作る（2026-12-24 再審査9）。
 * 旧版は絵文字のテント・ゴシック・東京なしだった。今のブランド（羅針盤の印＝app/icon.svg、明朝、炭 #0e0d0b）に合わせる。
 *
 * 使い方: node scripts/make-og-2026-12-24.js <Shippori Mincho B1 800 の ttf のパス>
 *   ttf は Google Fonts から取る（https://fonts.googleapis.com/css2?family=Shippori+Mincho+B1:wght@800 を古いUAで開くと ttf の URL が出る）
 * 件数は入れない（すぐ古くなる）。
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const font = process.argv[2];
if (!font || !fs.existsSync(font)) {
  console.error("明朝の ttf のパスを渡してください");
  process.exit(1);
}
const root = path.join(__dirname, "..");
const icon = fs.readFileSync(path.join(root, "app/icon.svg"), "utf8");
const fontUrl = "data:font/ttf;base64," + fs.readFileSync(font).toString("base64");

const html = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>
@font-face { font-family: "M"; src: url(${fontUrl}); font-weight: 800; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; background: #0e0d0b; color: #f5f0e6; font-family: "M", serif; font-weight: 800;
  padding: 88px 96px; display: flex; flex-direction: column; justify-content: space-between; }
.brand { display: flex; align-items: center; gap: 24px; }
.brand svg { width: 88px; height: 88px; }
.name { font-size: 56px; letter-spacing: 0.04em; }
.lead { font-size: 60px; line-height: 1.45; }
.lead em { font-style: normal; color: #e8611f; }
.foot { display: flex; align-items: center; gap: 20px; font-family: "Noto Sans CJK JP", sans-serif; font-weight: 500;
  font-size: 28px; color: #d8cfc0; border-top: 1px solid #3a342c; padding-top: 28px; }
</style></head><body>
<div class="brand">${icon}<span class="name">ソロキャン羅針盤</span></div>
<p class="lead">料金は<em>公式で確かめた</em>、<br>ひとり1泊の総額。</p>
<p class="foot">神奈川・静岡・山梨・千葉・東京 ソロキャンプ場ガイド</p>
</body></html>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.setContent(html);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(root, "public/og.png") });
  await b.close();
  console.log("public/og.png を書き出しました");
})();

/** 一覧まわりの実画面検査（2026-12-25・3回目の直し）。node scripts/<このファイル> http://localhost:3491 <スクショの置き場> */
// g1 の実画面検査（2026-12-25）
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:3491";
const shot = process.argv[3] || "shots"; require("fs").mkdirSync(shot, { recursive: true });
const out = []; let fail = 0;
const ok = (name, pass, detail) => { out.push({ name, pass, detail }); if (!pass) fail++; console.log(`${pass ? "OK " : "NG "} ${name} ${JSON.stringify(detail)}`); };
const slugs = require("../data/campgrounds.json").filter((c) => c.status === "active" && c.type !== "wild").slice(0, 12).map((c) => c.slug);

(async () => {
  const browser = await chromium.launch();
  // 1. バーの横はみ出し
  for (const w of [360, 390, 412]) for (const saved of [0, 3, 12]) for (const url of ["/search", "/search?pref=yamanashi&f=bath,soloSite,firewood,yearRound,bikeOk&budget=5000", "/search?tab=wild"]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true });

    const page = await ctx.newPage();
    await page.goto(base + "/about", { waitUntil: "domcontentloaded" });

    await page.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, ["soro-favs", JSON.stringify(slugs.slice(0, saved))]);
    await page.goto(base + url, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="result-count"]').getBoundingClientRect();
      const badge = document.querySelector('[data-testid="saved-badge"]');
      const name = document.querySelector('[data-testid="site-name"]').getBoundingClientRect();
      const about = document.querySelector('[data-testid="header-about"] span:not(.hidden)');
      const r = document.createRange(); r.selectNodeContents(document.querySelector('[data-testid="header-about"]'));
      const ab = [...document.querySelectorAll('[data-testid="header-about"] span')].map((s) => s.getBoundingClientRect()).find((b) => b.width > 0);
      return { sw: document.documentElement.scrollWidth, iw: innerWidth, countRight: Math.round(c.right), countLeft: Math.round(c.left), count: document.querySelector('[data-testid="result-count"]').textContent, badge: badge ? badge.textContent : null, gap: Math.round(ab.left - name.right) };
    });
    ok(`${w}px 保存${saved}件 ${url.slice(0, 22)} はみ出し0・件数が全部見える`, m.sw === w && m.iw === w && m.countRight <= w - 8 && m.countLeft > 0 && (saved === 0 ? m.badge === null : m.badge.startsWith(String(saved))) && m.gap >= 12, m);
    if (saved === 3 && url.includes("yamanashi")) await page.screenshot({ path: `${shot}/bar-${w}.png` });
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `NG ${fail}` : `すべて合格 ${out.length}`);
  process.exit(fail ? 1 : 0);
})();

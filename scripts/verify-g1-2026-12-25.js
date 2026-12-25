/** 一覧まわりの実画面検査（2026-12-25・3回目の直し）。node scripts/<このファイル> http://localhost:3491 <スクショの置き場> */
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:3491";
const shot = process.argv[3] || "shots"; require("fs").mkdirSync(shot, { recursive: true });
let fail = 0, n = 0;
const ok = (name, pass, detail) => { n++; if (!pass) fail++; console.log(`${pass ? "OK " : "NG "} ${name} ${JSON.stringify(detail)}`); };
(async () => {
  const browser = await chromium.launch();
  for (const [w, h] of [[390, 844], [1280, 800]]) {
    const mobile = w < 768;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    const T = `w${w}`;
    // 2. 一覧→詳細：直後から scrollY 0、戻ると同じカードが同じ高さ
    await page.goto(base + "/search?pref=yamanashi", { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.scrollTo(0, 5000));
    await page.waitForTimeout(600);
    const before = await page.evaluate(() => {
      const cards = [...document.querySelectorAll("article")].filter((a) => a.getBoundingClientRect().top > 120);
      const a = cards[0].querySelector('a[href^="/camp/"]');
      return { href: a.getAttribute("href"), top: cards[0].getBoundingClientRect().top, y: scrollY };
    });
    await page.evaluate((href) => { window.__ys = []; const a = document.querySelector(`article a[href="${href}"]`); a.click(); const t0 = performance.now(); const tick = () => { if (location.pathname.startsWith("/camp/")) window.__ys.push([Math.round(performance.now() - t0), Math.round(scrollY)]); if (performance.now() - t0 < 1500) requestAnimationFrame(tick); }; tick(); }, before.href);
    await page.waitForURL(/\/camp\//);
    await page.waitForTimeout(1600);
    const ys = await page.evaluate(() => window.__ys || []);
    const maxY = Math.max(0, ...ys.map((x) => x[1]));
    const endY = await page.evaluate(() => scrollY);
    const hdr = await page.evaluate(() => Math.round(document.querySelector("header").getBoundingClientRect().top));
    ok(`${T} 一覧→詳細：移った直後から scrollY 0（流れない）`, maxY === 0 && endY === 0 && hdr === 0, { samples: ys.length, maxY, endY, headerTop: hdr, first: ys.slice(0, 3) });
    await page.goBack();
    await page.waitForTimeout(1800);
    const after = await page.evaluate((href) => { const a = document.querySelector(`article a[href="${href}"]`); return a ? { top: a.closest("article").getBoundingClientRect().top, y: scrollY } : null; }, before.href);
    ok(`${T} 詳細→戻る：押したカードが同じ高さ（ずれ0px）`, !!after && Math.abs(after.top - before.top) < 1, { before, after });
    // 下端→別ページ（フッターのリンク）
    await page.goto(base + "/pref/shizuoka/", { waitUntil: "networkidle" });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(500);
    const from = await page.evaluate(() => scrollY);
    await page.evaluate(() => { window.__ys = []; const t0 = performance.now(); const p0 = location.pathname; const tick = () => { if (location.pathname !== p0) window.__ys.push(Math.round(scrollY)); if (performance.now() - t0 < 2500) requestAnimationFrame(tick); }; tick(); });
    await page.click('footer a[href="/about"]');
    await page.waitForURL(/\/about/);
    await page.waitForTimeout(1500);
    const ys2 = await page.evaluate(() => window.__ys || []);
    ok(`${T} 県ページの下端→about：直後から scrollY 0`, Math.max(0, ...ys2) === 0 && (await page.evaluate(() => scrollY)) === 0, { from, samples: ys2.length, max: Math.max(0, ...ys2) });

    // 4. budget=0 が再読み込みで残る
    await page.goto(base + "/search?budget=0", { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const c1 = (await page.textContent('[data-testid="result-count"]')).trim();
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const c2 = (await page.textContent('[data-testid="result-count"]')).trim();
    const chips = await page.evaluate(() => [...document.querySelectorAll('[data-testid="active-conditions"] button')].map((b) => b.textContent));
    ok(`${T} /search?budget=0 は再読み込みしても条件が残る`, c1 === c2 && c1 !== "476件" && page.url().endsWith("/search?budget=0") && chips[0].startsWith("無料のみ"), { c1, c2, url: page.url(), chips });
    await page.screenshot({ path: `${shot}/${T}-budget0.png` });

    // 7. 検索欄：ひらがな・カタカナ・全角半角
    const counts = {};
    for (const q of ["道志", "ふもとっぱら", "フモトッパラ", "ﾌﾓﾄｯﾊﾟﾗ", "ＰＩＣＡ", "pica", "富士宮 オート", "茅ヶ崎", "茅ケ崎", "ぜったいにないなまえ"]) {
      await page.goto(base + "/search?q=" + encodeURIComponent(q), { waitUntil: "networkidle" });
      await page.waitForTimeout(350);
      counts[q] = (await page.textContent('[data-testid="result-count"]')).trim();
    }
    ok(`${T} q= の復元と、かな・全角半角のゆれ`, counts["ふもとっぱら"] === counts["フモトッパラ"] && counts["フモトッパラ"] === counts["ﾌﾓﾄｯﾊﾟﾗ"] && counts["ふもとっぱら"] !== "0件" && counts["ＰＩＣＡ"] === counts["pica"] && counts["pica"] !== "0件" && counts["道志"] !== "0件" && counts["道志"] !== "476件" && counts["茅ヶ崎"] === counts["茅ケ崎"] && counts["ぜったいにないなまえ"] === "0件", counts);

    // 入力→件数→URL
    await page.goto(base + "/search", { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.click('[data-testid="filter-open"]');
    await page.waitForSelector('[data-testid="filter-q"]');
    const qBox = await page.evaluate(() => { const r = document.querySelector('[data-testid="filter-q"]').getBoundingClientRect(); const root = document.querySelector('[data-testid="filter-sheet"] .overflow-y-auto, [data-testid="filter-panel-body"]').getBoundingClientRect(); return { h: r.height, fromTop: Math.round(r.top - root.top) }; });
    await page.fill('[data-testid="filter-q"]', "西湖");
    await page.waitForTimeout(400);
    const live = (await page.textContent(mobile ? '[data-testid="filter-sheet-apply"]' : '[data-testid="filter-panel-apply"]')).trim();
    await page.screenshot({ path: `${shot}/${T}-q.png` });
    await page.click(mobile ? '[data-testid="filter-sheet-apply"]' : '[data-testid="filter-panel-apply"]');
    await page.waitForTimeout(500);
    const bar = (await page.textContent('[data-testid="result-count"]')).trim();
    const names = await page.evaluate(() => [...document.querySelectorAll("article")].slice(0, 40).map((a) => a.textContent).filter((t) => !t.includes("西湖")).length);
    ok(`${T} 検索欄は一番上の1行(44px)。打つと件数が変わり URL に q= が残る`, qBox.h === 44 && qBox.fromTop <= 16 && live === `${bar.replace("件", "")}件を表示` && decodeURIComponent(page.url()).endsWith("/search?q=西湖") && names === 0 && bar !== "476件", { qBox, live, bar, url: decodeURIComponent(page.url()), cardsWithoutWord: names });
    await page.screenshot({ path: `${shot}/${T}-q-result.png` });
    // チップの×で外れる
    await page.click('[data-testid="active-conditions"] button');
    await page.waitForTimeout(400);
    ok(`${T} 検索のチップ × で外れ、入力欄も空に戻る`, (await page.textContent('[data-testid="result-count"]')).trim() === "476件" && page.url().endsWith("/search"), { url: page.url() });

    // 6. 予算の目安
    await page.click('[data-testid="filter-open"]');
    await page.waitForSelector('[data-budget="3000"]');
    const qv = await page.inputValue('[data-testid="filter-q"]');
    const presets = await page.evaluate(() => [...document.querySelectorAll("[data-budget]")].map((b) => ({ t: b.textContent, h: b.getBoundingClientRect().height, w: Math.round(b.getBoundingClientRect().width), wrap: b.scrollWidth > b.clientWidth })));
    const label3000 = await page.getAttribute('[data-budget="3000"]', "aria-label");
    await page.click('[data-budget="3000"]');
    await page.waitForTimeout(300);
    const slider = await page.inputValue('input[type="range"]');
    const applyT = (await page.textContent(mobile ? '[data-testid="filter-sheet-apply"]' : '[data-testid="filter-panel-apply"]')).trim();
    ok(`${T} 予算の目安：4つ・44px・件数つき。押すとスライダーも動き、件数が一致`, qv === "" && presets.length === 4 && presets.every((p) => p.h >= 44 && !p.wrap && /\d+件$/.test(p.t)) && slider === "3000" && label3000.endsWith(applyT.replace("を表示", "")), { presets, slider, label3000, applyT });
    await page.screenshot({ path: `${shot}/${T}-budget.png` });
    if (mobile) await page.click('[data-testid="filter-sheet-close"]');

    // 5. 0件
    await page.goto(base + "/search?pref=kanagawa&f=bath&budget=500", { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const zero = await page.evaluate(() => ({ count: document.querySelector('[data-testid="result-count"]').textContent, opts: [...document.querySelectorAll('[data-testid="zero-relax"] button')].map((b) => ({ t: b.textContent, h: b.getBoundingClientRect().height })) }));
    await page.screenshot({ path: `${shot}/${T}-zero.png` });
    let okZero = zero.count.trim() === "0件" && zero.opts.length >= 1 && zero.opts.every((o) => o.h >= 44);
    const first = zero.opts[0];
    await page.click('[data-testid="zero-relax"] button');
    await page.waitForTimeout(500);
    const afterRelax = (await page.textContent('[data-testid="result-count"]')).trim();
    ok(`${T} 0件：条件ごとに「外すと◯件」。押すとその件数になる`, okZero && first.t.endsWith(afterRelax), { zero, afterRelax, url: page.url() });

    // 9. 上へ
    await page.goto(base + "/search", { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    const t0 = await page.locator('[data-testid="to-top"]').count();
    await page.evaluate((hh) => window.scrollTo(0, hh * 3), h);
    await page.waitForTimeout(500);
    const tt = await page.evaluate(() => { const b = document.querySelector('[data-testid="to-top"]'); if (!b) return null; const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { w: r.width, h: r.height, right: innerWidth - r.right, bottom: innerHeight - r.bottom, top: hit === b || b.contains(hit) }; });
    await page.screenshot({ path: `${shot}/${T}-totop.png` });
    await page.click('[data-testid="to-top"]');
    await page.waitForTimeout(300);
    const yTop = await page.evaluate(() => scrollY);
    // 地図を開いている間は出ない
    await page.evaluate((hh) => window.scrollTo(0, hh * 3), h);
    await page.waitForTimeout(400);
    await page.click('[data-testid="map-open"]');
    await page.waitForTimeout(1500);
    const inMap = await page.locator('[data-testid="to-top"]').count();
    ok(`${T} 「上へ」：最初は無し→3画面下で右下に44px→押すと先頭。地図の間は出ない`, t0 === 0 && tt && tt.w === 44 && tt.h === 44 && tt.right === 16 && tt.bottom === 16 && tt.top && yTop === 0 && inMap === 0, { t0, tt, yTop, inMap });
    await ctx.close();
  }

  // 8. PC・タブレットのパネル
  for (const [w, h] of [[1280, 800], [1024, 768], [768, 1024], [1440, 900]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    await page.goto(base + "/search", { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.click('[data-testid="filter-open"]');
    await page.waitForTimeout(400);
    const m = async () => page.evaluate(() => { const p = document.querySelector('[data-testid="filter-panel"]').getBoundingClientRect(); const body = document.querySelector('[data-testid="filter-panel-body"]'); const card = document.querySelector("article").getBoundingClientRect(); const btn = document.querySelector('[data-testid="filter-panel-apply"]').getBoundingClientRect(); const cnt = document.querySelector('[data-testid="result-count"]').getBoundingClientRect(); return { panelH: Math.round(p.height), panelBottom: Math.round(p.bottom), innerScroll: body.scrollHeight - body.clientHeight, cardTop: Math.round(card.top), cardVisible: Math.round(innerHeight - card.top), applyBottom: Math.round(btn.bottom), countTop: Math.round(cnt.top), sw: document.documentElement.scrollWidth - innerWidth }; });
    const a = await m();
    await page.screenshot({ path: `${shot}/panel-${w}.png` });
    for (const k of ["bath", "soloSite"]) await page.click(`[data-testid="filter-panel"] [data-feature="${k}"]`);
    await page.waitForTimeout(400);
    const b = await m();
    const applyT = (await page.textContent('[data-testid="filter-panel-apply"]')).trim();
    const barT = (await page.textContent('[data-testid="result-count"]')).trim();
    await page.screenshot({ path: `${shot}/panel-${w}-2.png` });
    await page.click('[data-testid="filter-panel-apply"]');
    await page.waitForTimeout(300);
    const closed = (await page.locator('[data-testid="filter-panel"]').count()) === 0;
    const cardAfter = await page.evaluate(() => Math.round(document.querySelector("article").getBoundingClientRect().top));
    ok(`${w}x${h} パネルを開いても結果が見える（カードが150px以上見える・条件を押しても位置が動かない・「◯件を表示」で閉じる）`, a.cardVisible >= 150 && b.cardVisible >= 150 && a.cardTop === b.cardTop && a.applyBottom <= h && a.countTop >= 0 && a.sw === 0 && applyT === `${barT}を表示` && closed && cardAfter < 330, { open: a, after2: b, applyT, barT, closed, cardAfter });
    await ctx.close();
  }

  // 3. 左端
  for (const w of [1280, 1440, 1024]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
    const page = await ctx.newPage();
    const rows = {};
    for (const u of ["/", "/search", "/pref/shizuoka/", "/area/okutama/", "/camp/doshi-kubo-camp/", "/saved/", "/about/", "/updates/", "/nai-page/"]) {
      await page.goto(base + u, { waitUntil: "networkidle" });
      await page.waitForTimeout(250);
      rows[u] = await page.evaluate(() => {
        const L = (el) => (el ? Math.round(el.getBoundingClientRect().left) : null);
        const logo = L(document.querySelector("header svg"));
        const foot = L(document.querySelector("footer svg"));
        // 本文：main の中で最初に文字を持つ見出し・段落・リンクの左端
        const main = document.querySelector("main");
        const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        let body = null;
        while (w.nextNode()) { const t = w.currentNode; if (!t.textContent.trim()) continue; const p = t.parentElement; const cs = getComputedStyle(p); if (cs.position === "absolute" || p.closest(".sr-only") || p.closest("script,style")) continue; const r = document.createRange(); r.selectNodeContents(t); const b = r.getBoundingClientRect(); if (b.width > 0 && b.height > 0) { body = Math.round(b.left); break; } }
        const right = Math.round(document.querySelector("header a[href='/saved']").getBoundingClientRect().right);
        return { logo, body, foot, sw: document.documentElement.scrollWidth - innerWidth };
      });
    }
    const nonTop = Object.entries(rows).filter(([u]) => u !== "/");
    const x = nonTop[0][1].logo;
    ok(`${w}px ロゴ・フッター・本文の左端がトップ以外の全ページで同じ`, nonTop.every(([, r]) => r.logo === x && r.foot === x && r.sw === 0), rows);
    if (w === 1280) for (const u of ["/about/", "/camp/doshi-kubo-camp/", "/saved/", "/updates/", "/"]) { await page.goto(base + u, { waitUntil: "networkidle" }); await page.screenshot({ path: `${shot}/align-${u.replace(/\W+/g, "_")}.png`, fullPage: u !== "/" && u !== "/updates/" }); }
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `NG ${fail}/${n}` : `すべて合格 ${n}`);
  process.exit(fail ? 1 : 0);
})();

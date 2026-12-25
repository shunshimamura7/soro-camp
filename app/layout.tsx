import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { SITE_URL } from "@/lib/site";
import { evidenceBackedCampgrounds, filterByType, latestVerifiedDate } from "@/lib/camp";
import { AREAS, areaKey } from "@/lib/areas";
import { prefFull } from "@/lib/prefs";
import HeaderWidth, { FooterWidth } from "@/components/HeaderWidth";
import SavedBadge from "@/components/SavedBadge";
import Icon from "@/components/Icon";


const SITE_NAME = "ソロキャン羅針盤";
/** フッターのリンク（炭の文字・薄い下線。行の高さ44px） */
const FOOT_LINK = "inline-flex items-center min-h-[44px] text-[14px] text-[#1c1915] underline underline-offset-4 decoration-[#c9bca5] hover:decoration-[#1c1915] transition-colors";
const FOOTER_PREFS: [string, string][] = [["kanagawa", "神奈川県"], ["shizuoka", "静岡県"], ["yamanashi", "山梨県"], ["chiba", "千葉県"], ["tokyo", "東京都"]];
/**
 * フッターのエリア（キャンプ場の多い順に9つ）。エリアページは5件以上の所だけ作る（app/area/[area]）ので、同じ数え方で5件以上に限る
 */
const footerAreas = (() => {
  const camps = filterByType(evidenceBackedCampgrounds, "campground");
  return AREAS.map((a) => ({ ...a, n: camps.filter((c) => c.prefecture === a.pref && areaKey(c.area) === a.name).length }))
    .filter((a) => a.n >= 5)
    .sort((x, y) => y.n - x.n)
    .slice(0, 9);
})();
/** 見出しの明朝。太さは 800 だけ（font-extrabold）。display=swap で、届くまで描画を止めない */
const MINCHO_CSS = "https://fonts.googleapis.com/css2?family=Shippori+Mincho+B1:wght@800&display=swap";
const SITE_DESCRIPTION =
  "神奈川・静岡・山梨・千葉・東京のソロキャンプ場ガイド。料金と設備は各施設の公式サイトで裏取りしたものだけを掲載し、料金はソロ1名1泊の総額で表示。予算・風呂・ペット可・売店などで絞り込めます。";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} | ソロキャンプ場ガイド 神奈川・静岡・山梨・千葉・東京`,
    template: `%s | ${SITE_NAME}`,
  },
    description: SITE_DESCRIPTION,
  /*
    canonical は各ページで自分のURLを指定する（2026-11-05）。
    ここで SITE_URL を指定していたため、全詳細ページの canonical がトップを指していた（審査員8）。
  */
  openGraph: {

    type: "website",
    locale: "ja_JP",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: `${SITE_NAME} | ソロキャンプ場ガイド`,
    description: SITE_DESCRIPTION,
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "ソロキャン羅針盤" }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} | ソロキャンプ場ガイド`,
    description: SITE_DESCRIPTION,
    images: ["/og.png"],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const lastVerified = latestVerifiedDate();
  return (
    /*
      data-scroll-behavior="smooth"（2026-12-25 審査7・1）：globals.css の html { scroll-behavior: smooth } のせいで、
      ページを移るたびに前のスクロール位置から約1秒かけて流れ、57px（ヘッダーの高さ）で止まってサイト名が隠れていた。
      この属性があると Next がページ移動の間だけ smooth を切り、移った直後から一番上になる（ページ内リンクの smooth は残る）
    */
    <html lang="ja" data-scroll-behavior="smooth">
      <head>
        {/*
          フォント（2026-12-24）。本文のゴシックは端末のフォント（globals.css の body）で、外から読み込まない。
          見出しの明朝（Shippori Mincho B1 の 800 だけ）は、描画を止めない形で後から読み込む：
          media="print" で取りに行かせ（描画を待たない）、届いたら all に切り替える。font-display は swap
          （届くまでは端末の明朝で出し、届いたら差し替える）。JS が動かない時は noscript の link で読む。
          経緯：2026-12-17 のデザインEで Noto Sans JP と明朝を Google Fonts の CSS で読み込んだら、
          その CSS が描画を止め、模擬4Gでトップの最初の表示が 4.7秒になっていた（審査10）
        */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link id="mincho-css" rel="stylesheet" href={MINCHO_CSS} media="print" />
        <script dangerouslySetInnerHTML={{ __html: "(function(){var l=document.getElementById('mincho-css');if(!l)return;function a(){l.media='all'}if(l.sheet)a();else l.addEventListener('load',a)})();" }} />
        <noscript><link rel="stylesheet" href={MINCHO_CSS} /></noscript>
      </head>
      <body className="bg-[#f5f0e6] text-[#1c1915] min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:rounded-lg focus:bg-[#0e0d0b] focus:px-4 focus:py-3 focus:text-white"
        >
          本文へスキップ
        </a>
        {/*
          ヘッダー（2026-12-24 リニューアル見本 Main.dc.html）。羅針盤の線アイコン＋明朝19pxのサイト名、右に「このサイトについて」と保存。
          左右の余白と幅は、ページごとの本文にそろえる（components/HeaderWidth.tsx。2026-12-24）
        */}
        {/* ヘッダーとフッターのリンクは先読みしない。トップ・一覧は全施設のデータ（約120KB）を持つので、どのページでも先読みで重くなっていた（2026-12-24 再審査10） */}
        <header className="border-b border-[#e2d9c8] bg-[#f5f0e6] pt-[env(safe-area-inset-top)]">
          <HeaderWidth>
            {/*
              380px 未満（360px の端末）ではサイト名を 16px・印との間を 6px に詰める（2026-12-25 審査3・7）。
              19px のままだとサイト名が「サイトについて」に 2px 重なり、「羅針盤サイトについて」と一続きに読めた。文字サイズは決まりの 16 / 12 を使う
            */}
            <Link prefetch={false} href="/" className="flex items-center gap-2 max-[379px]:gap-1.5 min-h-[44px] min-w-0 flex-1 text-[#1c1915] hover:text-[#a8400c] transition-colors">
              <Icon name="compass" size={20} strokeWidth={1.8} className="shrink-0 text-[#e8611f]" />
              <span data-testid="site-name" className="font-mincho text-[19px] max-[379px]:text-[16px] leading-[1.4] whitespace-nowrap">ソロキャン羅針盤</span>
            </Link>
            <Link prefetch={false}
              href="/about"
              data-testid="header-about"
              className="shrink-0 inline-flex max-[339px]:hidden items-center min-h-[44px] px-2 max-[379px]:px-1 text-[14px] font-bold text-[#1c1915] underline underline-offset-4 decoration-[#c9bca5] hover:decoration-[#1c1915] transition-colors"
            >
              {/* 390px で1行に収めるため、スマホは短く */}
              <span className="sm:hidden">サイトについて</span>
              <span className="hidden sm:inline">このサイトについて</span>
            </Link>
            <Link prefetch={false} href="/saved" aria-label="保存したキャンプ場" className="relative shrink-0 inline-flex items-center justify-center w-11 h-11 -mr-2 text-[#1c1915] hover:text-[#a8400c]">
              <Icon name="bookmark" size={20} strokeWidth={1.6} />
              {/* 保存した件数（1件以上のときだけ）。スマホの一覧バーには出さず、ここに出す */}
              <SavedBadge />
            </Link>
          </HeaderWidth>
        </header>

        <main id="main" tabIndex={-1} className="focus:outline-none">{children}</main>

        {/*
          フッター（2026-12-24 再審査2・9）。橙の下線リンクを7本並べていたのをやめ、印とサイト名の下に
          「都県から探す」「エリアから探す」「このサイト」の3列（スマホは2列）。文字は炭と補足色、リンクは薄い下線で分かる程度。
          県別・エリアページへの静的リンクはクローラの入口も兼ねる（審査員8）
        */}
        <footer className="border-t border-[#e2d9c8] mt-12 md:mt-[72px] pt-10 pb-[calc(40px+env(safe-area-inset-bottom))] text-[#1c1915]">
          <FooterWidth>
            <div className="flex items-center gap-2">
              <Icon name="compass" size={20} strokeWidth={1.8} className="shrink-0 text-[#e8611f]" />
              <p className="m-0 font-mincho text-[19px] leading-[1.4]">ソロキャン羅針盤</p>
            </div>
            <p className="m-0 mt-2 text-[14px] leading-[1.7] text-[#5e5246]">料金と設備は、各施設の公式サイトで確かめたものだけを載せています。</p>
            <div className="mt-8 grid grid-cols-2 md:grid-cols-[1fr_2fr_1fr] gap-x-6 gap-y-8">
              <nav aria-labelledby="ft-pref">
                <h2 id="ft-pref" className="m-0 mb-1 text-[12px] font-bold text-[#5e5246]">都県から探す</h2>
                <ul className="m-0 p-0 list-none">
                  {FOOTER_PREFS.map(([slug, name]) => (
                    <li key={slug}><Link prefetch={false} href={`/pref/${slug}`} className={FOOT_LINK}>{name}</Link></li>
                  ))}
                </ul>
              </nav>
              <nav aria-labelledby="ft-site" className="md:order-last">
                <h2 id="ft-site" className="m-0 mb-1 text-[12px] font-bold text-[#5e5246]">このサイト</h2>
                <ul className="m-0 p-0 list-none">
                  <li><Link prefetch={false} href="/search" className={FOOT_LINK}>条件で探す</Link></li>
                  <li><Link prefetch={false} href="/updates" className={FOOT_LINK}>最近確認した施設</Link></li>
                  <li><Link prefetch={false} href="/saved" className={FOOT_LINK}>保存したキャンプ場</Link></li>
                  <li><Link prefetch={false} href="/about" className={FOOT_LINK}>このサイトについて</Link></li>
                </ul>
              </nav>
              <nav aria-labelledby="ft-area" className="col-span-2 md:col-span-1">
                <h2 id="ft-area" className="m-0 mb-1 text-[12px] font-bold text-[#5e5246]">エリアから探す</h2>
                <ul className="m-0 p-0 list-none grid grid-cols-2 sm:grid-cols-3 gap-x-6">
                  {footerAreas.map((a) => (
                    <li key={a.slug}><Link prefetch={false} href={`/area/${a.slug}`} className={FOOT_LINK}>{a.name}<span className="ml-1 text-[12px] text-[#5e5246]">{prefFull(a.pref)}</span></Link></li>
                  ))}
                </ul>
              </nav>
            </div>
            <div className="mt-8 pt-4 border-t border-[#e2d9c8] text-[12px] leading-[1.7] text-[#5e5246]">
              <p className="m-0">情報の正確性に努めていますが、出かける前に各キャンプ場の公式サイトで確かめてください。</p>
              {/* データの lastVerified の最大値。固定で書くと更新時に直し忘れる */}
              {lastVerified && <p className="m-0">データの最終更新 {lastVerified}（施設ごとの確認日は各詳細ページ）</p>}
              <p className="m-0">© 2026 ソロキャン羅針盤</p>
            </div>
          </FooterWidth>
        </footer>

        {/*
          期間限定制限バッジの書き換え。静的HTMLは常に「要確認」で出しておき、
          閲覧時のローカル日付で制限中かどうかを判定させる。
          読み込めなくても要確認表示が残るだけなので defer で足りる。
        */}
        <p id="fav-status" role="status" className="sr-only" />
        <script src="/restrictions.js" defer />
      </body>
    </html>
  );
}

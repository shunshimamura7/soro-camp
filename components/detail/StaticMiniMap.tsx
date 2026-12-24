import { BASEMAP_TILES } from "@/lib/map-style";
import Icon from "@/components/Icon";

/**
 * 詳細ページの「場所」に出す小さな地図（2026-12-24 リニューアル）。
 *
 * MapLibre を詳細ページごとに読み込むと 1ページ数百KBの JS が増えるので、
 * 背景タイル（lib/map-style.ts の地理院 淡色地図。CARTO は使わない）を
 * <img> で 5×3 枚並べた**静的な1枚の地図**にする。ピンは中央に固定。
 * 押すと Google マップで開く（地図の操作はそちらに任せる）。
 *
 * 座標が使えない施設（hasUsableCoord が false）には呼ばないこと。
 */
const Z = 14;
const TILE = 256;

function tileUrl(x: number, y: number): string {
  return BASEMAP_TILES[0].replace("{z}", String(Z)).replace("{x}", String(x)).replace("{y}", String(y));
}

export default function StaticMiniMap({
  lat,
  lng,
  name,
  href,
  height = 200,
}: {
  lat: number;
  lng: number;
  name: string;
  href: string;
  height?: number;
}) {
  const n = 2 ** Z;
  const rad = (lat * Math.PI) / 180;
  const px = ((lng + 180) / 360) * n * TILE;
  const py = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n * TILE;
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  const tiles: { x: number; y: number; left: number; top: number }[] = [];
  for (let j = -1; j <= 1; j++) {
    for (let i = -2; i <= 2; i++) {
      const x = tx + i;
      const y = ty + j;
      tiles.push({ x, y, left: Math.round(x * TILE - px), top: Math.round(y * TILE - py) });
    }
  }

  return (
    <div className="relative">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="relative block overflow-hidden rounded-[4px] border border-[#e2d9c8] bg-[#efe7d9]"
        style={{ height }}
        aria-label={`${name}の位置をGoogleマップで開く（新しいタブ）`}
      >
        {tiles.map((t) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${t.x}-${t.y}`}
            src={tileUrl(t.x, t.y)}
            alt=""
            width={TILE}
            height={TILE}
            loading="lazy"
            decoding="async"
            className="absolute max-w-none select-none"
            style={{ left: `calc(50% + ${t.left}px)`, top: `calc(50% + ${t.top}px)`, width: TILE, height: TILE }}
          />
        ))}
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 block h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[#e8611f]"
        />
        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#fffdf8] border border-[#e2d9c8] px-3 h-8 text-[12px] font-bold text-[#1c1915]">
          Googleマップで開く
          <Icon name="external" size={16} />
        </span>
      </a>
      <p className="mt-1 text-right text-[12px] text-[#5e5246]">
        背景：
        <a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener noreferrer" className="underline hover:no-underline text-[#5e5246]">
          地理院タイル
        </a>
      </p>
    </div>
  );
}

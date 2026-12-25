/**
 * ボタンの見た目（2026-12-24 再審査2「同じ『キャンプ場を探す』が404では橙、保存では墨」）。
 * 2026-12-25 審査2：角丸が 8px と全丸で割れていたので、**全丸（pill）にそろえる**（design.md「ボタンとチップは丸」。
 * 一覧の「地図で見る」と同じ形）。高さは 48px（小は 44px）。
 *
 * 役割：
 * - 主（BTN_PRIMARY）＝ember 地＋炭文字。公式サイト・予約ページへ出る操作と、空の画面の最初の一歩
 * - 暗（BTN_DARK）＝炭地＋白文字。サイト内の主な操作（絞り込む・さらに表示 など）
 * - 副（BTN_SECONDARY）＝透明地＋1px 炭の枠。その隣に置く操作（地図で見る・URLをコピー など）
 */
const BASE = "inline-flex items-center justify-center rounded-full font-bold transition-colors";
const LG = "gap-2 min-h-[48px] px-6 text-[16px]";
const SM = "gap-1.5 min-h-[44px] px-4 text-[14px]";
const PRIMARY = "bg-[#e8611f] text-[#1c1915] hover:brightness-95";
const DARK = "bg-[#1c1915] text-white hover:bg-[#3d342b]";
const SECONDARY = "border border-[#1c1915] bg-transparent text-[#1c1915] hover:bg-[#efe7d9]";

export const BTN_PRIMARY = `${BASE} ${LG} ${PRIMARY}`;
export const BTN_SECONDARY = `${BASE} ${LG} ${SECONDARY}`;
export const BTN_DARK = `${BASE} ${LG} ${DARK}`;
/** 小さいボタン（高さ44px・14px） */
export const BTN_SECONDARY_SM = `${BASE} ${SM} ${SECONDARY}`;
export const BTN_DARK_SM = `${BASE} ${SM} ${DARK}`;

/** 行き先を並べる丸い札（エリア・ほかの都県）。高さ44px・薄い枠。件数は中に小さく添える */
export const CHIP_LINK =
  "inline-flex shrink-0 items-center gap-1.5 min-h-[44px] px-4 rounded-full border border-[#e2d9c8] bg-[#fffdf8] text-[14px] font-bold text-[#1c1915] whitespace-nowrap hover:border-[#1c1915] transition-colors";

/** 文字だけのリンク・ボタン（高さ44px）。カードの下の「公式サイト」「保存から外す」など */
export const LINK_TEXT =
  "inline-flex items-center gap-1 min-h-[44px] text-[14px] font-bold text-[#a8400c] underline decoration-[#d8c3ad] underline-offset-4 hover:no-underline";
export const LINK_TEXT_MUTED =
  "inline-flex items-center gap-1 min-h-[44px] text-[14px] font-bold text-[#5e5246] underline decoration-[#d8c3ad] underline-offset-4 hover:text-[#1c1915]";

/** 一覧のカードの並び（1列 → 2列 → 3列・間16px）。/search と同じ */
export const CARD_GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3";

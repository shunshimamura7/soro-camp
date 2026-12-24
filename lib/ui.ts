/**
 * ボタンの見た目（2026-12-24 再審査2「同じ『キャンプ場を探す』が404では橙、保存では墨」）。
 * 主＝ember 地＋炭文字、副＝透明地＋1px 炭の枠。角丸は8px（丸ピルは条件のチップだけ）。高さ48px
 */
export const BTN_PRIMARY =
  "inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-[8px] bg-[#e8611f] text-[#1c1915] text-[16px] font-bold hover:brightness-95 transition-colors";
export const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-[8px] border border-[#1c1915] bg-transparent text-[#1c1915] text-[16px] font-bold hover:bg-[#efe7d9] transition-colors";
/** 小さい副ボタン（高さ44px・14px）。保存ページの「共有」など */
export const BTN_SECONDARY_SM =
  "inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-[8px] border border-[#1c1915] bg-transparent text-[#1c1915] text-[14px] font-bold hover:bg-[#efe7d9] transition-colors";

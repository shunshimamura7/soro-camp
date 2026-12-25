"use client";
/**
 * ヘッダーのしおりに重ねる、保存した件数の印（2026-12-25 審査1・2・3）。
 * スマホでは一覧のバーに「しおりN」を出すと横にはみ出すので、件数はここに出す。0件のときは何も出さない
 */
import { useFavorites } from "@/components/FavoriteButton";

export default function SavedBadge() {
  const n = useFavorites().length;
  if (n === 0) return null;
  return (
    <span
      data-testid="saved-badge"
      className="absolute top-[3px] right-0 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#e8611f] text-[#1c1915] text-[12px] leading-none font-bold tabular-nums"
    >
      {n > 99 ? "99+" : n}
      <span className="sr-only">件を保存中</span>
    </span>
  );
}

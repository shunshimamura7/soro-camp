/**
 * 線のアイコン1系統（2026-12-24 リニューアル・審査員2）。絵文字の代わりに使う。
 *
 * - 24px グリッド・線幅 1.6〜1.8・色は currentColor（文字色に合わせる）。
 * - 大きさは 16 / 20 の2つだけ（size で渡す）。
 * - 飾りなので aria-hidden。意味を持たせる時は label を渡す（role="img" と aria-label が付く）。
 * - 設備や絞り込みの項目名は「文字だけ」が基本。アイコンは地図・検索・保存・外部リンク・警告など操作と注意に限る。
 */
import type { ReactElement, SVGProps } from "react";

export type IconName =
  | "search"
  | "map"
  | "pin"
  | "bookmark"
  | "bookmarkFilled"
  | "external"
  | "warning"
  | "close"
  | "back"
  | "chevronDown"
  | "chevronRight"
  | "filter"
  | "check"
  | "phone"
  | "calendar"
  | "compass"
  | "moon"
  | "sun"
  | "list"
  | "locate"
  | "share";

const PATHS: Record<IconName, ReactElement> = {
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  map: (
    <>
      <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z" />
      <path d="M9 4v14M15 6v14" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z" />
      <circle cx="12" cy="9" r="2.5" />
    </>
  ),
  bookmark: <path d="M6 3h12v18l-6-4-6 4z" />,
  bookmarkFilled: <path d="M6 3h12v18l-6-4-6 4z" fill="currentColor" />,
  external: <path d="M7 17 17 7M9 7h8v8" />,
  warning: (
    <>
      <path d="M12 3 2 20h20z" />
      <path d="M12 10v4M12 17v.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  back: <path d="M15 5 8 12l7 7" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z" />,
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="1.5" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5 13 13l-4.5 2.5L11 11z" fill="currentColor" stroke="none" />
    </>
  ),
  moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.5M4 12h.5M4 18h.5" />,
  locate: (
    <>
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5" />
    </>
  ),
  share: (
    <>
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" />
      <path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" />
    </>
  ),
};

type Props = Omit<SVGProps<SVGSVGElement>, "children"> & {
  name: IconName;
  size?: 16 | 20;
  /** 意味を持つアイコンだけに渡す（読み上げ用）。渡さなければ飾り扱い */
  label?: string;
  strokeWidth?: number;
};

export default function Icon({ name, size = 20, label, strokeWidth = 1.7, className, ...rest }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}

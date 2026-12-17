import type { Metadata } from "next";
import { activeCampgrounds } from "@/lib/camp";
import { toLite } from "@/lib/lite";
import SavedClient from "@/components/SavedClient";

export const metadata: Metadata = {
  title: "保存したキャンプ場",
  description: "保存したキャンプ場を一覧で見て、料金・チェックイン・風呂・トイレ・直火・バイクなどで比べる。",
  alternates: { canonical: "/saved" },
  robots: { index: false, follow: true },
  openGraph: { title: "保存したキャンプ場 — ソロキャン羅針盤", description: "料金・チェックイン・風呂・トイレ・直火・バイクを横に並べて比べる。", url: "/saved", images: ["/og.png"] },
};

export default function SavedPage() {
  return <SavedClient camps={activeCampgrounds.map(toLite)} />;
}

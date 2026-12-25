"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { Campground } from "@/lib/types";
import Icon from "@/components/Icon";
import { BTN_SECONDARY_SM } from "@/lib/ui";

const MapModal = dynamic(() => import("@/components/MapModal"), { ssr: false });

/**
 * 県・エリアページの「地図で見る」（2026-12-25）。そのページの施設だけをピンで出す。
 * 地図の部品は押したときに読み込む（押さなければ読み込まない）
 */
export default function ListMapButton({ camps, label }: { camps: Campground[]; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={BTN_SECONDARY_SM}>
        <Icon name="map" size={16} />地図で見る
      </button>
      {open && <MapModal camps={camps} onClose={() => setOpen(false)} label={label} />}
    </>
  );
}

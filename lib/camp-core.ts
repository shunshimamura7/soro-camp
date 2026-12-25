import type { Campground } from "./types";
import { closedOn } from "./season";

/**
 * データ（data/campgrounds.json）を読まない判定・絞り込み・並べ替え（2026-11-05 分離）。
 *
 * 画面側（"use client"）がこのファイルだけを読めば、データ全体（1.17MB）が
 * ブラウザ向けの JS に入らない。データを読むのは lib/camp.ts（サーバー側）だけにする。
 */


/**
 * 公式・自治体・予約など、利用者が確認できる根拠URLがレコードにあるか。
 * URLがないことは誤りの証明ではないが、通常のおすすめ表示で強く推さないために分ける。
 */
export function hasEvidenceUrl(camp: Campground): boolean {
  if (camp.officialUrl || camp.reservationUrl) return true;
  if (camp.source?.some((s) => /https?:\/\//.test(s))) return true;
  return camp.cautions?.some((s) => /https?:\/\//.test(s)) ?? false;
}

/**
 * 野営地は「自治体・管理者が黙認しているだけ」の場所を含むか。
 *
 * 野営地の cautions には、調査の結果その場所が公認されていないと分かったものに
 * その旨を書いてある。**表示側でこの区別を落とすと、公認された無料開放地と
 * 黙認されているだけの河川敷が同じ顔で並ぶ。**利用者が負う責任が違うので必ず出す。
 *
 * 判定を1か所に集約しているのは、カード・詳細・地図で文言や条件がずれないようにするため。
 * 将来 `wildStatus` のようなフィールドを持たせたら、この関数だけ差し替えればよい。
 */
export function isToleratedWildSite(camp: Campground): boolean {
  if (camp.type !== "wild") return false;
  /**
   * `wildStatus` だけを見る。
   *
   * 2026-08-29 まではここで `cautions` の文字列（「黙認」など）を正規表現で見ていた。
   * **文言を書き換えると「公認なし」の表示が静かに消え**、公認された無料開放地と
   * 黙認の河川敷が同じ顔で並んでいた。フィールドに移して固定し、
   * 全野営地に付け終わったので文字列判定は削除した。
   *
   * 付け忘れは `validate-data.js` が「野営地なのに wildStatus が無い」でビルドを止める。
   */
  return camp.wildStatus !== "公認";
}

/**
 * 既定の一覧・地図に出してよいか。
 *
 * ★ **野営地に施設公式URLを求めない。**
 *
 * 野営地は管理者不在の河川敷・海岸・市の無料開放地で、**そもそも公式サイトが存在しない**。
 * URLの有無だけで判定していたため、野営地11件のうち9件が既定表示から落ちていた。
 * 「根拠が無い」のではなく「根拠がURLの形をしていない」だけだった。
 *
 * 代わりに野営地には次を求める。どちらも欠けていると、行き先も注意点も示せない。
 *
 * 1. **場所が特定できていること**（`hasUsableCoord`）。野営地は住所が字までしか無いことが多く、
 *    座標が無いと現地にたどり着けない
 * 2. **現地の制約が3つ以上書かれていること**（`cautions`）。直火の可否・増水・トイレの有無・
 *    ゴミの扱いは、管理者がいない以上こちらが書かなければ誰も伝えない
 *
 * キャンプ場（`type` 未指定を含む）はこれまでどおりURLで判定する。料金と営業状態を
 * 確かめる先が必ず存在するため。
 */
export function hasEvidence(camp: Campground): boolean {
  if (camp.type === "wild") {
    /**
     * 裏付けが取れていない野営地を既定のおすすめに混ぜない。
     * 根拠URLのないキャンプ場を既定表示から外しているのと同じ扱いで、
     * 削除ではなく表示の分離。調べがついたら戻る。
     */
    if (camp.wildStatus === "不明") return false;
    return hasUsableCoord(camp) && (camp.cautions?.length ?? 0) >= 3;
  }
  return hasEvidenceUrl(camp);
}


/** 未指定も「未評価」と扱う。置き値の5軸スコアをランキングに使わない。 */
export function hasVerifiedScores(camp: Campground): boolean {
  return camp.scoresVerified === true;
}

/**
 * 地図・座標リンク・構造化データに座標を出してよいか。
 *
 * **地図まわりの「座標を出すか」の判定は、必ずこの1か所を通すこと。**
 * 以前は各所に `c.lat !== 0 && c.lng !== 0` が直書きされていて、
 * 条件を足すと**直し漏れた箇所だけが誤った位置を出し続ける**形だった。
 *
 * 出さないのは2通り。**どちらも「正しい位置が分からない」**という同じ結論になる。
 *
 * 1. `lat/lng` が 0 … **座標をまだ取得していない**（`0,0` はギニア湾沖を指す）
 * 2. `needsCoord: true` … **入っている座標が誤りと分かっている**が、差し替える値が無い
 *
 * **2 を data 側で 0 に潰さない理由**は `lib/types.ts` の `needsCoord` に書いてある
 * ——「未取得」と「誤りと判明」を区別できなくなるため。
 * **データは誤った値を保持したまま、表示だけ止める。**
 *
 * ★ **誤りと確定した座標は、正しい値が無くても残さない。**
 * **正しい値が無いことより、間違った値が出ていることのほうが害が大きい。**
 * （`mobility-park-izu` は逆ジオが函南町を返し address と 10.6km ずれていた。2026-08-18）
 */
export function hasUsableCoord(c: Pick<Campground, "lat" | "lng" | "needsCoord">): boolean {
  return c.lat !== 0 && c.lng !== 0 && c.needsCoord !== true;
}

/**
 * ソロ適性スコア。静けさと絶景を2倍で重み付けし、小数第1位に丸める。
 *
 *   (静けさ*2 + 絶景*2 + コスパ + アクセス + 設備) / 7
 *
 * 以前は JSON に soloScore を持たせていたが、scores と食い違っても
 * 気づけないため計算に統一した（JSON からフィールドは削除済み）。
 *
 * 料金が未確認（`priceVerified !== true`）の施設は、コスパを判定する根拠が無い。
 * その場合だけ `scores.value` の代わりに中立値の 3 を使う。
 *
 * コスパを分母から外す（4軸で /6 にする）方式は採らない。残り4軸の平均が
 * 暗黙に代入される形になり、value が平均より低い未確認施設ほど順位が上がってしまう。
 * 実データで試すと、上位20件に入る未確認施設が2件から10件に増えた。
 *
 * `scores.value` そのものは書き換えない。料金を確認して priceVerified を立てれば
 * 元の値がそのまま効くようにしておく。
 */
export function calcSoloScore(camp: Campground): number {
  // 5軸の根拠が揃っていない候補は、置き値の scores を順位付けに使わない。
  // 低評価ではなく「未評価」を示すため、中立の3.0に固定する。
  if (!hasVerifiedScores(camp)) return 3;

  const s = camp.scores;
  const value = camp.priceVerified === true ? s.value : 3;
  const raw =
    (s.quietness * 2 + s.scenery * 2 + value + s.access + s.facility) / 7;
  return Math.round(raw * 10) / 10;
}

/**
 * データ全体の「最終確認日」。lastVerified の最大値。
 *
 * フッターに固定文字列で書いていたが、データを更新しても直し忘れて古いままになった。
 * 派生値なので計算に統一する（soloScore と同じ理由）。
 *
 * `"2025-01-01"` は一括投入時のプレースホルダなので除く。現在は0件だが、
 * 将来また混入したときに最終確認日が過去に引き戻されないようにしておく。
 */
export const PLACEHOLDER_VERIFIED_DATE = "2025-01-01";



export type SortKey =
  | "soloScore"
  | "priceAsc";

/**
 * 予算の上限。`null` は条件なし。
 *
 * 固定の4段階をやめて 0〜10,000円を自由に動かせるようにした。
 * 実データの最安額は 0〜8,800円（中央値3,000円）で、4段階では
 * 2,000〜4,000円台に半分近くが入ってしまい、そこを刻めなかった。
 */
export type BudgetMax = number | null;

/**
 * スライダーの上限。**ここに達したら「上限なし」として扱う**（`budgetMax: null`）。
 *
 * 上限を額として扱うと、10,000円を超える施設が将来入ったとき、
 * スライダーを右端まで振っても出てこない施設が生まれる。
 * 右端は「制限しない」であって「10,000円まで」ではない。
 */
export const BUDGET_LIMIT = 10000;
/** スライダーの刻み。実データが100円単位まであるので500円で十分細かい。 */
export const BUDGET_STEP = 500;

/**
 * 「こだわり」で絞れる条件のキー。
 *
 * ★ **`soloPlan` をここに置かない。**
 *
 * このサイトは全件がソロ利用を前提に選んだ施設なので、利用者から見た「ソロ向け」は
 * 本来ぜんぶ該当する条件になる。ところがデータの `features.soloPlan` は
 * **1名向けの料金プランが用意されているか**であって、「ソロで泊まれるか」ではない。
 *
 * それを「⛺ ソロ向け」というラベルで出していたため、押すと既定表示の 128件が 23件まで減り、
 * 浩庵・ふもとっぱら・田貫湖・青根・神之川といったソロの定番がまとめて消えていた。
 * **ソロで行ける場所を探して押した人ほど、ソロの定番から遠ざかる**という向きの誤りなので外した。
 *
 * プランの有無自体は事実なので、詳細ページと地図ポップアップには残している。
 *
 * どの条件も「公式情報で true と確認できたもの」だけを該当とする。
 * 未確認（未指定）を該当にも非該当にも数えない。
 */
export type FeatureFilterKey =
  | "bath"
  | "pet"
  | "shop"
  | "shower"
  | "carIn"
  | "firewood"
  | "westernToilet"
  | "wifi"
  | "noReservation"
  | "fishing"
  | "nearbyOnsen"
  | "warmToilet"
  | "yearRound"
  | "priceChecked"
  | "bikeOk"
  | "jikabiOk"
  | "womenOnly"
  | "managerNight"
  | "nightSafe"
  | "soloSite";

/**
 * 条件ごとの判定。**未確認を「あり」に混ぜない**ため、すべて厳密な true 判定にする。
 * `westernToilet` だけは boolean ではなく `features.toilet` の値で判定する。
 */
const FEATURE_PREDICATES: Record<FeatureFilterKey, (c: Campground) => boolean> = {
  bath:          (c) => c.features.bath === true,
  pet:           (c) => c.features.pet === true,
  shop:          (c) => c.features.shop === true,
  shower:        (c) => c.features.shower === true,
  carIn:         (c) => c.features.carIn === true,
  firewood:      (c) => c.features.firewood === true,
  westernToilet: (c) =>
    c.features.toilet === "洋式" ||
    c.features.toilet === "ウォシュレット" ||
    c.features.toilet === "温水便座",
  wifi:          (c) => c.features.wifi === true,
  noReservation: (c) => c.features.reservation === "不要",
  fishing:       (c) => c.features.fishing === true,
  /**
   * **場外**の立ち寄り湯。`bath`（場内の入浴施設）とは別の条件。
   * **2026-12-18 から「温泉まで車15分以内」**（しゅん決定）。公式に所要時間（車・徒歩）か
   * 「隣接」等が書いてあって15分以内と確認できたものだけ `nearbyOnsenMinutes` に分数が入る。
   * 文（nearbyOnsen）だけで分数の無いものは、詳細ページには出すが、この条件には入れない。
   */
  nearbyOnsen:   (c) => typeof c.features.nearbyOnsenMinutes === "number" && c.features.nearbyOnsenMinutes <= 15,
  /** 温水洗浄便座（2026-11-05 新設。審査員4）。`toilet` の値で判定。洋式だけのものは入れない */
  warmToilet:    (c) => c.features.toilet === "ウォシュレット" || c.features.toilet === "温水便座",
  /**
   * 通年営業（2026-11-05 新設。審査員2「冬も入れるか」）。`season` が「通年」で始まるものだけ。
   * 「要確認」は通年に入れない（未確認を混ぜない）。定休日つきの「通年（火曜定休）」は入る。
   */
  yearRound:     (c) => c.season.startsWith("通年"),
  /**
   * 料金を公式で確認できたもの（2026-11-05 審査2回目。要問合せ・未確認は入れない）。
   * 2026-12-24 審査3：トップの数字（app/page.tsx の hasComparablePrice）と食い違っていた（389 と 387。無料と確かめた2件）。
   * 同じ判定（金額がある、または無料と確かめた）にそろえる
   */
  priceChecked:  (c) => hasComparablePrice(c),
  /**
   * ここから下は公式ページの原文から抜き出した記述（data/official-facts-*.json）で判定する。
   * 原文に書いてあるものだけが該当。書いていない施設は「不可」ではなく「記載なし」。
   */
  bikeOk:        (c) => c.officialFacts?.bike?.status === "可",
  jikabiOk:      (c) => c.officialFacts?.jikabi?.status === "可" || c.officialFacts?.jikabi?.status === "一部可",
  womenOnly:     (c) => Boolean(c.officialFacts?.women?.status),
  managerNight:  (c) => c.officialFacts?.manager?.status === "24時間常駐",
  /**
   * 夜も安心（2026-11-05 審査員4のプリセット）：管理人が夜も常駐／夜間は出入口を閉める／女性専用の区画・水回り、
   * のどれかが公式に書いてある。夜は無人と書いてある施設は入れない
   */
  /** ソロ専用サイト・ソロ料金が公式に書いてある（「ソロ歓迎」の一般的な文言は入れない） */
  soloSite:      (c) => c.officialFacts?.solo?.status === "ソロ専用サイト" || c.officialFacts?.solo?.status === "ソロ料金・プラン",
  nightSafe:     (c) =>
    c.officialFacts?.manager?.status !== "夜間不在" &&
    (c.officialFacts?.manager?.status === "24時間常駐" || Boolean(c.officialFacts?.nightGate) || Boolean(c.officialFacts?.women)),
};

export const FEATURE_FILTER_KEYS = Object.keys(FEATURE_PREDICATES) as FeatureFilterKey[];

export type Filters = {
  prefecture: string;
  /** 料金確認済みの最安額だけで絞る上限。null は予算条件なし。 */
  budgetMax: BudgetMax;
  /**
   * 名前・地名の検索語（2026-12-25）。施設名・エリア名・住所（市町村）の部分一致。空文字は条件なし。
   * 空白で区切ると「すべて含む」。ひらがな／カタカナ、全角／半角、大文字／小文字のゆれは normalizeQuery で吸収する
   */
  q: string;
} & Record<FeatureFilterKey, boolean>;

export const DEFAULT_FILTERS: Filters = {
  prefecture: "全部",
  budgetMax: null,
  q: "",
  bath: false,
  pet: false,
  shop: false,
  shower: false,
  carIn: false,
  firewood: false,
  westernToilet: false,
  wifi: false,
  noReservation: false,
  fishing: false,
  nearbyOnsen: false,
  warmToilet: false,
  yearRound: false,
  priceChecked: false,
  bikeOk: false,
  jikabiOk: false,
  womenOnly: false,
  managerNight: false,
  nightSafe: false,
  soloSite: false,
};

/**
 * 0円が「無料」だと公式で確かめてあるか。
 * 野営地の 0円は無料開放を確かめたもの。キャンプ場は料金の説明（priceNote）が「無料」で始まるものだけ
 * （scripts/test-filters.js の「金額のない要問合せを確認済みにしない」と同じ基準）。
 */
export function isConfirmedFree(camp: Campground): boolean {
  if (camp.priceVerified !== true || camp.priceMin !== 0 || camp.priceMax !== 0) return false;
  return camp.type === "wild" || /^\**無料/.test(camp.priceNote || "");
}

/**
 * 「要問合せ」の施設（2026-12-24 審査4）。料金は公式で見たが金額が書いていない（priceMin=0 かつ priceMax=0）のに、
 * 無料とも確かめていないもの。**0円ではない**ので、安い順では末尾へ回し、予算の絞り込みには入れない。
 * 本当に無料と確かめたもの（isConfirmedFree）は 0円として今までどおり先頭に並ぶ。
 */
export function isPriceInquiry(camp: Campground): boolean {
  return camp.priceVerified === true && camp.priceMin === 0 && camp.priceMax === 0 && !isConfirmedFree(camp);
}

/** 金額として並べ替え・予算に使ってよい料金か（公式で確認済み、かつ「要問合せ」ではない） */
export function hasComparablePrice(camp: Campground): boolean {
  return camp.priceVerified === true && !isPriceInquiry(camp);
}

/**
 * 検索語と照らす文字をそろえる（2026-12-25）。
 * NFKC で全角英数→半角・半角カナ→全角にし、小文字にして、カタカナをひらがなに寄せる。
 * 「ヶ・ケ・が」の書き分け（茅ヶ崎／茅ケ崎）と空白・中点・長音のゆれも落とす。漢字の読みは持っていないので、漢字はそのまま照らす
 */
export function normalizeQuery(s: string | undefined | null): string {
  return (s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[ゖヶ]/g, "け")
    .replace(/[\s・･\-‐－―]/g, "");
}

/** 検索語を空白で区切った語のならび（そろえた後。空の語は捨てる） */
export function queryTerms(q: string | undefined | null): string[] {
  return (q ?? "").normalize("NFKC").split(/\s+/).map(normalizeQuery).filter(Boolean);
}

/** 照らす側の文字は施設ごとに1回だけ作る（件数表示で1回の操作に何十回も数えるため） */
const HAYSTACK = new WeakMap<object, string>();

/** 1件が検索語（すべての語）を含むか。施設名・エリア名・住所（市町村を含む）を見る */
export function matchesQuery(camp: Pick<Campground, "name" | "area" | "address" | "prefecture">, q: string | undefined | null): boolean {
  const terms = queryTerms(q);
  if (terms.length === 0) return true;
  let hay = HAYSTACK.get(camp);
  if (hay === undefined) {
    hay = normalizeQuery(`${camp.name} ${camp.area ?? ""} ${camp.address ?? ""} ${camp.prefecture ?? ""}`);
    HAYSTACK.set(camp, hay);
  }
  return terms.every((t) => hay.includes(t));
}

export function hasActiveConditions(filters: Filters): boolean {
  if (filters.prefecture !== "全部" || filters.budgetMax !== null || queryTerms(filters.q).length > 0) return true;
  return FEATURE_FILTER_KEYS.some((key) => filters[key]);
}

/**
 * 1件が条件に合うか。
 *
 * 絞り込みと「この条件を足したら何件になるか」の件数表示の両方がここを通る。
 * 絞り込みと件数で別々の判定を書くと、**ピルに出ている数字と押した結果がずれる**。
 */
export function matchesFilters(camp: Campground, filters: Filters): boolean {
  if (filters.prefecture && filters.prefecture !== "全部") {
    if (camp.prefecture !== filters.prefecture) return false;
  }
  // 予算検索は、公式料金を確認済みの施設だけを対象にする。未確認の金額で「予算内」とは判定しない。
  if (filters.budgetMax !== null) {
    // 「要問合せ」（金額が書いていない）は 0円ではないので入れない（2026-12-24）
    if (!hasComparablePrice(camp)) return false;
    if (camp.priceMin > filters.budgetMax) return false;
  }
  if (filters.q && !matchesQuery(camp, filters.q)) return false;
  return FEATURE_FILTER_KEYS.every((key) => !filters[key] || FEATURE_PREDICATES[key](camp));
}

/**
 * 条件を一時的に差し替えたときの件数。ピルに出す数字はこれで作る。
 *
 * 選択中のピルは「いまの結果件数」、未選択のピルは「押したらこうなる件数」を示す。
 * どちらも `{ ...filters, ...patch }` の一発で出せるので、表示と実際の絞り込みがずれない。
 */
export function countMatching(camps: Campground[], filters: Filters, patch: Partial<Filters> = {}): number {
  const merged = { ...filters, ...patch };
  return camps.reduce((n, c) => (matchesFilters(c, merged) ? n + 1 : n), 0);
}

/**
 * 一覧上部のタブ。**キャンプ場と野営地の2つだけ。既定はキャンプ場。**
 *
 * 2026-10-06 に `"all"` を廃止した。管理されたキャンプ場と、管理者のいない野営地を
 * 同じ一覧に混ぜると、**利用者が負う責任の違いが見えなくなる。**
 * 野営地は予約も料金も管理人も無く、「公認なし」のものも含む。
 * 混在した一覧で「風呂あり」を絞り込むような使い方は、そもそも噛み合わない。
 *
 * **混ぜない保証は `filterByType()` の1か所に集約**し、`scripts/test-filters.js` が
 * 「キャンプ場タブの結果に type:"wild" が1件でも入ったら落ちる」で機械的に守る。
 */
export type TypeTab = "campground" | "wild";

export function filterByType(camps: Campground[], tab: TypeTab): Campground[] {
  if (tab === "wild") return camps.filter((c) => c.type === "wild");
  // キャンプ場タブ。**野営地を1件も通さない**
  return camps.filter((c) => c.type !== "wild");
}

/**
 * 種別タブに出す件数。**渡した母集団から数える。**
 *
 * タブの数字は `filterByType()` で実際に絞った結果と一致していなければならない。
 * 別々に数えると、押す前の数字と押した後の件数がずれる。
 * （既定表示では出てこない根拠URLなしの施設まで数えていて、
 *   野営地タブが 11 と表示しながら一覧には2件しか出ていなかった。2026-08-27 に修正）
 */
export function countByType(camps: Campground[]): { campground: number; wild: number } {
  return {
    campground: filterByType(camps, "campground").length,
    wild: filterByType(camps, "wild").length,
  };
}

/**
 * 既定の並びで後ろへ回す「いま休業期間」の施設か（2026-12-24 審査4・8 → 2026-12-25 日付で判定）。
 * 判定は lib/season.ts の closedOn（詳細ページの帯と同じ）：公式の休業期間・営業終了の告知・営業範囲の外・入場の期間制限。
 * 営業中の施設（status が active）だけを見る。
 * month は閲覧時の月（1〜12）。0 や未指定なら誰も後ろへ回さない（静的書き出しの時点では日付を決めない）。
 * today を渡さない時：month が今の月なら今日の日付、ちがう月（検査用）ならその月の15日で判定する。
 */
export function isOffSeasonNow(camp: Campground, month: number | undefined, today?: Date): boolean {
  if (!month) return false;
  if (camp.status !== "active") return false;
  let day = today;
  if (!day) {
    const now = new Date();
    day = now.getMonth() + 1 === month ? now : new Date(now.getFullYear(), month - 1, 15);
  }
  return closedOn(camp, day) !== null;
}

export function filterAndSort(
  camps: Campground[],
  filters: Filters,
  sort: SortKey,
  /** 閲覧時の月。既定の並び（soloScore）でだけ、今月が休業期間の施設を後ろへ回す */
  month?: number
): Campground[] {
  let result = camps.filter((c) => matchesFilters(c, filters));

  /**
   * 価格順のキー。料金が未確認の施設は根拠のない数字なので、
   * その値で順位を付けずに末尾へ回す。一覧から消してしまうと
   * 「価格順にしたら施設が減った」という別の事故になるので除外はしない。
   */
  const priceKey = (c: Campground) =>
    hasComparablePrice(c) ? c.priceMin : Number.POSITIVE_INFINITY;

  result = [...result].sort((a, b) => {
    // 同一の検索結果内でも根拠URLのある施設を先に出す。
    // 根拠不足の施設を消すのではなく、利用者が確認中だと分かる位置へ回す。
    const evidenceDiff = Number(hasEvidenceUrl(b)) - Number(hasEvidenceUrl(a));
    if (evidenceDiff !== 0) return evidenceDiff;
    switch (sort) {
      case "priceAsc": {
        const diff = priceKey(a) - priceKey(b);
        // 末尾に溜まる未確認施設どうしは名前順で安定させる（5軸の点数は 2026-12-25 に並びから外した）
        if (Number.isNaN(diff) || diff === 0) return a.name.localeCompare(b.name, "ja");
        return diff;
      }
      case "soloScore":
      default: {
        // 今月が休業期間と確実に分かる施設は後ろへ（並び替えの切り替えUIは付けない。順番の中身だけ）
        const offDiff = Number(isOffSeasonNow(a, month)) - Number(isOffSeasonNow(b, month));
        if (offDiff !== 0) return offDiff;
        /**
         * **ソロ専用が先**（既定・2026-12-17 見直し。旧名「情報が確かな順」はしゅん「変」。「ソロ向け」は test-filters が禁じている語なので使わない）。
         * ソロの人が見るサイトなので、ソロで泊まりやすいことが公式で分かる施設から並べる。
         *   1. 公式に「ソロ専用サイト」か「ソロ料金・プラン」が書いてある（officialFacts.solo）
         *   2. 料金を公式で確認できた施設 → その中は1名総額が安い順
         *   3. 名前順
         * 5軸の点数（静けさ・絶景…）は並びに使わない（しゅん 2026-12-25「削除でいい」。確かめた点数が476件中11件しかなく、
         * 残りは全部3.0で実質効いていなかった）。並び順のキー名 "soloScore" は URL の互換のため名前だけ残す。
         * 人気やおすすめの度合いではない。/about#sort に同じ順番を書く。
         */
        const soloDiff = Number(FEATURE_PREDICATES.soloSite(b)) - Number(FEATURE_PREDICATES.soloSite(a));
        if (soloDiff !== 0) return soloDiff;
        const priceDiff = Number(b.priceVerified === true) - Number(a.priceVerified === true);
        if (priceDiff !== 0) return priceDiff;
        const cheap = priceKey(a) - priceKey(b);
        if (Number.isFinite(cheap) && cheap !== 0) return cheap;
        return a.name.localeCompare(b.name, "ja");
      }
    }
  });

  return result;
}


"""
座標が無い施設（needsCoord）の地図ピンを、Google マップの施設検索から取る（2026-12-18）。

しゅん「地図のピンは Google map でキャンプ場名打てば出てくるからやってよ」（2026-12-18 02:51）。
Google マップの施設ピンは、もともと lib/types.ts の coordsVerified が「実ピン」として認めている取り方。
推定ではなく、Google に登録された施設そのものの位置を使う。

やること（data/campgrounds.json は書き換えない。結果は JSON に出すだけ）:
  1. needsCoord の各施設を「施設名 + 市町村」で google.com/search?tbm=map に問い合わせる
  2. 返ってきた候補（施設名・住所・座標）から、次の両方を満たすものだけ OK にする
       - 名前が一致（表記ゆれを除いて片方がもう片方を含む、または2文字組の重なりが 0.6 以上）
       - Google の住所に、こちらの住所の市区町村名と都道府県名が入っている
  3. それ以外は NAME_MISMATCH / CITY_MISMATCH / NONE として人が見る材料に残す

  python3 -I scripts/gmaps-pins-2026-12-18.py [--slug=xxx]
出力: scripts/gmaps-pins-2026-12-18.json
"""
import json, re, sys, time, unicodedata, urllib.parse, subprocess, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "data", "campgrounds.json")
OUT = os.path.join(ROOT, "scripts", "gmaps-pins-2026-12-18.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

STRIP = ["キャンプ場", "オートキャンプ場", "キャンプサイト", "キャンプ", "野営場", "テント村", "ファミリー", "auto", "camp", "site", "field", "フィールド"]


def norm(s):
    s = unicodedata.normalize("NFKC", s or "").lower()
    s = s.replace("ヶ", "ケ").replace("ヵ", "カ").replace("ケ", "ケ")
    s = re.sub(r"[\s・･\-‐ー－—()（）【】\[\]「」『』'\"!！?？.,、。&＆/／:：~〜]", "", s)
    return s


def core(s):
    s = norm(s)
    for w in STRIP:
        s = s.replace(norm(w), "")
    return s


def bigrams(s):
    return {s[i:i + 2] for i in range(len(s) - 1)} or ({s} if s else set())


def name_ok(a, b):
    ca, cb = core(a), core(b)
    if not ca or not cb:
        return False, 0.0
    if ca in cb or cb in ca:
        return True, 1.0
    A, B = bigrams(ca), bigrams(cb)
    j = len(A & B) / max(1, min(len(A), len(B)))
    return j >= 0.6, round(j, 2)


def muni_of(address):
    a = unicodedata.normalize("NFKC", address or "")
    a = re.sub(r"^〒?\d{3}-?\d{4}\s*", "", a)
    m = re.match(r"(東京都|北海道|(?:京都|大阪)府|.{2,3}県)", a)
    pref = m.group(1) if m else ""
    rest = a[len(pref):]
    m2 = re.match(r"(.+?郡)?(.+?[市町村])", rest)
    city = m2.group(2) if m2 else ""
    return pref, city


def query(q):
    url = "https://www.google.com/search?tbm=map&authuser=0&hl=ja&gl=jp&q=" + urllib.parse.quote(q)
    r = subprocess.run(["curl", "-sL", "-A", UA, "-H", "Accept-Language: ja", "-m", "25", url], capture_output=True)
    t = r.stdout.decode("utf-8", "ignore")
    if not t.startswith(")]}'"):
        return None
    try:
        d = json.loads(t[4:].lstrip("\n"))
    except Exception:
        return None
    out = []
    try:
        items = d[0][1] or []
    except Exception:
        items = []
    for it in items:
        try:
            p = it[14]
        except Exception:
            continue
        if not isinstance(p, list) or len(p) < 40:
            continue
        name = p[11] if isinstance(p[11], str) else None
        addr = p[39] if isinstance(p[39], str) else None
        c = p[9]
        if name and isinstance(c, list) and len(c) >= 4 and isinstance(c[2], float):
            cid = None
            try:
                cid = p[10]
            except Exception:
                pass
            out.append({"name": name, "address": addr, "lat": round(c[2], 7), "lng": round(c[3], 7), "placeId": cid})
    return out


def main():
    only = None
    for a in sys.argv[1:]:
        if a.startswith("--slug="):
            only = a.split("=", 1)[1]
    data = json.load(open(DATA, encoding="utf-8"))
    targets = [c for c in data if c.get("needsCoord") is True and c.get("status") in ("active", "unverified")]
    if only:
        targets = [c for c in targets if c["slug"] == only]
    prev = {}
    if os.path.exists(OUT) and not only:
        prev = {r["slug"]: r for r in json.load(open(OUT, encoding="utf-8"))}
    rows = []
    for i, c in enumerate(targets):
        if c["slug"] in prev and prev[c["slug"]].get("verdict") != "FETCH_FAILED":
            rows.append(prev[c["slug"]])
            continue
        pref, city = muni_of(c.get("address", ""))
        q = f'{c["name"]} {city or pref}'
        res = query(q)
        time.sleep(1.5)
        row = {"slug": c["slug"], "name": c["name"], "address": c.get("address"), "status": c.get("status"),
               "query": q, "pref": pref, "city": city, "candidates": res}
        if res is None:
            row["verdict"] = "FETCH_FAILED"
        elif not res:
            row["verdict"] = "NONE"
        else:
            best = None
            for r in res:
                ok, score = name_ok(c["name"], r["name"])
                addr = unicodedata.normalize("NFKC", r.get("address") or "")
                city_ok = bool(city) and city in addr and (not pref or pref in addr or "〒" in addr)
                r["nameScore"], r["nameOk"], r["cityOk"] = score, ok, city_ok
                if ok and city_ok and (best is None or score > best["nameScore"]):
                    best = r
            if best:
                row["verdict"] = "OK"
                row["pick"] = best
            elif any(r["nameOk"] for r in res):
                row["verdict"] = "CITY_MISMATCH"
            else:
                row["verdict"] = "NAME_MISMATCH"
        rows.append(row)
        print(f'{i + 1}/{len(targets)} {row["verdict"]:14} {c["slug"]} -> {(row.get("pick") or {}).get("name", "")}', flush=True)
        if not only and (i + 1) % 10 == 0:
            json.dump(rows, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    if not only:
        json.dump(rows, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    from collections import Counter
    print(Counter(r["verdict"] for r in rows))


if __name__ == "__main__":
    main()

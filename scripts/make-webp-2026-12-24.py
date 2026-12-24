"""トップの写真を WebP にする（2026-12-24 審査10）。

- 同じ写真を色を変えずに書き出す（色調の補正・切り抜きはしない。元の JPEG は消さない）
- 幅は表示寸法に合わせる：タイルは 480 / 960（元より大きくはしない）、ヒーローはスマホ 800・PC 960 / 1600
- 品質 75。出力は public/<元の名前>-<幅>.webp
使い方：python3 scripts/make-webp-2026-12-24.py
"""
from pathlib import Path
from PIL import Image

PUB = Path(__file__).resolve().parent.parent / "public"
JOBS = {
    "hero-night-m.jpg": [800],
    "hero-night-1600.jpg": [960, 1600],
    "hero-fuji-1600.jpg": [960, 1600],  # 横長(3.3:1)を枠いっぱいに切り抜くので、表示幅より大きく要る
    "feature-field.jpg": [480, 960],
    "feature-yamanaka.jpg": [480, 960],
    "feature-misaki.jpg": [480, 960],
    "feature-takibi.jpg": [480, 960],
    "feature-maki.jpg": [480, 960],
    "feature-onsen-umi.jpg": [480, 960],
    "feature-meshi.jpg": [480, 960],
    "feature-beer.jpg": [480, 960],
}

for name, widths in JOBS.items():
    src = PUB / name
    im = Image.open(src)
    im.load()
    done = set()
    for w in widths:
        w = min(w, im.width)
        if w in done:
            continue
        done.add(w)
        h = round(im.height * w / im.width)
        out = im if w == im.width else im.resize((w, h), Image.LANCZOS)
        dst = PUB / f"{src.stem}-{w}.webp"
        kw = {"quality": 75, "method": 6}
        if im.info.get("icc_profile"):
            kw["icc_profile"] = im.info["icc_profile"]  # 色の情報があればそのまま引き継ぐ
        out.save(dst, "WEBP", **kw)
        print(f"{dst.name} {w}x{h} {dst.stat().st_size // 1024}KB (元 {src.stat().st_size // 1024}KB)")

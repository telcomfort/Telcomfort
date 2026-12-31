#!/usr/bin/env python3
"""Use manually selected direct product-image URLs; never infer from og:image."""
import json, urllib.request
from pathlib import Path

PATH = Path("data/phone-specs.json")
CANDIDATES = {
    "redmi-note-11-pro-plus-5g": "https://i01.appmifile.com/v1/MI_18455B3E4DA706226CF7535A58E875F0267/pms_1666350267.6365923.png",
    "redmi-note-15-pro-plus-5g": "https://i02.appmifile.com/mi-com-product/fly-birds/redmi-note-15-pro-plus-5g/pc/6239c877e4203463cccdaedaa61e4011.jpg",
    "samsung-note10": "https://news.samsung.com/medialibrary/download/46784/medium",
    "samsung-s26-plus": "https://images.samsung.com/uz_uz/smartphones/galaxy-s26/images/galaxy-s26-share-image.jpg",
    "iphone-15": "https://www.apple.com/newsroom/images/2023/09/apple-debuts-iphone-15-and-iphone-15-plus/tile/Apple-iPhone-15-lineup-hero-230912.jpg.og.jpg?202612281931",
}

def verified_image(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=25) as response:
        body = response.read()
        ctype = response.headers.get("Content-Type", "").lower()
        final_url = response.geturl()
    # Require a real image response and a plausible image payload.
    signatures = (bytes.fromhex("ffd8ff"), bytes.fromhex("89504e470d0a1a0a"), b"GIF87a", b"GIF89a", b"RIFF")
    return ctype.startswith("image/") and len(body) > 1000 and body.startswith(signatures), final_url

data = json.loads(PATH.read_text(encoding="utf-8"))
changed = 0
for model in data.get("models", []):
    candidate = CANDIDATES.get(model.get("id"))
    if not candidate:
        continue
    try:
        ok, final_url = verified_image(candidate)
        if not ok:
            print(f"SKIP {model['id']}: image content tekshiruvdan o‘tmadi")
            continue
        if model.get("imageUrl") != final_url:
            model["imageUrl"] = final_url
            model["imageSource"] = "Rasmiy ishlab chiqaruvchi media fayli"
            changed += 1
            print(f"UPDATED {model['id']}: {final_url}")
        else:
            print(f"OK {model['id']}")
    except Exception as error:
        print(f"SKIP {model['id']}: {error}")
if changed:
    PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"Jami almashtirilgan: {changed}")

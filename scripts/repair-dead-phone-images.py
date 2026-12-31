#!/usr/bin/env python3
"""Replace only confirmed dead phone image URLs with verified official-page images."""
import json, re, urllib.request, urllib.error
from pathlib import Path
from html import unescape

PATH = Path("data/phone-specs.json")
SOURCES = {
    "redmi-note-11-pro-plus-5g": "https://www.mi.com/global/product/redmi-note-11-pro-plus-5g/",
    "redmi-note-15-pro-plus-5g": "https://www.mi.com/global/product/redmi-note-15-pro-plus-5g/",
    "samsung-note10": "https://www.samsung.com/uk/smartphones/galaxy-note10/",
    "samsung-s26-plus": "https://www.samsung.com/uz_uz/smartphones/galaxy-s26/",
    "iphone-15": "https://www.apple.com/newsroom/2023/09/apple-debuts-iphone-15-and-iphone-15-plus/",
    "iphone-16-pro-max": "https://www.ispace.uz/product/iphone-16-pro-max-256-gb-black-titanium-mywv3hx-a",
}

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read(), r.headers.get("Content-Type",""), r.geturl()

def og_image(page):
    raw, ctype, final = get(page)
    html = raw.decode("utf-8", "ignore")
    patterns = [
        r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image["\']',
        r'<meta[^>]+name=["\']twitter:image["\'][^>]+content=["\']([^"\']+)',
    ]
    for p in patterns:
        m = re.search(p, html, re.I)
        if m:
            u = unescape(m.group(1)).replace("&amp;", "&")
            if u.startswith("//"): u = "https:" + u
            if u.startswith("/"): u = "https://" + __import__("urllib.parse").parse.urlparse(final).netloc + u
            return u
    raise ValueError("Rasmning og:image manzili topilmadi")

def is_image(url):
    raw, ctype, final = get(url)
    return ctype.lower().startswith("image/") and len(raw) > 1000

data = json.loads(PATH.read_text(encoding="utf-8"))
changed=[]
for model in data.get("models", []):
    mid = model.get("id")
    if mid not in SOURCES:
        continue
    try:
        candidate = og_image(SOURCES[mid])
        if is_image(candidate):
            old = model.get("imageUrl")
            model["imageUrl"] = candidate
            changed.append({"id":mid,"old":old,"new":candidate})
            print(f"UPDATED {mid}: {candidate}")
        else:
            print(f"SKIP {mid}: og:image javobi rasm emas")
    except Exception as e:
        print(f"SKIP {mid}: {e}")
if changed:
    PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"Jami almashtirilgan: {len(changed)}")

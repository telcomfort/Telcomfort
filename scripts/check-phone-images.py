#!/usr/bin/env python3
import concurrent.futures, json, urllib.request, urllib.error, time
from pathlib import Path

data = json.loads(Path("data/phone-specs.json").read_text(encoding="utf-8"))
models = data.get("models", [])

def check(item):
    idx, m = item
    url = m.get("imageUrl")
    result = {"id": m.get("id"), "model": m.get("model"), "url": url, "status": None, "content_type": None, "ok": False, "error": None}
    if not url:
        result["error"] = "imageUrl yo‘q"
        return result
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 TELCOMFORT-image-audit/1.0", "Range": "bytes=0-2047"})
        with urllib.request.urlopen(req, timeout=15) as response:
            result["status"] = response.status
            result["content_type"] = response.headers.get("Content-Type", "")
            first = response.read(32)
            looks_image = (result["content_type"].lower().startswith("image/") or first.startswith((b"\xff\xd8\xff", b"\x89PNG", b"GIF8", b"RIFF", b"<svg")))
            result["ok"] = 200 <= response.status < 300 and looks_image
            if not looks_image:
                result["error"] = "Javob rasm fayli emas"
    except urllib.error.HTTPError as e:
        result["status"] = e.code
        result["error"] = str(e)
    except Exception as e:
        result["error"] = str(e)[:240]
    return result

with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
    results = list(pool.map(check, enumerate(models)))

results.sort(key=lambda x: x["model"] or "")
bad = [r for r in results if not r["ok"]]
report = {"checked": len(results), "working": len(results)-len(bad), "failed": len(bad), "checked_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "results": results}
Path("image-audit.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
lines = ["## TELCOMFORT telefon rasmlari tekshiruvi", "", f"- Tekshirildi: **{len(results)} ta**", f"- Ochiladigan rasm havolalari: **{len(results)-len(bad)} ta**", f"- Muammo aniqlangan: **{len(bad)} ta**", "", "### Muammoli rasmlar"]
if bad:
    lines += [f"- {r['model']}: HTTP {r['status'] or 'xato'} — {r['error'] or r['content_type']}" for r in bad]
else:
    lines += ["Barcha havolalar rasm sifatida javob berdi."]
Path("image-audit-summary.md").write_text("\n".join(lines)+"\n", encoding="utf-8")
print("\n".join(lines))

# Audit runner version 1

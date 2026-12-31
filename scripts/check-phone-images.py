#!/usr/bin/env python3
import concurrent.futures, json, urllib.request, urllib.error, time
from pathlib import Path
from urllib.parse import quote, urlsplit

data = json.loads(Path("data/phone-specs.json").read_text(encoding="utf-8"))
models = data.get("models", [])

def is_image(response):
    ctype = response.headers.get("Content-Type", "").lower()
    first = response.read(64)
    signature = first.startswith((b"\\xff\\xd8\\xff", b"\\x89PNG\\r\\n\\x1a\\n", b"GIF87a", b"GIF89a", b"RIFF", b"<svg"))
    return ctype.startswith("image/") or signature

def request_image(url):
    req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36"})
    with urllib.request.urlopen(req, timeout=20) as response:
        ctype=response.headers.get("Content-Type","")
        ok=200 <= response.status < 300 and is_image(response)
        return {"status":response.status,"content_type":ctype,"ok":ok,"final_url":response.geturl()}

def proxy_url(url):
    parts=urlsplit(url)
    source=parts.netloc+parts.path+(("?"+parts.query) if parts.query else "")
    return "https://images.weserv.nl/?url="+quote(source,safe="")+"&w=480&h=600&fit=contain&output=webp&q=68"

def check(item):
    _,m=item
    raw=m.get("imageUrl") or ""
    r={"id":m.get("id"),"model":m.get("model"),"url":raw,"direct_ok":False,"proxy_ok":False,"ok":False,"direct_error":None,"proxy_error":None}
    if not raw:
        r["direct_error"]="imageUrl yo‘q"
        return r
    try:
        direct=request_image(raw)
        r.update({"direct_ok":direct["ok"],"direct_status":direct["status"],"direct_type":direct["content_type"]})
    except Exception as e:
        r["direct_error"]=str(e)[:180]
    try:
        proxy=request_image(proxy_url(raw))
        r.update({"proxy_ok":proxy["ok"],"proxy_status":proxy["status"],"proxy_type":proxy["content_type"]})
    except Exception as e:
        r["proxy_error"]=str(e)[:180]
    r["ok"]=r["direct_ok"] or r["proxy_ok"]
    return r

with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
    results=list(pool.map(check,enumerate(models)))
results.sort(key=lambda x:x["model"] or "")
bad=[r for r in results if not r["ok"]]
direct=sum(r["direct_ok"] for r in results)
proxy=sum(r["proxy_ok"] for r in results)
report={"checked":len(results),"direct_working":direct,"proxy_working":proxy,"visible_via_direct_or_proxy":len(results)-len(bad),"failed":len(bad),"checked_at_utc":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime()),"results":results}
Path("image-audit.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
lines=["## TELCOMFORT telefon rasmlari tekshiruvi","","- Tekshirildi: **%d ta**"%len(results),"- Bevosita ochilgan: **%d ta**"%direct,"- Rasm proksi orqali ochilgan: **%d ta**"%proxy,"- Bevosita yoki proksi orqali ochilgan: **%d ta**"%(len(results)-len(bad)),"- Hali ham ochilmagan: **%d ta**"%len(bad),"","### Hali ham ochilmagan rasmlar"]
lines += [f"- {r['model']}: to‘g‘ridan-to‘g‘ri: {r['direct_error'] or r.get('direct_status')}; proksi: {r['proxy_error'] or r.get('proxy_status')}" for r in bad] if bad else ["Barcha rasmlar bevosita yoki proksi orqali ochildi."]
Path("image-audit-summary.md").write_text("\\n".join(lines)+"\\n",encoding="utf-8")
print("\\n".join(lines))

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const allowedOrigins = new Set([
  "https://telcomfort.uz",
  "https://www.telcomfort.uz",
  "https://telcomfort.github.io",
]);

const recentCalls = new Map<string, number[]>();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function cleanText(value: unknown, max = 100) {
  return String(value ?? "").replace(/[<>\u0000-\u001f]/g, " ").trim().slice(0, max);
}

function parseModelJson(raw: string) {
  const cleaned = raw.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI javobi JSON formatida emas");
  return JSON.parse(cleaned.slice(start, end + 1));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    const origin = req.headers.get("origin") || "";
    if (!allowedOrigins.has(origin)) return new Response("Origin not allowed", { status: 403 });
    return new Response("ok", { headers: { ...corsHeaders, "Access-Control-Allow-Origin": origin } });
  }
  const origin = req.headers.get("origin") || "";
  if (!allowedOrigins.has(origin)) return json({ error: "Ruxsat etilmagan manba." }, 403);
  if (req.method !== "POST") return json({ error: "Faqat POST so‘rovi qabul qilinadi." }, 405);

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return json({ error: "Gemini API kaliti serverda topilmadi." }, 500);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const calls = (recentCalls.get(ip) || []).filter((t) => now - t < 60_000);
  if (calls.length >= 4) return json({ error: "Juda ko‘p so‘rov yuborildi. Bir daqiqadan keyin urinib ko‘ring." }, 429);
  calls.push(now);
  recentCalls.set(ip, calls);

  let body: any;
  try {
    const raw = await req.text();
    if (raw.length > 9000) return json({ error: "So‘rov hajmi juda katta." }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "So‘rov ma’lumotlarini o‘qib bo‘lmadi." }, 400);
  }

  const phones = Array.isArray(body?.phones) ? body.phones.slice(0, 2).map((p: any) => ({
    model: cleanText(p?.model, 80),
    storage: cleanText(p?.storage, 20),
    catalogBattery: cleanText(p?.battery, 20),
    catalogPrice: cleanText(p?.price, 30),
    condition: cleanText(p?.condition, 30),
  })) : [];

  if (phones.length !== 2 || phones.some((p: any) => !p.model) || phones[0].model === phones[1].model) {
    return json({ error: "Taqqoslash uchun katalogdan ikkita turli telefon tanlang." }, 400);
  }

  const prompt = `Siz TELCOMFORT telefon do‘koni uchun texnik taqqoslash mutaxassisisiz. Google Search orqali aynan shu telefonlarning rasmiy va ishonchli texnik ma’lumotlarini tekshiring. UZBEK TILIDA javob bering.

Telefonlar:
1) ${JSON.stringify(phones[0])}
2) ${JSON.stringify(phones[1])}

Vazifa:
- Har bir telefon uchun protsessor, kamera, batareya ishlash muddati, ekran va PUBG/o‘yin ishlashi bo‘yicha faktlarni solishtiring.
- Faqat tekshirilgan, model va variantga mos ma’lumotni yozing. Region yoki xotira varianti farqi bo‘lsa, ishonchsizlikni qayd eting.
- Aniq dalil topilmasa qiymatni null qiling; taxminiy raqam, batareya mAh, FPS yoki ball to‘qimang.
- Har bir mezon uchun 1 dan 10 gacha nisbiy baho bering faqat ikkala model bo‘yicha yetarli dalil bo‘lsa. Aks holda score=null.
- Ball bu laboratoriya o‘lchovi emas, manbalarga tayangan taxminiy taqqoslash ekanini tushuntiring.
- Katalogdan kelgan narx, batareya holati, xotira va holatni tashqi manbadan kelgan texnik xususiyatlar bilan aralashtirmang.
- Faqat quyidagi JSON obyektini qaytaring, markdown yoki qo‘shimcha matnsiz:
{
 "items":[
  {"model":"model nomi","specs":{"processor":"... yoki null","camera":"... yoki null","battery":"... yoki null","display":"... yoki null","gaming":"... yoki null"},"scores":{"processor":1,"camera":1,"battery":1,"display":1,"gaming":1},"summary":"qisqa xulosa"}
 ],
 "verdict":"qaysi telefon qaysi vazifa uchun ma’qul va nima sababdan",
 "caveat":"baholar va ma’lumotlar bo‘yicha ogohlantirish"
}
scores qiymati 1-10 yoki null bo‘lsin. items tartibi berilgan telefonlar tartibi bilan bir xil bo‘lsin.`;

  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        tools: [{ googleSearch: {} }],
        // Google Search grounding bilan JSON MIME majburlash ayrim Gemini endpointlarida 400 berishi mumkin.
        // JSON format prompt ichida aniq so‘ralgan.
        generationConfig: { temperature: 0.2 },
      }),
    });
    const responseText = await response.text();
    let data: any = {};
    try { data = responseText ? JSON.parse(responseText) : {}; } catch { data = {}; }
    if (!response.ok) {
      const message = data?.error?.message || responseText || "Gemini xizmatidan javob kelmadi.";
      console.error("Gemini API xatosi:", response.status, cleanText(message, 500));
      return json({ error: cleanText(message, 240), upstreamStatus: response.status }, response.status === 429 ? 429 : 502);
    }
    const rawText = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    const result = parseModelJson(rawText);
    const grounding = data?.candidates?.[0]?.groundingMetadata || {};
    const sources = (grounding.groundingChunks || []).map((chunk: any) => chunk.web).filter((web: any) => web?.uri).slice(0, 10).map((web: any) => ({
      title: cleanText(web.title || web.uri, 160),
      url: web.uri,
    }));
    const searchQueries = (grounding.webSearchQueries || []).map((q: unknown) => cleanText(q, 160)).slice(0, 6);
    return json({ result, sources, searchQueries, model: "Gemini 2.5 Flash" });
  } catch (error) {
    return json({ error: cleanText(error instanceof Error ? error.message : "Noma’lum xatolik", 220) }, 502);
  }
});

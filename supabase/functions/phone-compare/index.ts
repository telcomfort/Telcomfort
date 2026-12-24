// TELCOMFORT — Gemini AI telefon taqqoslash
// Supabase Edge Function: phone-compare
// Maxfiy kalit faqat Supabase Secrets ichida: GEMINI_API_KEY

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_ORIGINS = [
  "https://telcomfort.uz",
  "https://www.telcomfort.uz",
  "https://telcomfort.github.io",
];

function sendJson(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function safeText(value: unknown, maxLength = 180) {
  return String(value ?? "")
    .replace(/[<>\u0000-\u001f]/g, " ")
    .trim()
    .slice(0, maxLength);
}

function extractJson(text: string) {
  const cleaned = text
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");

  if (firstBrace < 0 || lastBrace <= firstBrace) {
    throw new Error("AI javobi JSON formatida kelmadi.");
  }

  return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin") || "";

  if (request.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
      return new Response("Origin not allowed", { status: 403 });
    }

    return new Response("ok", {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Access-Control-Allow-Origin": origin || "*",
      },
    });
  }

  if (request.method !== "POST") {
    return sendJson({ error: "Faqat POST so‘rovi qabul qilinadi." }, 405);
  }

  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return sendJson({ error: "Ruxsat etilmagan sayt manbasi." }, 403);
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    return sendJson({
      error: "GEMINI_API_KEY topilmadi. Supabase Secrets bo‘limini tekshiring.",
    }, 500);
  }

  let body: any;

  try {
    const rawBody = await request.text();

    if (rawBody.length > 9000) {
      return sendJson({ error: "So‘rov hajmi juda katta." }, 413);
    }

    body = JSON.parse(rawBody);
  } catch (_error) {
    return sendJson({ error: "So‘rov ma’lumotlarini o‘qib bo‘lmadi." }, 400);
  }

  const inputPhones = Array.isArray(body?.phones) ? body.phones : [];

  if (inputPhones.length !== 2) {
    return sendJson({
      error: "Taqqoslash uchun aynan ikkita telefon tanlang.",
    }, 400);
  }

  const phones = inputPhones.slice(0, 2).map((phone: any) => ({
    model: safeText(phone?.model, 90),
    storage: safeText(phone?.storage, 30),
    battery: safeText(phone?.battery, 30),
    price: safeText(phone?.price, 30),
    condition: safeText(phone?.condition, 40),
  }));

  if (!phones[0].model || !phones[1].model) {
    return sendJson({ error: "Telefon modeli aniqlanmadi." }, 400);
  }

  if (
    phones[0].model.toLowerCase() === phones[1].model.toLowerCase() &&
    phones[0].storage === phones[1].storage
  ) {
    return sendJson({
      error: "Ikkita har xil telefon yoki xotira variantini tanlang.",
    }, 400);
  }

  const prompt = [
    "Siz TELCOMFORT telefon do‘koni uchun texnik taqqoslash mutaxassisisiz.",
    "Google Search orqali telefonlarning rasmiy va ishonchli texnik ma’lumotlarini tekshiring.",
    "Faqat o‘zbek tilida javob bering.",
    "",
    "Telefonlar:",
    "1) " + JSON.stringify(phones[0]),
    "2) " + JSON.stringify(phones[1]),
    "",
    "Protsessor, kamera, batareya ishlash muddati, ekran va PUBG/o‘yin bo‘yicha solishtiring.",
    "Model varianti yoki hududiy versiya farq qilsa, buni ogohlantirishda yozing.",
    "Aniq dalil topilmasa, ma’lumot qiymatini null qiling. Raqam, FPS yoki texnik xususiyatlarni to‘qimang.",
    "Har bir mezon uchun ikkala telefonga 1 dan 10 gacha nisbiy baho bering. Dalil yetarli bo‘lmasa score null bo‘lsin.",
    "Bu ballar laboratoriya o‘lchovi emas, manbalarga asoslangan taxminiy baho ekanini ayting.",
    "Katalogdan kelgan narx, batareya foizi, xotira va holatni telefonning zavod texnik xususiyatlari bilan aralashtirmang.",
    "",
    "Faqat quyidagi tuzilishdagi JSON obyektini qaytaring. Markdown ishlatmang:",
    JSON.stringify({
      items: [
        {
          model: "telefon modeli",
          specs: {
            processor: "izoh yoki null",
            camera: "izoh yoki null",
            battery: "izoh yoki null",
            display: "izoh yoki null",
            gaming: "izoh yoki null",
          },
          scores: {
            processor: 1,
            camera: 1,
            battery: 1,
            display: 1,
            gaming: 1,
          },
          summary: "qisqa xulosa",
        },
        {
          model: "ikkinchi telefon modeli",
          specs: {
            processor: "izoh yoki null",
            camera: "izoh yoki null",
            battery: "izoh yoki null",
            display: "izoh yoki null",
            gaming: "izoh yoki null",
          },
          scores: {
            processor: 1,
            camera: 1,
            battery: 1,
            display: 1,
            gaming: 1,
          },
          summary: "qisqa xulosa",
        },
      ],
      verdict: "umumiy xulosa",
      caveat: "ma’lumotlar bo‘yicha ogohlantirish",
    }),
    "items tartibi telefonlar berilgan tartibda bo‘lsin. score qiymatlari 1-10 oralig‘ida yoki null bo‘lsin.",
  ].join("\n");

  try {
    const apiUrl =
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" +
      encodeURIComponent(apiKey);

    const geminiResponse = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }],
          },
        ],
        tools: [{ googleSearch: {} }],
        generationConfig: {
          temperature: 0.2,
        },
      }),
      // Gemini + Google Search grounding sekinroq javob berishi mumkin.
      // Supabase Edge Runtime chegarasidan oshmaslik uchun 120 soniya.
      signal: AbortSignal.timeout(120000),
    });

    const responseText = await geminiResponse.text();
    let geminiData: any = {};

    try {
      geminiData = responseText ? JSON.parse(responseText) : {};
    } catch (_error) {
      console.error("Gemini javobi JSON emas:", responseText.slice(0, 500));
      return sendJson({
        error: "Gemini xizmatidan noto‘g‘ri javob keldi.",
      }, 502);
    }

    if (!geminiResponse.ok) {
      const apiMessage = safeText(
        geminiData?.error?.message || "Gemini API so‘rovni rad etdi.",
        350,
      );

      console.error("Gemini API xatosi:", geminiResponse.status, apiMessage);

      return sendJson({
        error: apiMessage,
        upstreamStatus: geminiResponse.status,
      }, 502);
    }

    const candidate = geminiData?.candidates?.[0];
    const parts = Array.isArray(candidate?.content?.parts)
      ? candidate.content.parts
      : [];

    const answerText = parts
      .map((part: any) => (typeof part?.text === "string" ? part.text : ""))
      .join("");

    if (!answerText) {
      return sendJson({
        error: "Gemini bo‘sh javob qaytardi. Birozdan keyin qayta urinib ko‘ring.",
      }, 502);
    }

    let result: any;

    try {
      result = extractJson(answerText);
    } catch (parseError) {
      console.error("Gemini JSON tahlil xatosi:", safeText(parseError, 300));
      return sendJson({
        error: "AI javobini o‘qib bo‘lmadi. Qayta urinib ko‘ring.",
      }, 502);
    }

    if (!Array.isArray(result?.items) || result.items.length !== 2) {
      return sendJson({
        error: "AI javobida ikkala telefon bo‘yicha ma’lumot to‘liq kelmadi.",
      }, 502);
    }

    const grounding = candidate?.groundingMetadata || {};
    const chunks = Array.isArray(grounding?.groundingChunks)
      ? grounding.groundingChunks
      : [];

    const sources = chunks
      .map((chunk: any) => chunk?.web)
      .filter((web: any) => web && typeof web.uri === "string")
      .slice(0, 10)
      .map((web: any) => ({
        title: safeText(web.title || web.uri, 160),
        url: web.uri,
      }));

    const searchQueries = Array.isArray(grounding?.webSearchQueries)
      ? grounding.webSearchQueries
          .map((query: unknown) => safeText(query, 160))
          .slice(0, 6)
      : [];

    return sendJson({
      result,
      sources,
      searchQueries,
      model: "Gemini 2.5 Flash",
    });
  } catch (error) {
    console.error("phone-compare funksiyasi xatosi:", error);

    const timedOut =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");

    return sendJson({
      error: timedOut
        ? "Gemini 120 soniya ichida javob bermadi. Bu internet, Google qidiruvi yoki Gemini xizmatidagi kechikish bo‘lishi mumkin. Qayta urinib ko‘ring."
        : safeText(
            error instanceof Error ? error.message : "Noma’lum server xatosi.",
            250,
          ),
    }, 502);
  }
});

import { createClient } from "npm:@supabase/supabase-js@2";

const GOOGLE_NS = "http://base.google.com/ns/1.0";
const CATEGORY = "267";

// Merchant Center’dagi mavjud 10 ta mahsulot ID’larini saqlab qolish uchun
// Supabase product ID → hozirgi Google offer ID mosligi.
const EXISTING_GOOGLE_IDS: Record<string, string> = {
  "97": "G-88141394",
  "92": "G-88141395",
  "90": "G-88141396",
  "102": "G-88141397",
  "68": "G-88141398",
  "58": "G-88141399",
  "95": "G-88141400",
  "77": "G-88141401",
  "76": "G-88141402",
  "51": "G-88141403",
};

function xml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function clean(value: unknown, max = 500): string {
  return String(value ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function googleCondition(value: unknown): "new" | "used" | null {
  const normalized = clean(value, 40).toLocaleLowerCase("uz");
  if (!normalized) return null;
  if (normalized === "yangi") return "new";
  // TELCOMFORT admin holatlari: Ideal, O‘rta va Urilib qolgan — barchasi ishlatilgan.
  return "used";
}

function brandFor(product: any): string | null {
  const category = clean(product.category, 50).toLocaleLowerCase("uz");
  const name = clean(product.name, 120).toLocaleLowerCase("uz");
  if (category.includes("iphone") || /\biphone\b|\bapple\b/.test(name)) return "Apple";
  if (category.includes("samsung") || /\bgalaxy\b|\bsamsung\b/.test(name)) return "Samsung";
  if (/^poco\b/.test(name)) return "POCO";
  if (category.includes("xiaomi") || /\bredmi\b|\bxiaomi\b/.test(name)) return "Xiaomi";
  if (category.includes("honor") || /\bhonor\b/.test(name)) return "HONOR";
  if (/\bpixel\b|\bgoogle\b/.test(name)) return "Google";
  if (/\bhuawei\b/.test(name)) return "Huawei";
  if (/\brealme\b/.test(name)) return "realme";
  if (/\boneplus\b/.test(name)) return "OnePlus";
  if (/\bmotorola\b/.test(name)) return "Motorola";
  return null;
}

function parsePrice(value: unknown): { amount: string; currency: string } | null {
  const raw = clean(value, 80);
  const match = raw.match(/[0-9][0-9\s,.]*/);
  if (!match) return null;

  // Kasr qiymatlarni saqlaymiz; 3 xonali oxirgi guruh minglik hisoblanadi.
  const token = match[0].trim().replace(/\s+/g, "");
  const lastDot = token.lastIndexOf(".");
  const lastComma = token.lastIndexOf(",");
  const separator = Math.max(lastDot, lastComma);
  let normalized = token;

  if (separator >= 0) {
    const fractionLength = token.length - separator - 1;
    if (fractionLength > 0 && fractionLength <= 2) {
      normalized = token.slice(0, separator).replace(/[.,]/g, "") + "." + token.slice(separator + 1);
    } else {
      normalized = token.replace(/[.,]/g, "");
    }
  }

  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))) return null;
  const currency = /\b(uzs|so['’ʻ]?m|sum|сум)\b/i.test(raw) ? "UZS" : "USD";
  return { amount: amount.toFixed(2), currency };
}
function productXml(product: any): string | null {
  const condition = googleCondition(product.condition);
  const price = parsePrice(product.price);
  const name = clean(product.name, 150);
  const imageList = [
    ...(Array.isArray(product.image_urls) ? product.image_urls : []),
    product.image_url,
  ].map((url: unknown) => clean(url, 2048)).filter((url: string, index: number, all: string[]) =>
    /^https:\/\//i.test(url) && !/\.(mp4|webm|mov)(?:[?#]|$)/i.test(url) && all.indexOf(url) === index
  ).slice(0, 11);

  // Google uchun shart bo‘lgan ma’lumotlardan biri bo‘lmasa, noto‘g‘ri mahsulot yubormaymiz.
  if (!condition || !price || !name || !imageList.length || !product.id) return null;

  const storage = clean(product.storage, 40);
  const ram = clean(product.ram, 30);
  const color = clean(product.color, 50);
  const battery = clean(product.battery, 40);
  const brand = brandFor(product);
  const title = [name, storage, ram].filter(Boolean).join(" ");
  const description = [
    "TELCOMFORT Namangan telefon katalogi.",
    "Model: " + name,
    storage ? "Xotira: " + storage : "",
    ram ? "RAM: " + ram : "",
    battery ? "Batareya: " + battery : "",
    color ? "Rang: " + color : "",
    "Mahsulot holati: " + (condition === "new" ? "Yangi" : "Ishlatilgan"),
    "TELCOMFORT do‘konidan xarid qilish mumkin.",
  ].filter(Boolean).join(" ");

  const base = "https://telcomfort.uz";
  const fields = [
    ["g:id", EXISTING_GOOGLE_IDS[String(product.id)] || ("TELCOMFORT-" + product.id)],
    ["g:title", title],
    ["g:description", description],
    ["g:link", base + "/telefon/" + encodeURIComponent(String(product.id)) + "/"],
    ["g:image_link", imageList[0]],
    ...imageList.slice(1).map((url: string) => ["g:additional_image_link", url]),
    ["g:availability", "in_stock"],
    ["g:price", price.amount + " " + price.currency],
    ["g:condition", condition],
    ["g:google_product_category", CATEGORY],
    ["g:product_type", "Electronics > Mobile Phones > Smartphones"],
    ...(brand ? [["g:brand", brand]] : []),
    ...(color ? [["g:color", color]] : []),
  ] as string[][];

  return "<item>" + fields.map(([key, value]) => "<" + key + ">" + xml(value) + "</" + key + ">").join("") + "</item>";
}

Deno.serve(async (request: Request) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response("Feed service is not configured", { status: 500 });
  }

  const queryProducts = (key: string) => createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
    .from("products")
    .select("id,name,category,storage,ram,battery,color,price,condition,image_url,image_urls")
    .eq("is_active", true)
    .is("sold_at", null)
    .order("created_at", { ascending: false })
    .limit(1000);

  // First use the service-role key. If it is rejected or misconfigured,
  // retry with the project's public anon key; RLS still controls access.
  let { data, error } = await queryProducts(serviceRoleKey);
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

  if (error && anonKey && anonKey !== serviceRoleKey) {
    const serviceRoleError = error;
    const fallback = await queryProducts(anonKey);
    data = fallback.data;
    error = fallback.error;
    if (!error) {
      console.warn("MERCHANT_FEED_USING_ANON_FALLBACK", JSON.stringify({
        serviceRoleCode: serviceRoleError.code,
        serviceRoleMessage: serviceRoleError.message,
      }));
    }
  }

  if (error) {
    console.error("MERCHANT_FEED_DB_ERROR", JSON.stringify({
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
    }));
    return new Response("Could not load product catalog", { status: 500 });
  }

  const items = (data || []).map(productXml).filter((item): item is string => !!item);
  const body = '<?xml version="1.0" encoding="UTF-8"?>' +
    '<rss version="2.0" xmlns:g="' + GOOGLE_NS + '">' +
    '<channel><title>TELCOMFORT Namangan — Telefonlar</title>' +
    '<link>https://telcomfort.uz/</link>' +
    '<description>TELCOMFORT do‘konidagi mavjud smartfonlar katalogi</description>' +
    items.join("") + '</channel></rss>';

  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
});

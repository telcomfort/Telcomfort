import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const accessToken = Deno.env.get("INSTAGRAM_ACCESS_TOKEN");
    const instagramUserId = Deno.env.get("INSTAGRAM_USER_ID");
    const graphVersion = Deno.env.get("META_GRAPH_VERSION") || "v27.0";
    if (!supabaseUrl || !anonKey || !accessToken || !instagramUserId) {
      return reply({ error: "Instagram ulanishi hali sozlanmagan. Supabase maxfiy sozlamalarini to‘ldirish kerak." }, 503);
    }
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return reply({ error: "Admin sessiyasi topilmadi." }, 401);
    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return reply({ error: "Admin sessiyasi yaroqsiz." }, 401);
    const { data: admin } = await supabase.from("admins").select("user_id").eq("user_id", userData.user.id).maybeSingle();
    if (!admin) return reply({ error: "Bu amal faqat TELCOMFORT administratori uchun." }, 403);

    const body = await req.json();
    const p = body?.product;
    if (!p?.id || !p?.name) return reply({ error: "Telefon ma’lumotlari yetarli emas." }, 400);
    const raw = Array.isArray(p.image_urls) && p.image_urls.length ? p.image_urls : (p.image_url ? [p.image_url] : []);
    const images = raw.filter((u: unknown) => typeof u === "string" && /^https:\/\//i.test(u) && /\.(jpe?g|png|webp)(\?|$)/i.test(u)).slice(0, 10);
    if (!images.length) return reply({ error: "Instagram posti uchun kamida bitta ommaviy JPG, PNG yoki WEBP rasm kerak." }, 400);

    const base = "https://graph.instagram.com/" + graphVersion + "/";
    const call = async (path: string, params: Record<string, string>) => {
      const form = new URLSearchParams({ ...params, access_token: accessToken });
      const res = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error?.message || "Instagram API xatosi");
      return data;
    };
    const caption = [
      "📱 " + String(p.name),
      p.storage ? "💾 Xotira: " + p.storage : "",
      p.battery ? "🔋 Batareya: " + p.battery : "",
      p.sim_esim ? "📶 SIM: " + p.sim_esim : "",
      p.condition ? "✨ Holati: " + p.condition : "",
      p.color ? "🎨 Rang: " + p.color : "",
      p.region ? "🌍 Region: " + p.region : "",
      p.price ? "💵 Narxi: " + p.price : "",
      p.description ? "📝 " + p.description : "",
      "",
      "🏬 TELCOMFORT · Namangan Chorsu, Sultan Telefon Markazi, kirganda o‘ngdan 2-do‘kon",
      "📞 33-690-22-55",
      "🌐 telcomfort.uz",
      "",
      "#TELCOMFORT #Namangan #iPhone #Telefon",
    ].filter(Boolean).join("\n").slice(0, 2200);

    let creation;
    if (images.length === 1) {
      creation = await call(instagramUserId + "/media", { image_url: images[0], caption });
    } else {
      const childIds: string[] = [];
      for (const imageUrl of images) {
        const child = await call(instagramUserId + "/media", { image_url: imageUrl, is_carousel_item: "true" });
        if (!child.id) throw new Error("Instagram rasm konteynerini yaratmadi.");
        childIds.push(child.id);
      }
      creation = await call(instagramUserId + "/media", { media_type: "CAROUSEL", children: childIds.join(","), caption });
    }
    if (!creation?.id) throw new Error("Instagram post konteyneri yaratilmadi.");
    let status = "IN_PROGRESS";
    for (let i = 0; i < 10; i++) {
      const checkUrl = base + creation.id + "?fields=status_code&access_token=" + encodeURIComponent(accessToken);
      const checkRes = await fetch(checkUrl);
      const check = await checkRes.json();
      if (!checkRes.ok || check.error) throw new Error(check.error?.message || "Post holatini tekshirib bo‘lmadi.");
      status = check.status_code || "IN_PROGRESS";
      if (status === "FINISHED") break;
      if (status === "ERROR" || status === "EXPIRED") throw new Error("Instagram rasmni qayta ishlay olmadi: " + status);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    if (status !== "FINISHED") throw new Error("Instagram post tayyor bo‘lishini kutish vaqti tugadi.");
    const published = await call(instagramUserId + "/media_publish", { creation_id: creation.id });
    if (!published?.id) throw new Error("Instagram postni e’lon qilmadi.");
    return reply({ ok: true, id: published.id, message: "Instagram’ga e’lon yuborildi." });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Noma’lum xato" }, 500);
  }
});
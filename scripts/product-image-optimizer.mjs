import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Supabase worker credentials are missing");

const db = createClient(url, key, { auth: { persistSession: false } });
const PAGE = 25;
const cache = new Map();

function normalizeTitle(value) {
  let s = String(value ?? "").trim().replace(/\s+/g, " ");
  const letters = s.replace(/[^A-Za-zА-Яа-яЁёЎўҚқҒғҲҳ]/g, "");
  if (letters && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
    s = s.toLowerCase().replace(/(^|[\s-])([a-zа-яёўқғҳ])/g, (_, sep, ch) => sep + ch.toUpperCase());
    s = s.replace(/\bIphone\b/gi, "iPhone").replace(/\b5g\b/gi, "5G");
  }
  return s;
}

async function optimize(urlValue) {
  if (!urlValue || !urlValue.includes("/storage/v1/object/public/product-images/")) return { url: urlValue, skipped: true };
  if (cache.has(urlValue)) return await cache.get(urlValue);
  const task = (async () => {
    const response = await fetch(urlValue);
    if (!response.ok) throw new Error("Image download HTTP " + response.status);
    const input = Buffer.from(await response.arrayBuffer());
    const type = response.headers.get("content-type") || "";
    if (!type.startsWith("image/") || type.includes("gif") || type.includes("svg") || /\.webp(?:[?#]|$)/i.test(urlValue)) {
      return { url: urlValue, skipped: true };
    }
    const image = sharp(input, { limitInputPixels: 300000000, failOn: "none" });
    const meta = await image.metadata();
    if (!meta.width || !meta.height || meta.width < 100 || meta.height < 100) {
      return { url: urlValue, skipped: true };
    }
    let output = await image.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
    if (output.length > 2 * 1024 * 1024) {
      const smaller = await sharp(input, { limitInputPixels: 300000000, failOn: "none" }).rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 68, effort: 4 }).toBuffer();
      if (smaller.length < output.length) output = smaller;
    }
    if (output.length >= input.length) return { url: urlValue, skipped: true };
    const path = "optimized/" + Date.now() + "-" + Math.random().toString(36).slice(2) + ".webp";
    const { error } = await db.storage.from("product-images").upload(path, output, {
      upsert: false, contentType: "image/webp", cacheControl: "31536000"
    });
    if (error) throw error;
    return { url: db.storage.from("product-images").getPublicUrl(path).data.publicUrl, skipped: false };
  })();
  cache.set(urlValue, task);
  return await task;
}

const { data: jobs, error: jobsError } = await db.from("product_image_jobs")
  .select("*").in("status", ["queued", "running"]).order("created_at", { ascending: true }).limit(1);
if (jobsError) throw jobsError;
const job = jobs?.[0];
if (!job) {
  console.log("No pending image optimization jobs.");
  process.exit(0);
}

await db.from("product_image_jobs").update({ status: "running", updated_at: new Date().toISOString() }).eq("id", job.id);
let cursor = Number(job.cursor || 0);
let total = Number(job.total || 0);
let updated = Number(job.updated_count || 0);
let skipped = Number(job.skipped_count || 0);
let failed = Number(job.failed_count || 0);

if (!total) {
  const { count, error } = await db.from("products").select("id", { count: "exact", head: true });
  if (error) throw error;
  total = Number(count || 0);
  await db.from("product_image_jobs").update({ total }).eq("id", job.id);
}

while (cursor < total) {
  const { data: rows, error } = await db.from("products").select("id,name,image_urls,image_url")
    .order("created_at", { ascending: true }).range(cursor, Math.min(cursor + PAGE - 1, total - 1));
  if (error) throw error;
  if (!rows?.length) break;

  for (const product of rows) {
    const normalizedName = normalizeTitle(product.name);
    const urls = Array.isArray(product.image_urls) && product.image_urls.length
      ? product.image_urls : (product.image_url ? [product.image_url] : []);
    const next = [];
    let imagesChanged = false;
    for (const sourceUrl of urls) {
      try {
        const result = await optimize(sourceUrl);
        next.push(result.url);
        if (result.url !== sourceUrl) imagesChanged = true;
        if (result.skipped) skipped++;
      } catch (error) {
        failed++;
        next.push(sourceUrl);
        console.error("Image failed", product.id, String(error));
      }
    }
    const payload = {};
    if (imagesChanged) {
      payload.image_urls = next;
      payload.image_url = next[0] || null;
    }
    if (normalizedName !== product.name) payload.name = normalizedName;
    if (Object.keys(payload).length) {
      const { error: updateError } = await db.from("products").update(payload).eq("id", product.id);
      if (updateError) {
        failed++;
        console.error("Product update failed", product.id, updateError.message);
      } else updated++;
    }
    cursor++;
    const { error: progressError } = await db.from("product_image_jobs").update({
      cursor, total, updated_count: updated, skipped_count: skipped, failed_count: failed,
      updated_at: new Date().toISOString()
    }).eq("id", job.id);
    if (progressError) throw progressError;
    console.log("TELCOMFORT image job", job.id, cursor + "/" + total);
  }
}

await db.from("product_image_jobs").update({
  status: "completed", cursor, total, updated_count: updated, skipped_count: skipped,
  failed_count: failed, finished_at: new Date().toISOString(), updated_at: new Date().toISOString()
}).eq("id", job.id);
console.log(JSON.stringify({ job: job.id, total, updated, skipped, failed }));

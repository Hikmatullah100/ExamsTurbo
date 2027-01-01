// Load the current vendor directory from Supabase; static vendor data is only an initial placeholder.
import { supabaseClient } from "./supabase.js";

// exam-public.js reviews ke liye isi client ko use karta hai
window.supabaseClient = supabaseClient;

function rootAssetUrl(value, fallback) {
  const url = String(value || "").trim();
  if (!url) return fallback;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(url)) return url;
  return `/${url.replace(/^(?:\.\.\/|\.\/)+/, "")}`;
}

async function fetchAll(makeQuery) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await makeQuery().range(from, from + 999);
    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < 1000) return all;
  }
}

function toVendor(row) {
  return {
    id: row.id,
    slug: row.slug || row.id,
    name: row.name,
    sortName: row.sort_name || undefined,
    officialUrl: row.official_url,
    libraryUrl: row.official_url,
    // No logo set in the admin panel: use the bundled file named after the vendor id.
    logoUrl: rootAssetUrl(
      row.logo_url,
      `/assets/vendor-logos/${encodeURIComponent(row.id)}.webp`,
    ),
    logoText: row.logo_text,
    category: (row.categories && row.categories[0]) || "Vendor Directory",
    categories: row.categories || [],
    showInMarquee: !!row.show_in_marquee,
    description: row.description,
    certifications: (row.certifications || []).map((c) => ({
      id: c.id,
      name: c.name,
      code: c.code || "",
      credentialCode: c.credential_code || "",
      description: c.description,
      level: c.level,
      officialUrl: c.official_url,
      vendorId: row.id,
      vendorName: row.name,
      categories: c.categories || [],
    })),
    exams: [],
  };
}

async function loadVendors() {
  const cacheKey = "examsTurboVendors:v2";
  const cacheMaxAge = 5 * 60 * 1000;
  try {
    const cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
    if (
      cached &&
      Date.now() - Number(cached.savedAt || 0) < cacheMaxAge &&
      Array.isArray(cached.data)
    ) {
      window.VENDORS = cached.data.map(toVendor);
      return;
    }
  } catch {}

  const data = await fetchAll(() =>
    supabaseClient
      .from("vendors")
      .select(
        "id,name,sort_name,official_url,logo_url,logo_text,categories,description,show_in_marquee,certifications(*)",
      )
      .order("name")
      .order("id"),
  );
  try {
    sessionStorage.setItem(
      cacheKey,
      JSON.stringify({ savedAt: Date.now(), data }),
    );
  } catch {}
  window.VENDORS = data.map(toVendor);
}

try {
  await loadVendors();
} catch (error) {
  console.warn("Supabase vendors load failed; showing available placeholder data:", error);
} finally {
  window.__resolveData?.();
}

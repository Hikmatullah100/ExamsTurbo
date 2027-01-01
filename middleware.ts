// Runs on Vercel before an exam page is sent. The exam pages are static files, so the
// meta title / description / keywords published in Admin > Exam Content are put into the
// HTML here. Google and link previews then get them without rebuilding the pages.
// If anything goes wrong, the normal static page is served.

export const config = {
  runtime: "nodejs",
  matcher: ["/vendors/:vendor/:exam([a-z0-9-]+)", "/vendors/:vendor/:exam([a-z0-9-]+)/"],
};

// Public (publishable) key, the same one the website uses in js/supabase.js.
const SUPABASE_URL = "https://zfmjphrmmomqetwybnvf.supabase.co";
const SUPABASE_KEY = "sb_publishable_3E-kU_72T0qqWQ7bFEyTaQ_NHKqGCzK";
const CACHE_MS = 60 * 1000;
const TIMEOUT_MS = 2000;

type Meta = { title: string; description: string; keywords: string };
type VendorMeta = { at: number; exams: Map<string, Meta> };

const cache = new Map<string, VendorMeta>();

const clean = (value: unknown): string => String(value ?? "").trim();

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Published meta of one vendor's exams, kept for a minute.
async function vendorMeta(vendor: string): Promise<Map<string, Meta>> {
  const saved = cache.get(vendor);
  if (saved && Date.now() - saved.at < CACHE_MS) return saved.exams;

  const query = new URLSearchParams({
    select: "exam_id,meta_title,meta_description,meta_keywords,exams!inner(vendor_id)",
    status: "eq.published",
    "exams.vendor_id": `eq.${vendor}`,
    or: "(meta_title.not.is.null,meta_description.not.is.null,meta_keywords.not.is.null)",
  });
  const response = await fetch(`${SUPABASE_URL}/rest/v1/exam_content?${query}`, {
    headers: { apikey: SUPABASE_KEY },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Supabase answered ${response.status}`);

  const rows = (await response.json()) as Array<Record<string, unknown>>;
  const exams = new Map<string, Meta>();
  for (const row of rows) {
    exams.set(String(row.exam_id), {
      title: clean(row.meta_title),
      description: clean(row.meta_description),
      keywords: clean(row.meta_keywords),
    });
  }
  if (cache.size > 1000) cache.clear();
  cache.set(vendor, { at: Date.now(), exams });
  return exams;
}

function setMeta(html: string, attribute: string, value: string): string {
  const tag = `<meta ${attribute} content="${escapeHtml(value)}" />`;
  const existing = new RegExp(`<meta ${attribute} content="[^"]*"\\s*/?>`);
  return existing.test(html)
    ? html.replace(existing, () => tag)
    : html.replace("</head>", () => `  ${tag}\n  </head>`);
}

function applyMeta(html: string, meta: Meta): string {
  let page = html;
  if (meta.title) {
    page = page.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(meta.title)}</title>`);
    page = setMeta(page, 'property="og:title"', meta.title);
    page = setMeta(page, 'name="twitter:title"', meta.title);
  }
  if (meta.description) {
    page = setMeta(page, 'name="description"', meta.description);
    page = setMeta(page, 'property="og:description"', meta.description);
    page = setMeta(page, 'name="twitter:description"', meta.description);
  }
  if (meta.keywords) page = setMeta(page, 'name="keywords"', meta.keywords);
  return page;
}

// Returning nothing lets Vercel serve the static file as usual.
export default async function middleware(request: Request): Promise<Response | undefined> {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") return undefined;
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/vendors\/([a-z0-9-]+)\/([a-z0-9-]+)\/?$/);
    if (!match) return undefined;

    const exams = await vendorMeta(match[1]);
    if (!exams.size) return undefined;

    // The index.html address is outside the matcher, so this does not call itself.
    const source = await fetch(new URL(`/vendors/${match[1]}/${match[2]}/index.html`, url), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!source.ok) return undefined;
    const html = await source.text();
    const examId = html.match(/EXAM_PAGE_DATA = \{"exam":\{"id":"([^"]+)"/)?.[1];
    const meta = examId ? exams.get(examId) : undefined;
    if (!meta) return undefined;

    return new Response(request.method === "HEAD" ? null : applyMeta(html, meta), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
      },
    });
  } catch (error) {
    console.error("Exam meta could not be applied:", error);
    return undefined;
  }
}

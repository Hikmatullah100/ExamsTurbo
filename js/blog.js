// Blog: posts Supabase (blog_posts table) se aate hain.
// /blog/ par list + category filter, /blog/<slug> par poora article (vercel.json isay blog-post.html se dikhata hai).
import { supabaseClient as sb } from "./supabase.js";
import { mountEngagement } from "./blog-engagement.js";

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const rootAssetUrl = (value) => {
  const url = String(value || "").trim();
  if (!url || /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(url)) return url;
  return `/${url.replace(/^(?:\.\.\/|\.\/)+/, "")}`;
};

const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

function iconFor(category = "") {
  const c = category.toLowerCase();
  if (c.includes("cloud")) return "fa-cloud";
  if (c.includes("secur")) return "fa-shield-halved";
  if (c.includes("career")) return "fa-briefcase";
  if (c.includes("study")) return "fa-book-open";
  return "fa-compass";
}

const fallbackCover = (post) =>
  `<div class="blogx-cover-art"><i class="fa-solid ${iconFor(post.category)}"></i></div>`;

const coverHTML = (post) =>
  post.cover_image
    ? `<img src="${esc(rootAssetUrl(post.cover_image))}" alt="${esc(post.title)}" loading="lazy" decoding="async" data-cover>`
    : fallbackCover(post);

const metaLine = (post) =>
  `<time datetime="${esc(post.published_at)}">${esc(fmtDate(post.published_at))}</time>${
    post.author ? ` · ${esc(post.author)}` : ""
  }`;

const looksLikeHtml = (value) =>
  /<\s*(?:p|br|h[1-6]|ul|ol|li|blockquote|pre|code|a|strong|em|u|s|img)\b/i.test(
    value,
  );

const plainTextToHtml = (value) =>
  String(value || "")
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split("\n")
        .map((line) => esc(line))
        .join("<br>"),
    )
    .filter(Boolean)
    .map((paragraph) => `<p>${paragraph}</p>`)
    .join("");

function sanitizePostContent(value) {
  const raw = String(value || "");
  if (!window.DOMPurify) {
    throw new Error("Content sanitizer is unavailable.");
  }
  const clean = window.DOMPurify.sanitize(
    looksLikeHtml(raw) ? raw : plainTextToHtml(raw),
    {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["script", "iframe", "object", "embed", "style"],
      ALLOWED_URI_REGEXP:
        /^(?:(?:https?|mailto):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
    },
  );
  const template = document.createElement("template");
  template.innerHTML = clean;
  template.content.querySelectorAll("a").forEach((link) => {
    const href = link.getAttribute("href") || "";
    if (!/^(?:https?:\/\/|mailto:)/i.test(href)) {
      link.removeAttribute("href");
    }
    if (link.target === "_blank") {
      link.rel = "noopener noreferrer";
    }
  });
  template.content.querySelectorAll("img").forEach((image) => {
    image.loading = "lazy";
    image.decoding = "async";
  });
  return template.innerHTML;
}

const articlePath = (slug) => `/blog/${encodeURIComponent(slug)}`;

// /blog/<slug>, or the older /blog-post.html?slug=<slug> links
function requestedSlug() {
  const match = window.location.pathname.match(/^\/blog\/([^/]+)\/?$/);
  if (!match) return new URLSearchParams(window.location.search).get("slug");
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/* ---------------- LIST PAGE ---------------- */
async function initList() {
  const grid = document.getElementById("blogGrid");
  const filters = document.getElementById("blogFilters");
  if (!grid || !filters) return;

  let posts = [];
  let active = "All";

  function renderFilters() {
    const categories = ["All", ...new Set(posts.map((p) => p.category))];
    filters.innerHTML = categories
      .map(
        (c) =>
          `<button type="button" class="category-filter-btn ${c === active ? "active" : ""}" data-category="${esc(c)}" aria-pressed="${c === active}">${esc(c)}</button>`,
      )
      .join("");
  }

  function renderGrid() {
    const shown =
      active === "All" ? posts : posts.filter((p) => p.category === active);
    grid.innerHTML = shown.length
      ? shown
          .map(
            (p) => `
        <a class="blogx-card" href="${esc(articlePath(p.slug))}" aria-label="Read ${esc(p.title)}">
          <div class="blogx-cover">${coverHTML(p)}<span class="blogx-tag">${esc(p.category)}</span></div>
          <div class="blogx-body">
            <h3>${esc(p.title)}</h3>
            <p>${esc(p.excerpt)}</p>
            <div class="blogx-meta">${metaLine(p)}</div>
          </div>
        </a>`,
          )
          .join("")
      : `<p class="blogx-status">No articles in this category yet.</p>`;
  }

  filters.addEventListener("click", (event) => {
    const button = event.target.closest("[data-category]");
    if (!button) return;
    active = button.dataset.category;
    renderFilters();
    renderGrid();
  });

  // Agar cover image load na ho to default art dikhao
  grid.addEventListener(
    "error",
    (event) => {
      const img = event.target;
      if (img.tagName !== "IMG" || img.dataset.cover === undefined) return;
      const art = document.createElement("div");
      art.className = "blogx-cover-art";
      art.innerHTML = '<i class="fa-solid fa-book-open"></i>';
      img.replaceWith(art);
    },
    true,
  );

  const { data, error } = await sb
    .from("blog_posts")
    .select("slug,title,excerpt,category,cover_image,author,published_at")
    .eq("is_published", true)
    .order("published_at", { ascending: false });

  if (error) {
    console.error("Blog load failed:", error);
    grid.innerHTML = `<p class="blogx-status">Articles could not be loaded right now. Please try again later.</p>`;
    return;
  }
  posts = data || [];
  renderFilters();
  renderGrid();
}

/* ---------------- ARTICLE PAGE ---------------- */
async function initPost() {
  const root = document.getElementById("postContent");
  if (!root) return;

  const slug = requestedSlug();
  const notFound = () => {
    document.title = "Article Not Found | ExamsTurbo";
    root.innerHTML = `
      <div class="blogx-status">
        <h1 style="font-size:28px">Article not found</h1>
        <p>This article may have been moved or is not published.</p>
        <a class="btn btn-orange" href="/blog/">Back to all articles</a>
      </div>`;
  };
  if (!slug) return notFound();

  const { data: post, error } = await sb
    .from("blog_posts")
    .select("*")
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle();

  if (error) {
    console.error("Article load failed:", error);
    root.innerHTML = `<p class="blogx-status">The article could not be loaded right now. Please try again later.</p>`;
    return;
  }
  if (!post) return notFound();

  // Older links keep working, but the address bar and search engines get the clean URL.
  const path = articlePath(post.slug);
  if (window.location.pathname !== path) {
    window.history.replaceState(null, "", path + window.location.hash);
  }
  const canonical = document.createElement("link");
  canonical.rel = "canonical";
  canonical.href = `https://www.examsturbo.com${path}`;
  document.head.append(canonical);

  document.title = `${post.title} | ExamsTurbo`;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.content = post.excerpt;

  let content;
  try {
    content = sanitizePostContent(post.content);
  } catch (error) {
    console.error("Article content could not be sanitized:", error);
    root.innerHTML = `<p class="blogx-status">The article could not be displayed safely. Please try again later.</p>`;
    return;
  }
  const coverImage = rootAssetUrl(post.cover_image);

  root.innerHTML = `
    <a class="text-link" href="/blog/"><i class="fa-solid fa-arrow-left me-1"></i> All articles</a>
    <div class="blogx-article-head">
      <span class="blogx-tag static">${esc(post.category)}</span>
      <h1>${esc(post.title)}</h1>
      <div class="blogx-meta">${metaLine(post)}</div>
    </div>
    ${coverImage ? `<img class="blogx-article-cover" src="${esc(coverImage)}" alt="${esc(post.title)}" decoding="async">` : ""}
    <div class="blogx-article-body">${content}</div>
    <p class="blogx-disclaimer">Articles are general guidance; verify program specifics with official providers.</p>`;
  mountEngagement(root, post).catch((engageError) =>
    console.error("Blog engagement failed:", engageError),
  );
}

initList();
initPost();

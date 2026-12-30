// Announcement bar shown at the top of every page (Supabase table: announcements).
// The bar stays hidden unless an enabled announcement is inside its scheduled time window.
// The admin panel uses renderAnnouncement() too, so its live preview matches the website.
export const THEME_BG = "#102f4f";
export const THEME_TEXT = "#ffffff";

const HEX = /^#[0-9a-f]{6}$/i;
const STYLE = `
  .ann-bar { display: block; background: var(--ann-bg); color: var(--ann-text); font-family: "Inter", sans-serif; letter-spacing: 0; }
  .ann-bar .ann-inner { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 8px 20px; min-height: 44px; padding: 8px 16px; text-align: center; }
  .ann-bar .ann-label { font-size: 12px; font-weight: 800; letter-spacing: 1.2px; text-transform: uppercase; }
  .ann-bar .ann-label i { color: #ff9a2e; margin-right: 7px; }
  .ann-bar .ann-label + .ann-main { border-left: 1px solid rgba(255, 154, 46, .55); padding-left: 20px; }
  .ann-bar .ann-main { display: grid; justify-items: center; gap: 3px; min-width: 0; overflow-wrap: anywhere; }
  .ann-bar .ann-title { font-size: 15px; font-weight: 800; line-height: 1.3; }
  .ann-bar .ann-message { font-size: 13px; font-weight: 500; line-height: 1.4; }
  .ann-bar .ann-coupon { border: 1px dashed #ff9a2e; border-radius: 6px; background: transparent; color: inherit; padding: 3px 10px; font-size: 12px; font-weight: 800; letter-spacing: .6px; cursor: pointer; }
  .ann-bar .ann-coupon span { margin-left: 8px; font-weight: 600; opacity: .85; }
  .ann-bar .ann-button { display: inline-block; border-radius: 6px; background: #ff7a00; color: #071a2f; padding: 7px 14px; font-size: 13px; font-weight: 800; text-decoration: none; }
  .ann-bar .ann-button:hover, .ann-bar .ann-button:focus-visible { background: #ff9a2e; color: #071a2f; }
  @media (max-width: 767px) {
    .ann-bar .ann-inner { flex-direction: column; gap: 6px; }
    .ann-bar .ann-label { font-size: 11px; }
    .ann-bar .ann-label + .ann-main { border-left: 0; padding-left: 0; }
  }`;

// Only http(s) links and links inside this site are allowed.
export function safeUrl(value) {
  const url = String(value ?? "").trim();
  if (/^https?:\/\//i.test(url)) return url;
  if (!url || url.startsWith("//") || !/^[a-z0-9_\-./#?=&%]+$/i.test(url)) return "";
  return /^[/#?]/.test(url) ? url : `/${url}`;
}

export function isLive(row, now = Date.now()) {
  if (!row || row.is_active !== true) return false;
  if (row.starts_at && new Date(row.starts_at).getTime() > now) return false;
  if (row.ends_at && new Date(row.ends_at).getTime() <= now) return false;
  return true;
}

function node(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

export function renderAnnouncement(bar, row) {
  if (!document.getElementById("announcementStyles")) {
    const style = document.createElement("style");
    style.id = "announcementStyles";
    style.textContent = STYLE;
    document.head.append(style);
  }
  bar.style.setProperty("--ann-bg", HEX.test(row.bg_color || "") ? row.bg_color : THEME_BG);
  bar.style.setProperty("--ann-text", HEX.test(row.text_color || "") ? row.text_color : THEME_TEXT);

  const inner = node("div", "ann-inner");
  if (row.label) {
    const label = node("span", "ann-label");
    const icon = node("i", "fa-solid fa-bullhorn");
    icon.setAttribute("aria-hidden", "true");
    label.append(icon, row.label);
    inner.append(label);
  }

  const main = node("div", "ann-main");
  if (row.title) main.append(node("strong", "ann-title", row.title));
  if (row.message) main.append(node("span", "ann-message", row.message));
  if (row.coupon_code) {
    const coupon = node("button", "ann-coupon", row.coupon_code);
    coupon.type = "button";
    const hint = node("span", "", "COPY CODE");
    coupon.append(hint);
    coupon.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(row.coupon_code);
        hint.textContent = "COPIED!";
      } catch {
        hint.textContent = "COPY MANUALLY";
      }
      setTimeout(() => (hint.textContent = "COPY CODE"), 2000);
    });
    main.append(coupon);
  }
  if (main.childNodes.length) inner.append(main);

  const url = safeUrl(row.link_url);
  if (row.link_text && url) {
    const link = node("a", "ann-button", row.link_text);
    link.href = url;
    inner.append(link);
  }
  bar.replaceChildren(inner);
  bar.classList.add("ann-bar");
}

export async function initAnnouncement() {
  const bar = document.querySelector(".promo-bar");
  if (!bar) return;
  const { supabaseClient } = await import("./supabase.js");
  const { data, error } = await supabaseClient
    .from("announcements")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });
  if (error) {
    console.warn("Announcement could not be loaded:", error);
    return;
  }
  const row = (data || []).find((item) => isLive(item));
  if (row) renderAnnouncement(bar, row);
}

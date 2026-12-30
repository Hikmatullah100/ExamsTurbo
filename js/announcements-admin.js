// Admin > Announcements: one campaign form with a live preview.
// The website shows a single bar, so enabling this campaign disables any other announcement row.
import { THEME_BG, THEME_TEXT, isLive, renderAnnouncement, safeUrl } from "./announcement.js";

const COLUMNS =
  "id,label,title,message,link_text,link_url,coupon_code,bg_color,text_color,starts_at,ends_at,is_active,sort_order,created_at";
const HEX = /^#[0-9a-f]{6}$/i;
const pad = (n) => String(n).padStart(2, "0");

function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function errorText(error) {
  return ["42703", "PGRST204"].includes(error.code)
    ? "The database needs an update first: run sql/16-announcement-campaign.sql in the Supabase SQL Editor, then press Refresh."
    : error.message;
}

const card = (icon, title, hint, body, extra = "") => `
  <section class="adm-card mb-3">
    <div class="d-flex justify-content-between align-items-center gap-3 p-3 border-bottom border-secondary-subtle">
      <div class="d-flex align-items-center gap-3">
        <i class="fa-solid ${icon}" style="color:#ff7a00" aria-hidden="true"></i>
        <div><h3 class="h6 mb-0">${title}</h3><div class="text-secondary small">${hint}</div></div>
      </div>${extra}
    </div>
    <div class="p-3">${body}</div>
  </section>`;

const colorField = (id, label) => `
  <div class="col-md-6">
    <label class="form-label" for="${id}">${label}</label>
    <div class="input-group">
      <input class="form-control form-control-color" type="color" id="${id}Pick" aria-label="${label} picker" />
      <input class="form-control" id="${id}" maxlength="7" autocomplete="off" />
    </div>
  </div>`;

const MARKUP = `
  <form class="mx-auto" id="anForm" style="max-width: 860px" novalidate>
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <div>
        <div class="small fw-bold" style="color:#ff7a00">MARKETING &amp; PROMOTIONS</div>
        <h2 class="h3 mb-0">Announcements</h2>
        <div class="text-secondary small">Manage your website announcement bar and promotional campaigns.</div>
      </div>
      <button type="button" class="btn btn-sm btn-outline-light" id="anRefresh"><i class="fa-solid fa-rotate me-1" aria-hidden="true"></i> Refresh</button>
    </div>
    ${card("fa-bullhorn", "Campaign Status", "Control announcement visibility across your website.",
      `<div class="alert mb-0 py-2" id="anStatus" role="status"></div>`,
      `<div class="form-check form-switch mb-0">
        <input class="form-check-input" type="checkbox" role="switch" id="anActive" />
        <label class="form-check-label small" for="anActive">Enabled</label>
      </div>`)}
    ${card("fa-font", "Announcement Content", "Configure the promotional text visitors will see.", `
      <label class="form-label" for="anLabel">Campaign label</label>
      <input class="form-control" id="anLabel" maxlength="60" />
      <div class="form-text mb-3">Example: BLACK FRIDAY, LIMITED OFFER, HOLIDAY SALE</div>
      <label class="form-label" for="anTitle">Announcement title</label>
      <input class="form-control" id="anTitle" maxlength="150" />
      <div class="ec-counter mb-2" data-count="anTitle"></div>
      <label class="form-label" for="anMessage">Announcement message *</label>
      <textarea class="form-control" id="anMessage" rows="3" maxlength="200"></textarea>
      <div class="ec-counter" data-count="anMessage"></div>
      <div class="form-text mb-3">Keep the message concise for desktop and mobile visitors.</div>
      <div class="row g-3 mb-3">
        <div class="col-md-6">
          <label class="form-label" for="anButtonText">Button text</label>
          <input class="form-control" id="anButtonText" maxlength="40" />
        </div>
        <div class="col-md-6">
          <label class="form-label" for="anButtonUrl">Button destination URL</label>
          <input class="form-control" id="anButtonUrl" />
          <div class="form-text">Example: /vendors/ or https://example.com</div>
        </div>
      </div>
      <label class="form-label" for="anCoupon">Announcement coupon</label>
      <select class="form-select" id="anCoupon"></select>
      <div class="form-text" id="anCouponHint">Only active coupons are available.</div>`)}
    ${card("fa-palette", "Appearance", "Customize the announcement bar colors.",
      `<div class="row g-3">${colorField("anBg", "Background color")}${colorField("anText", "Text color")}</div>`,
      `<button type="button" class="btn btn-sm btn-outline-light" id="anTheme">Use theme colors</button>`)}
    ${card("fa-calendar-days", "Campaign Schedule", "Automatically show and hide the announcement.", `
      <div class="row g-3">
        <div class="col-md-6">
          <label class="form-label" for="anStart">Start date &amp; time</label>
          <input class="form-control" id="anStart" type="datetime-local" />
          <div class="form-text">Leave empty to start immediately.</div>
        </div>
        <div class="col-md-6">
          <label class="form-label" for="anEnd">End date &amp; time</label>
          <input class="form-control" id="anEnd" type="datetime-local" />
          <div class="form-text">Leave empty for no automatic expiry.</div>
        </div>
      </div>
      <div class="form-text mt-2">Dates use your computer's local time.</div>`)}
    ${card("fa-eye", "Live Preview", "Preview updates as you edit the campaign.",
      `<div id="anPreview" class="rounded overflow-hidden"></div>`)}
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 pb-4">
      <span class="small text-warning" id="anFeedback" role="status"></span>
      <button type="submit" class="btn btn-orange" id="anSave"><i class="fa-solid fa-floppy-disk me-1" aria-hidden="true"></i> Save Announcement</button>
    </div>
  </form>`;

export function initAnnouncementsAdmin({ sb }) {
  const root = document.getElementById("viewAnnouncements");
  root.innerHTML = MARKUP;
  const $ = (id) => document.getElementById(id);
  let row = null; // saved row, null when nothing exists yet
  let dirty = false;

  const feedback = (text) => ($("anFeedback").textContent = text || "");
  const setBusy = (busy) => {
    $("anSave").disabled = busy;
    $("anActive").disabled = busy;
    $("anRefresh").disabled = busy;
  };
  const text = (id) => $(id).value.trim() || null;
  const iso = (id) => ($(id).value ? new Date($(id).value).toISOString() : null);

  function collect() {
    return {
      label: text("anLabel"),
      title: text("anTitle"),
      message: text("anMessage"),
      link_text: text("anButtonText"),
      link_url: text("anButtonUrl"),
      coupon_code: $("anCoupon").value || null,
      bg_color: text("anBg"),
      text_color: text("anText"),
      starts_at: iso("anStart"),
      ends_at: iso("anEnd"),
      is_active: $("anActive").checked,
    };
  }

  function showStatus() {
    const box = $("anStatus");
    let state = ["secondary", "Announcement is disabled", "No bar is shown on the website."];
    if (row?.is_active) {
      if (isLive(row)) {
        state = ["success", "Announcement is enabled", "The bar is showing on the website now."];
      } else if (row.ends_at && new Date(row.ends_at) <= new Date()) {
        state = ["warning", "Announcement has ended", "The end date has passed, so no bar is shown."];
      } else {
        state = ["info", "Announcement is scheduled", "The bar will appear at its start date."];
      }
    }
    box.className = `alert alert-${state[0]} mb-0 py-2`;
    box.innerHTML = `<strong>${state[1]}</strong><div class="small">${state[2]}</div>`;
  }

  function refreshPreview() {
    root.querySelectorAll("[data-count]").forEach((el) => {
      const field = $(el.dataset.count);
      el.textContent = `${field.value.length}/${field.maxLength}`;
    });
    renderAnnouncement($("anPreview"), collect());
  }

  async function loadCoupons(selected) {
    const select = $("anCoupon");
    select.replaceChildren(new Option("No coupon", ""));
    const { data, error } = await sb.from("coupons").select("code,percent,is_active").order("code");
    $("anCouponHint").textContent = error
      ? `Coupons could not be loaded: ${error.message}`
      : "Only active coupons are available.";
    (data || [])
      .filter((coupon) => coupon.is_active)
      .forEach((coupon) =>
        select.append(new Option(`${coupon.code} (${coupon.percent}% OFF)`, coupon.code)),
      );
    if (selected && ![...select.options].some((o) => o.value === selected)) {
      select.append(new Option(`${selected} (not active)`, selected));
    }
    select.value = selected || "";
  }

  function setColor(id, value) {
    $(id).value = value;
    $(`${id}Pick`).value = value;
  }

  async function load() {
    setBusy(true);
    feedback("Loading...");
    try {
      const { data, error } = await sb
        .from("announcements")
        .select(COLUMNS)
        .order("is_active", { ascending: false })
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      row = data?.[0] || null;
      $("anLabel").value = row?.label || "";
      $("anTitle").value = row?.title || "";
      $("anMessage").value = row?.message || "";
      $("anButtonText").value = row?.link_text || "";
      $("anButtonUrl").value = row?.link_url || "";
      setColor("anBg", HEX.test(row?.bg_color || "") ? row.bg_color : THEME_BG);
      setColor("anText", HEX.test(row?.text_color || "") ? row.text_color : THEME_TEXT);
      $("anStart").value = toLocalInput(row?.starts_at);
      $("anEnd").value = toLocalInput(row?.ends_at);
      $("anActive").checked = row?.is_active === true;
      await loadCoupons(row?.coupon_code);
      dirty = false;
      feedback("");
    } catch (error) {
      console.error("Announcement load failed:", error);
      feedback(errorText(error));
    } finally {
      setBusy(false);
      showStatus();
      refreshPreview();
    }
  }

  async function disableOthers(id) {
    const { error } = await sb
      .from("announcements")
      .update({ is_active: false })
      .eq("is_active", true)
      .neq("id", id);
    if (error) throw error;
  }

  function validate(values) {
    if (!values.message) return ["anMessage", "Announcement message is required."];
    if (values.link_text && !values.link_url) return ["anButtonUrl", "Add a destination URL for the button."];
    if (values.link_url && !values.link_text) return ["anButtonText", "Add the button text, or clear the URL."];
    if (values.link_url && !safeUrl(values.link_url)) return ["anButtonUrl", "Use a site path such as /vendors/ or a full https:// link."];
    if (!HEX.test(values.bg_color || "")) return ["anBg", "Background color must look like #102f4f."];
    if (!HEX.test(values.text_color || "")) return ["anText", "Text color must look like #ffffff."];
    if (values.starts_at && values.ends_at && values.ends_at <= values.starts_at) return ["anEnd", "End date must be after the start date."];
    return null;
  }

  $("anForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = collect();
    const problem = validate(values);
    if (problem) {
      $(problem[0]).focus();
      return feedback(problem[1]);
    }
    setBusy(true);
    feedback("Saving...");
    try {
      const table = sb.from("announcements");
      const { data, error } = await (row
        ? table.update(values).eq("id", row.id)
        : table.insert(values)
      ).select(COLUMNS).single();
      if (error) throw error;
      row = data;
      dirty = false;
      if (row.is_active) await disableOthers(row.id);
      feedback("Announcement saved.");
    } catch (error) {
      console.error("Announcement save failed:", error);
      feedback(`Save failed: ${errorText(error)}`);
    } finally {
      setBusy(false);
      showStatus();
    }
  });

  // The switch works immediately for a saved campaign; other edits still need Save.
  $("anActive").addEventListener("change", async () => {
    const active = $("anActive").checked;
    if (!row) {
      dirty = true;
      return feedback("Fill in the announcement and press Save.");
    }
    setBusy(true);
    try {
      const { data, error } = await sb
        .from("announcements")
        .update({ is_active: active })
        .eq("id", row.id)
        .select(COLUMNS)
        .single();
      if (error) throw error;
      row = data;
      if (active) await disableOthers(row.id);
      feedback(`${active ? "Announcement enabled." : "Announcement disabled. The bar is hidden on the website."}${dirty ? " Your other changes are not saved yet." : ""}`);
    } catch (error) {
      console.error("Announcement status failed:", error);
      $("anActive").checked = row.is_active === true;
      feedback(`Could not change the status: ${errorText(error)}`);
    } finally {
      setBusy(false);
      showStatus();
    }
  });

  $("anForm").addEventListener("input", (event) => {
    if (event.target.id === "anActive") return;
    dirty = true;
    for (const id of ["anBg", "anText"]) {
      if (event.target.id === `${id}Pick`) $(id).value = event.target.value;
      else if (event.target.id === id && HEX.test($(id).value)) $(`${id}Pick`).value = $(id).value;
    }
    refreshPreview();
  });
  $("anTheme").addEventListener("click", () => {
    setColor("anBg", THEME_BG);
    setColor("anText", THEME_TEXT);
    dirty = true;
    refreshPreview();
  });
  $("anPreview").addEventListener("click", (event) => {
    if (event.target.closest("a")) event.preventDefault();
  });

  const canLeave = () => !dirty || confirm("You have unsaved announcement changes. Leave without saving?");
  $("anRefresh").addEventListener("click", () => canLeave() && load());

  return {
    async open() {
      root.hidden = false;
      await load();
    },
    close() {
      root.hidden = true;
      dirty = false;
    },
    canLeave,
  };
}

// Admin dashboard: Supabase login + admin check + add/edit/delete screens.
// Real protection comes from the database RLS policies (is_admin()); this page is only the interface.
import { supabaseClient as sb } from "./supabase.js";
import { initExamContent } from "./exam-content.js";
import { initExamReviews } from "./exam-reviews.js";
import { initContactMessages } from "./contact-messages.js";
import { initDashboard } from "./dashboard.js?v=20270102";
import { initOrders } from "./orders.js?v=20270102";
import { initAnnouncementsAdmin } from "./announcements-admin.js";
import { initQuestionsAdmin } from "./admin-questions.js";

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const BUCKET = "blog-covers";
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const TOPICS = ["Study Tips", "Success Story", "General", "Career Advice"];

async function fetchAll(makeQuery) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await makeQuery().range(from, from + 999);
    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < 1000) return all;
  }
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

const toggle = (field, onLabel, offLabel) => [
  { label: onLabel, when: (r) => !r[field], patch: { [field]: true } },
  { label: offLabel, when: (r) => !!r[field], patch: { [field]: false } },
];

// Typing in the source fields fills the target fields (like id/slug)
// until the admin edits a target by hand.
function autoFill(sources, targets, build) {
  const targetEls = targets.map((n) => $(`f_${n}`));
  const run = () => {
    const value = build(...sources.map((n) => $(`f_${n}`).value));
    targetEls.forEach((el) => {
      if (!el.dataset.touched) el.value = value;
    });
  };
  sources.forEach((n) => {
    const el = $(`f_${n}`);
    el.addEventListener("input", run);
    el.addEventListener("change", run);
  });
  targetEls.forEach((el) =>
    el.addEventListener("input", () => (el.dataset.touched = "1")),
  );
}

/* =====================================================
   SECTIONS: the layout of every screen is defined here
   fields: form inputs | cols: table columns
   ===================================================== */
const SECTIONS = [
  {
    key: "vendors",
    label: "Vendors",
    hint: "Certification vendors (for example, AACE International).",
    table: "vendors",
    order: ["name", true],
    search: ["name", "id"],
    canCreate: true,
    cols: [["name", "Name"], ["id", "ID"], ["categories", "Categories"], ["show_in_marquee", "Marquee"], ["official_url", "Website"]],
    fields: [
      { name: "name", label: "Vendor name", type: "text", required: true },
      { name: "id", label: "Vendor ID", type: "text", required: true, readonlyOnEdit: true, hint: "Lowercase letters and dashes, e.g. aace-international. Cannot be changed after creation." },
      { name: "sort_name", label: "Sort name", type: "text", hint: "Used for the A-Z filter. If empty, the name is used." },
      { name: "official_url", label: "Official website", type: "text", hint: "https://..." },
      { name: "logo_url", label: "Logo", type: "image", folder: "vendor" },
      { name: "logo_text", label: "Logo text", type: "text", hint: "Shown when the logo is missing or fails to load." },
      { name: "categories", label: "Categories", type: "array", hint: "Separate with commas." },
      { name: "description", label: "Description", type: "textarea", rows: 4 },
      { name: "content", label: "Popup content (shown below the exam list)", type: "richtext", hint: "Edit this text and press Save. If nothing has been written yet, you see the default text that the website shows. Delete everything to go back to the default." },
      { name: "show_in_marquee", label: "Show in home page marquee", type: "checkbox", hint: "Tick karne par ye vendor home page ke sliding marquee mein aayega." },
    ],
    onOpen: (row) => {
      if (!row) autoFill(["name"], ["id"], slugify);
    },
  },
  {
    key: "exams",
    label: "Exams",
    hint: "Add and manage exams here. They appear on the website automatically.",
    table: "exams",
    order: ["name", true],
    search: ["name", "exam_code", "vendor_id", "id"],
    canCreate: true,
    cols: [["name", "Exam"], ["vendor_id", "Vendor"], ["exam_code", "Code"], ["price", "Price"], ["sale_price", "Discount"], ["is_published", "Published"], ["updated_year", "Year"]],
    quick: toggle("is_published", "Publish", "Unpublish"),
    fields: [
      { name: "vendor_id", label: "Vendor", type: "select", required: true, optionsFrom: { table: "vendors", value: "id", label: "name" }, hint: "Create the vendor first in the Vendors screen." },
      { name: "exam_code", label: "Exam code", type: "text", required: true, hint: "For example PSP, CCP, SAA-C03." },
      { name: "name", label: "Exam title", type: "text", required: true, hint: "For example Planning & Scheduling Professional (PSP) Exam." },
      { name: "id", label: "Exam ID", type: "text", required: true, readonlyOnEdit: true, hint: "Generated from vendor + code. Cannot be changed after creation." },
      { name: "slug", label: "Slug", type: "text", hint: "If empty, the ID is used as the slug." },
      { name: "short_description", label: "Short description (shown on the card)", type: "textarea", rows: 2 },
      { name: "detail_description", label: "Detail description", type: "textarea", rows: 4 },
      { name: "question_count", label: "Question count", type: "text", hint: "For example 120+ Questions." },
      { name: "price", label: "Price ($)", type: "number", required: true, min: 0 },
      { name: "engine_enabled", label: "Enable Test Engine", type: "checkbox", default: true },
      { name: "simulator_price", label: "Simulator price ($)", type: "number", min: 0, hint: "Optional. Leave empty to use the configured default of $60." },
      { name: "bundle_price", label: "Bundle price ($)", type: "number", min: 0, hint: "Optional. Leave empty to use the configured default of $65." },
      { name: "sale_price", label: "Discount price ($)", type: "number", min: 0, hint: "Optional. Must be lower than the Price. The website shows the old price crossed out and charges this price. Leave empty for no discount." },
      { name: "updated_year", label: "Updated date", type: "monthyear", hint: "Pick a date from the calendar or press Today. It is saved as Day Month Year, for example 28 November 2026." },
      { name: "access_type", label: "Access type", type: "text", hint: "If empty, defaults to Instant Access." },
      { name: "cover_image", label: "Cover image", type: "image", folder: "exam" },
      { name: "is_published", label: "Published (visible on the website)", type: "checkbox", default: true },
    ],
    onOpen: (row) => {
      if (!row)
        autoFill(["vendor_id", "exam_code"], ["id", "slug"], (v, c) =>
          slugify(`${v} ${c}`),
        );
    },
  },
  {
    key: "community_posts",
    label: "Community posts",
    hint: "Approve new posts, edit them, or delete them.",
    table: "community_posts",
    order: ["created_at", false],
    canCreate: false,
    cols: [["title", "Title"], ["topic", "Topic"], ["author_name", "Author"], ["is_approved", "Approved"], ["created_at", "Created"]],
    quick: toggle("is_approved", "Approve", "Unapprove"),
    fields: [
      { name: "title", label: "Title", type: "text", required: true, max: 120 },
      { name: "topic", label: "Topic", type: "select", options: TOPICS },
      { name: "details", label: "Details", type: "textarea", rows: 5, required: true },
      { name: "is_approved", label: "Approved (visible to everyone)", type: "checkbox" },
    ],
  },
  {
    key: "community_replies",
    label: "Community replies",
    hint: "Hide wrong replies or delete them.",
    table: "community_replies",
    order: ["created_at", false],
    canCreate: false,
    cols: [["body", "Reply"], ["author_name", "Author"], ["is_approved", "Visible"], ["created_at", "Created"]],
    quick: toggle("is_approved", "Show", "Hide"),
    fields: [
      { name: "body", label: "Reply", type: "textarea", rows: 4, required: true },
      { name: "is_approved", label: "Visible (shown to everyone)", type: "checkbox" },
    ],
  },
  {
    key: "blog_posts",
    label: "Blog posts",
    hint: "Write articles, upload a cover image, publish or keep as a draft.",
    table: "blog_posts",
    order: ["published_at", false],
    canCreate: true,
    cols: [["title", "Title"], ["category", "Category"], ["is_published", "Published"], ["is_featured", "Featured"], ["published_at", "Date"]],
    quick: toggle("is_published", "Publish", "Unpublish"),
    fields: [
      { name: "title", label: "Title", type: "text", required: true },
      { name: "slug", label: "Slug (URL part)", type: "text", required: true, hint: "Lowercase letters with dashes, e.g. cloud-basics. Generated from the title." },
      { name: "excerpt", label: "Excerpt (short line on the card)", type: "textarea", rows: 2 },
      { name: "content", label: "Content", type: "richtext", hint: "Format the article with the toolbar. Images must be uploaded or use an HTTPS URL." },
      { name: "category", label: "Category", type: "text", hint: "For example Cloud Computing. The filter pills are built from this." },
      { name: "cover_image", label: "Cover image", type: "image", folder: "blog" },
      { name: "author", label: "Author", type: "text", hint: "If empty, ExamsTurbo Team is used." },
      { name: "is_featured", label: "Featured", type: "checkbox" },
      { name: "is_published", label: "Published (visible on the website)", type: "checkbox", default: true },
      { name: "published_at", label: "Publish date", type: "datetime", omitEmpty: true, hint: "If empty, the current date is used." },
    ],
    onOpen: (row) => {
      if (!row) autoFill(["title"], ["slug"], slugify);
    },
  },
  {
    key: "blog_comments",
    label: "Blog comments",
    hint: "Approve comments before they appear under an article, or delete them.",
    table: "blog_comments",
    order: ["created_at", false],
    canCreate: false,
    cols: [["body", "Comment"], ["author_name", "Author"], ["post_slug", "Article"], ["is_approved", "Approved"], ["created_at", "Created"]],
    quick: toggle("is_approved", "Approve", "Unapprove"),
    fields: [
      { name: "body", label: "Comment", type: "textarea", rows: 4, required: true },
      { name: "is_approved", label: "Approved (visible to everyone)", type: "checkbox" },
    ],
  },
  {
    key: "coupons",
    label: "Coupons",
    hint: "Discount codes for checkout. A code works while it is active; disable it to stop it. The list is not public.",
    table: "coupons",
    order: ["created_at", false],
    canCreate: true,
    cols: [["code", "Code"], ["percent", "Discount %"], ["description", "Note"], ["is_active", "Active"], ["created_at", "Created"]],
    quick: toggle("is_active", "Enable", "Disable"),
    fields: [
      { name: "code", label: "Code", type: "text", required: true, transform: "upper", hint: "Uppercase letters, numbers and dashes, 3 to 30 characters. For example EXAMS10." },
      { name: "description", label: "Description (internal note)", type: "text" },
      { name: "percent", label: "Discount (%)", type: "number", required: true, min: 1, max: 99, step: 1, hint: "Whole number from 1 to 99. For example 10 means 10% off the order." },
      { name: "is_active", label: "Active", type: "checkbox", default: true },
    ],
  },
  // Menu entry only: js/announcements-admin.js builds this screen
  { key: "announcements", label: "Announcements" },
  {
    key: "sale_popups",
    label: "Sale popups",
    hint: "An offer popup shown a few seconds after the page loads.",
    table: "sale_popups",
    order: ["created_at", false],
    canCreate: true,
    cols: [["title", "Title"], ["coupon_code", "Coupon"], ["pages", "Pages"], ["is_active", "Active"], ["starts_at", "Starts"], ["ends_at", "Ends"]],
    quick: toggle("is_active", "Enable", "Disable"),
    fields: [
      { name: "title", label: "Title", type: "text", required: true, max: 100 },
      { name: "body", label: "Text", type: "textarea", rows: 3, hint: "Up to 300 characters." },
      { name: "image_url", label: "Image", type: "image", folder: "popup" },
      { name: "coupon_code", label: "Coupon code (shown in the popup)", type: "text", transform: "upper" },
      { name: "button_text", label: "Button text", type: "text" },
      { name: "button_url", label: "Button URL", type: "text" },
      { name: "delay_seconds", label: "Show after (seconds)", type: "number", omitEmpty: true },
      { name: "show_again_after_days", label: "Show again after (days)", type: "number", omitEmpty: true, hint: "0 means on every visit." },
      { name: "pages", label: "Pages", type: "array", lower: true, hint: "Comma separated: home, vendors, blog, community, about, contact. Empty means all pages." },
      { name: "starts_at", label: "Starts at", type: "datetime" },
      { name: "ends_at", label: "Ends at", type: "datetime" },
      { name: "is_active", label: "Active", type: "checkbox", default: true },
    ],
  },
];

/* ---------------- state ---------------- */
let currentUserId = null;
let section = SECTIONS[0];
let rows = [];
let editing = null;
let formDirtyFields = new Set();
let optionCache = {};
let tablePage = 0;
const TABLE_PAGE_SIZE = 100;
let vendorChoices = [];
let vendorChoicesLoaded = false;
let bulkPriceInitialized = false;
let updateDateInitialized = false;
let contentEditor = null;
const formModal = new bootstrap.Modal($("formModal"));

// Left menu: Exam Content sits right after Exams
const NAV = [
  { key: "dashboard", label: "Dashboard" },
  { key: "orders", label: "Orders" },
  ...SECTIONS.slice(0, 2),
  { key: "bulk_price", label: "Bulk Price Updater" },
  { key: "update_exam_date", label: "Update Exam Date" },
  { key: "exam_content", label: "Exam Content" },
  { key: "questions", label: "Questions" },
  { key: "engine_access", label: "Test Engine Access" },
  { key: "exam_reviews", label: "Customer Reviews" },
  { key: "contact_messages", label: "Contact Messages" },
  ...SECTIONS.slice(2),
];
const NAV_ICONS = {
  dashboard: "fa-gauge-high",
  orders: "fa-bag-shopping",
  vendors: "fa-building",
  exams: "fa-graduation-cap",
  bulk_price: "fa-tags",
  update_exam_date: "fa-calendar-days",
  exam_content: "fa-file-lines",
  questions: "fa-circle-question",
  engine_access: "fa-key",
  exam_reviews: "fa-star",
  contact_messages: "fa-envelope",
  community_posts: "fa-comments",
  community_replies: "fa-reply",
  blog_posts: "fa-pen-nib",
  blog_comments: "fa-comment-dots",
  coupons: "fa-ticket",
  announcements: "fa-bullhorn",
  sale_popups: "fa-percent",
};
let activeKey = "dashboard";
let questionsInitialized = false;
let questionsInitializing = false;
let engineAccessInitialized = false;
const examContent = initExamContent({ sb, bucket: BUCKET });
const examReviews = initExamReviews({ sb });
const contactMessages = initContactMessages({ sb });
const orders = initOrders({ sb });
const announcements = initAnnouncementsAdmin({ sb });
const dashboard = initDashboard({ sb, go: (key) => selectSection(key) });

/* ---------------- helpers ---------------- */
const pad = (n) => String(n).padStart(2, "0");
function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);

function notice(message) {
  $("pageNotice").textContent = message || "";
}

async function loadVendorChoices() {
  if (vendorChoicesLoaded) return;
  vendorChoices = await fetchAll(() =>
    sb.from("vendors").select("id,name").order("name").order("id"),
  );
  const options = [
    '<option value="All vendors"></option>',
    ...vendorChoices.map(
      (vendor) =>
        `<option value="${esc(vendor.name)} (${esc(vendor.id)})"></option>`,
    ),
  ].join("");
  $("bulkVendorOptions").innerHTML = options;
  $("dateVendorOptions").innerHTML = options;
  vendorChoicesLoaded = true;
}

function resolveVendorChoice(value) {
  const text = String(value || "").trim();
  if (text.toLowerCase() === "all vendors") {
    return { id: null, name: "All vendors", all: true };
  }
  const lower = text.toLowerCase();
  return (
    vendorChoices.find(
      (vendor) =>
        vendor.id.toLowerCase() === lower ||
        vendor.name.toLowerCase() === lower ||
        `${vendor.name} (${vendor.id})`.toLowerCase() === lower,
    ) || null
  );
}

function applyExamFilter(query, vendorId, examId = "") {
  if (examId) return query.eq("id", examId);
  if (vendorId) return query.eq("vendor_id", vendorId);
  return query;
}

async function countFilteredExams(vendorId, examId = "") {
  let query = sb.from("exams").select("id", { count: "exact", head: true });
  query = applyExamFilter(query, vendorId, examId);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}

async function countSaleExams(vendorId) {
  let query = sb
    .from("exams")
    .select("id", { count: "exact", head: true })
    .not("sale_price", "is", null);
  if (vendorId) query = query.eq("vendor_id", vendorId);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}

async function updateFilteredExams(payload, vendorId, examId = "") {
  let query = sb.from("exams").update(payload).select("id");
  query = applyExamFilter(query, vendorId, examId);
  return query;
}

function confirmFilteredUpdate(summary, allVendors) {
  if (allVendors) {
    const typed = window.prompt(`${summary}\n\nType UPDATE ALL to continue.`);
    return typed === "UPDATE ALL";
  }
  return window.confirm(summary);
}

function parseBulkPrice(input, label) {
  const text = input.value.trim();
  if (!text) return null;
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)) {
    throw new Error(`${label} must be greater than 0 with at most 2 decimals.`);
  }
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be greater than 0.`);
  }
  return value;
}

async function initBulkPrice() {
  try {
    await loadVendorChoices();
  } catch (error) {
    $("bulkPriceFeedback").textContent = `Could not load vendors: ${error.message}`;
    return;
  }
  if (bulkPriceInitialized) return;
  bulkPriceInitialized = true;
  $("bulkPriceRun").addEventListener("click", async () => {
    const feedback = $("bulkPriceFeedback");
    const button = $("bulkPriceRun");
    feedback.textContent = "Checking affected exams...";
    button.disabled = true;
    try {
      const vendor = resolveVendorChoice($("bulkVendor").value);
      if (!vendor) throw new Error("Choose a vendor from the list or select All vendors.");
      const payload = {};
      const pdf = parseBulkPrice($("bulkPdfPrice"), "PDF Price");
      const engine = parseBulkPrice($("bulkEnginePrice"), "Engine Price");
      const bundle = parseBulkPrice($("bulkBundlePrice"), "PDF + Test Engine Price");
      if (pdf !== null) payload.price = pdf;
      if (engine !== null) payload.simulator_price = engine;
      if (bundle !== null) payload.bundle_price = bundle;
      if (!Object.keys(payload).length) throw new Error("Enter at least one price.");

      const affected = await countFilteredExams(vendor.id);
      const saleCount = await countSaleExams(vendor.id);
      const values = Object.entries(payload)
        .map(([key, value]) => {
          const label = key === "price" ? "PDF Price" : key === "simulator_price" ? "Engine Price" : "PDF + Test Engine Price";
          return `${label}: $${value.toFixed(2)}`;
        })
        .join("\n");
      const summary =
        `Vendor: ${vendor.name}\nAffected exams: ${affected}\n\nNew values:\n${values}\n\n` +
        `Warning: ${saleCount} affected exam(s) have a sale_price. It may override the PDF price. sale_price will not change.`;
      if (!confirmFilteredUpdate(summary, vendor.all)) {
        feedback.textContent = "Update canceled.";
        return;
      }
      const { data, error } = await updateFilteredExams(payload, vendor.id);
      if (error) throw error;
      const updated = data?.length || 0;
      feedback.textContent = updated
        ? `Updated ${updated} exam(s).`
        : "0 rows updated; no changes were made.";
    } catch (error) {
      console.error("Bulk price update failed:", error);
      feedback.textContent = error.message || "Bulk price update failed.";
    } finally {
      button.disabled = false;
    }
  });
}

async function loadDateExams(vendorId) {
  const select = $("dateExam");
  select.replaceChildren(new Option("All exams in this vendor", ""));
  if (!vendorId) {
    select.disabled = true;
    return;
  }
  select.disabled = true;
  try {
    const exams = await fetchAll(() =>
      sb
        .from("exams")
        .select("id,name,exam_code")
        .eq("vendor_id", vendorId)
        .order("name")
        .order("id"),
    );
    exams.forEach((exam) =>
      select.append(
        new Option(
          [exam.exam_code, exam.name].filter(Boolean).join(": "),
          exam.id,
        ),
      ),
    );
    select.disabled = false;
  } catch (error) {
    $("dateFeedback").textContent = `Could not load exams: ${error.message}`;
  }
}

async function initUpdateDate() {
  try {
    await loadVendorChoices();
  } catch (error) {
    $("dateFeedback").textContent = `Could not load vendors: ${error.message}`;
    return;
  }
  if (!updateDateInitialized) {
    updateDateInitialized = true;
    const now = new Date();
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    $("dateMonth").innerHTML = months
      .map((month, index) => `<option value="${month}" ${index === now.getMonth() ? "selected" : ""}>${month}</option>`)
      .join("");
    const years = [];
    for (let year = now.getFullYear() - 10; year <= now.getFullYear() + 10; year += 1) years.push(year);
    $("dateYear").innerHTML = years
      .map((year) => `<option value="${year}" ${year === now.getFullYear() ? "selected" : ""}>${year}</option>`)
      .join("");
    $("dateVendor").addEventListener("change", async () => {
      const vendor = resolveVendorChoice($("dateVendor").value);
      if (!vendor) {
        $("dateExam").replaceChildren(new Option("Select a vendor first", ""));
        $("dateExam").disabled = true;
        return;
      }
      await loadDateExams(vendor.all ? "" : vendor.id);
    });
    $("dateRun").addEventListener("click", async () => {
      const feedback = $("dateFeedback");
      const button = $("dateRun");
      feedback.textContent = "Checking affected exams...";
      button.disabled = true;
      try {
        const vendor = resolveVendorChoice($("dateVendor").value);
        if (!vendor) throw new Error("Choose a vendor from the list or select All vendors.");
        const examId = vendor.all ? "" : $("dateExam").value;
        const updatedYear = `${$("dateMonth").value} ${$("dateYear").value}`;
        const affected = await countFilteredExams(vendor.id, examId);
        const summary =
          `Vendor: ${vendor.name}\nExam: ${examId ? $("dateExam").selectedOptions[0].textContent : "All exams"}\n` +
          `Affected exams: ${affected}\nNew updated_year: ${updatedYear}`;
        if (!confirmFilteredUpdate(summary, vendor.all)) {
          feedback.textContent = "Update canceled.";
          return;
        }
        const { data, error } = await updateFilteredExams(
          { updated_year: updatedYear },
          vendor.id,
          examId,
        );
        if (error) throw error;
        const updated = data?.length || 0;
        feedback.textContent = updated
          ? `Updated ${updated} exam(s) to ${updatedYear}.`
          : "0 rows updated; no changes were made.";
      } catch (error) {
        console.error("Exam date update failed:", error);
        feedback.textContent = error.message || "Exam date update failed.";
      } finally {
        button.disabled = false;
      }
    });
  }
}

function showView(name) {
  $("viewLogin").hidden = name !== "login";
  $("viewDenied").hidden = name !== "denied";
  $("viewApp").hidden = name !== "app";
}

// Options for a select input (a static list, or rows from a table such as vendors)
async function resolveOptions(f) {
  if (f.optionsFrom) {
    const { table, value, label } = f.optionsFrom;
    if (!optionCache[table]) {
      const data = await fetchAll(() =>
        sb.from(table).select(`${value},${label}`).order(label).order(value),
      );
      optionCache[table] = data.map((r) => ({
        value: r[value],
        label: `${r[label]} (${r[value]})`,
      }));
    }
    return optionCache[table];
  }
  return (f.options || []).map((o) => ({ value: o, label: o }));
}

/* ---------------- auth ---------------- */
async function checkAdmin() {
  const { data, error } = await sb.rpc("is_admin");
  if (error) {
    console.error("is_admin failed:", error);
    return false;
  }
  return data === true;
}

async function routeByAuth(user) {
  currentUserId = user?.id || null;
  if (!user) return showView("login");
  if (!(await checkAdmin())) return showView("denied");
  showView("app");
  buildNav();
  await selectSection(activeKey);
}

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const feedback = $("loginFeedback");
  feedback.textContent = "Please wait...";
  const { error } = await sb.auth.signInWithPassword({
    email: $("loginEmail").value.trim(),
    password: $("loginPassword").value,
  });
  feedback.textContent = error ? error.message : "";
});

document.querySelectorAll("[data-logout]").forEach((button) => {
  button.addEventListener("click", () => sb.auth.signOut());
});

/* ---------------- navigation ---------------- */
function buildNav() {
  $("adminNav").innerHTML = NAV.map(
    (s) =>
      `<button type="button" data-section="${s.key}" class="${s.key === activeKey ? "active" : ""}">
        <i class="fa-solid ${NAV_ICONS[s.key]} adm-icon me-1" aria-hidden="true"></i>${esc(s.label)}
      </button>`,
  ).join("");
}

$("adminNav").addEventListener("click", (event) => {
  const button = event.target.closest("[data-section]");
  if (button) selectSection(button.dataset.section);
});

async function selectSection(key) {
  if (activeKey === "exam_content" && key !== "exam_content" && !examContent.canLeave()) {
    return; // stay on the editor (unsaved changes)
  }
  if (activeKey === "announcements" && key !== "announcements" && !announcements.canLeave()) {
    return;
  }
  activeKey = key;
  document
    .querySelectorAll("#adminNav [data-section]")
    .forEach((b) => b.classList.toggle("active", b.dataset.section === key));

  $("viewQuestions").hidden = true;
  $("viewEngineAccess").hidden = true;
  $("viewBulkPrice").hidden = true;
  $("viewUpdateDate").hidden = true;
  announcements.close();

  if (key === "bulk_price") {
    $("viewSection").hidden = true;
    $("addNew").hidden = true;
    examContent.close();
    examReviews.close();
    contactMessages.close();
    dashboard.close();
    orders.close();
    $("viewBulkPrice").hidden = false;
    await initBulkPrice();
    return;
  }

  if (key === "update_exam_date") {
    $("viewSection").hidden = true;
    $("addNew").hidden = true;
    examContent.close();
    examReviews.close();
    contactMessages.close();
    dashboard.close();
    orders.close();
    $("viewUpdateDate").hidden = false;
    await initUpdateDate();
    return;
  }

  if (key === "questions") {
    $("viewSection").hidden = true;
    examContent.close();
    examReviews.close();
    contactMessages.close();
    dashboard.close();
    orders.close();
    $("sectionTitle").textContent = "Questions";
    $("sectionHint").textContent = "Manage test engine questions, imports and demo settings.";
    $("addNew").hidden = true;
    $("viewQuestions").hidden = false;

    if (!questionsInitialized && !questionsInitializing) {
      questionsInitializing = true;
      try {
        await initQuestionsAdmin($("viewQuestions"));
        questionsInitialized = true;
      } catch (error) {
        questionsInitialized = false;
        $("viewQuestions").innerHTML = `
          <div class="adm-card p-3">
            <div class="small text-warning mb-2">Questions could not load: ${esc(error.message || error)}</div>
            <button type="button" class="btn btn-sm btn-outline-light" id="aqRetry">Retry</button>
          </div>`;
        $("aqRetry").addEventListener("click", () => selectSection("questions"), { once: true });
      } finally {
        questionsInitializing = false;
      }
    }
    return;
  }

  if (key === "engine_access") {
    $("viewSection").hidden = true;
    examContent.close();
    examReviews.close();
    contactMessages.close();
    dashboard.close();
    orders.close();
    $("sectionTitle").textContent = "Test Engine Access";
    $("sectionHint").textContent = "Grant and manage 3-month exam access.";
    $("addNew").hidden = true;
    $("viewEngineAccess").hidden = false;
    if (!engineAccessInitialized) {
      engineAccessInitialized = true;
      initEngineAccess();
    } else {
      loadEngineAccess();
    }
    return;
  }

  if (key === "exam_content") {
    $("viewSection").hidden = true;
    examReviews.close();
    contactMessages.close();
    dashboard.close();
    orders.close();
    await examContent.open();
    return;
  }
  if (key === "exam_reviews") {
    $("viewSection").hidden = true;
    examContent.close();
    contactMessages.close();
    dashboard.close();
    orders.close();
    await examReviews.open();
    return;
  }
  if (key === "dashboard") {
    $("viewSection").hidden = true;
    examContent.close();
    examReviews.close();
    contactMessages.close();
    orders.close();
    await dashboard.open();
    return;
  }
  if (key === "orders") {
    $("viewSection").hidden = true;
    examContent.close();
    examReviews.close();
    contactMessages.close();
    dashboard.close();
    await orders.open();
    return;
  }
  if (key === "contact_messages") {
    $("viewSection").hidden = true;
    examContent.close();
    examReviews.close();
    dashboard.close();
    orders.close();
    await contactMessages.open();
    return;
  }
  examContent.close();
  examReviews.close();
  contactMessages.close();
  dashboard.close();
  orders.close();
  if (key === "announcements") {
    $("viewSection").hidden = true;
    await announcements.open();
    return;
  }
  $("viewSection").hidden = false;
  section = SECTIONS.find((s) => s.key === key) || SECTIONS[0];
  $("sectionTitle").textContent = section.label;
  $("sectionHint").textContent = section.hint;
  $("addNew").hidden = !section.canCreate;
  await loadRows();
}

function formatAccessDate(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

async function loadEngineAccessExams() {
  const select = $("engineAccessExam");
  select.replaceChildren(new Option("Select an exam", ""));
  let data;
  try {
    data = await fetchAll(() =>
      sb
        .from("exams")
        .select("id,name,exam_code")
        .eq("is_published", true)
        .order("name")
        .order("id"),
    );
  } catch (error) {
    $("engineAccessMessage").textContent = `Exams could not be loaded: ${error.message}`;
    return;
  }
  (data || []).forEach((exam) =>
    select.append(new Option([exam.exam_code, exam.name].filter(Boolean).join(": "), exam.id)),
  );
}

async function loadEngineAccess() {
  $("engineAccessEmpty").hidden = true;
  $("engineAccessRows").innerHTML =
    '<tr><td colspan="6" class="text-secondary text-center">Loading access...</td></tr>';
  const { data, error } = await sb.rpc("engine_list_access");
  if (error) {
    $("engineAccessRows").innerHTML = "";
    $("engineAccessEmpty").hidden = false;
    $("engineAccessEmpty").textContent = `Access could not be loaded: ${error.message}`;
    return;
  }
  const rows = data || [];
  $("engineAccessEmpty").hidden = rows.length > 0;
  $("engineAccessRows").innerHTML = rows.map((row) => `
    <tr>
      <td>${esc(row.customer_email || "Unknown")}</td>
      <td>${esc(row.exam_name || row.exam_id)}</td>
      <td>${esc(formatAccessDate(row.starts_at))}</td>
      <td>${esc(formatAccessDate(row.expires_at))}</td>
      <td>${esc(row.status)}</td>
      <td class="text-end">
        ${row.status === "Active"
          ? `<button type="button" class="btn btn-sm btn-outline-danger" data-revoke-access="${esc(row.access_id)}">Revoke</button>`
          : "—"}
      </td>
    </tr>`).join("");
}

function initEngineAccess() {
  $("engineAccessGrant").addEventListener("click", async () => {
    const email = $("engineAccessEmail").value.trim();
    const examId = $("engineAccessExam").value;
    if (!email) {
      $("engineAccessMessage").textContent = "Enter a customer email.";
      return;
    }
    if (!examId) {
      $("engineAccessMessage").textContent = "Select an exam.";
      return;
    }
    $("engineAccessGrant").disabled = true;
    $("engineAccessMessage").textContent = "Granting access...";
    const { error } = await sb.rpc("engine_grant_access_by_email", {
      p_email: email,
      p_exam_id: examId,
    });
    $("engineAccessGrant").disabled = false;
    if (error) {
      $("engineAccessMessage").textContent = error.message;
      return;
    }
    $("engineAccessEmail").value = "";
    $("engineAccessMessage").textContent = "3-month access granted. The customer logs in with this email and presses Start Test Engine at www.examsturbo.com/dashboard/";
    await loadEngineAccess();
  });

  $("engineAccessRows").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-revoke-access]");
    if (!button) return;
    if (!confirm("Revoke this customer's Test Engine access?")) return;
    button.disabled = true;
    const { error } = await sb.rpc("engine_revoke_access", {
      p_access_id: button.dataset.revokeAccess,
    });
    if (error) {
      $("engineAccessMessage").textContent = error.message;
      return;
    }
    $("engineAccessMessage").textContent = "Access revoked.";
    await loadEngineAccess();
  });

  loadEngineAccessExams();
  loadEngineAccess();
}

/* ---------------- table ---------------- */
async function loadRows() {
  notice("");
  $("tableBody").innerHTML = "";
  $("tableEmpty").hidden = true;
  const [orderBy, ascending] = section.order;
  let data;
  try {
    data = await fetchAll(() =>
      sb
        .from(section.table)
        .select("*")
        .order(orderBy, { ascending })
        .order("id", { ascending: true }),
    );
  } catch (error) {
    console.error("Load failed:", error);
    notice(`Data could not be loaded: ${error.message}`);
    return;
  }
  rows = data || [];
  tablePage = 0;
  $("tableSearch").value = "";
  renderTable();
}

function cellText(key, value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean")
    return value
      ? '<span class="badge text-bg-success">Yes</span>'
      : '<span class="badge text-bg-secondary">No</span>';
  if (Array.isArray(value)) return esc(value.join(", ")) || "—";
  if (key.endsWith("_at")) return esc(new Date(value).toLocaleString());
  return `<div class="adm-trunc" title="${esc(value)}">${esc(value)}</div>`;
}

function renderTable() {
  $("tableHead").innerHTML = `<tr>${section.cols.map(([, label]) => `<th>${esc(label)}</th>`).join("")}<th class="text-end">Actions</th></tr>`;
  const searchEnabled = Array.isArray(section.search);
  $("tableSearchWrap").hidden = !searchEnabled;
  $("tablePager").hidden = !searchEnabled;
  const term = searchEnabled ? $("tableSearch").value.trim().toLowerCase() : "";
  const filteredRows = searchEnabled
    ? rows.filter((row) =>
        section.search.some((key) =>
          String(row[key] ?? "").toLowerCase().includes(term),
        ),
      )
    : rows;
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / TABLE_PAGE_SIZE));
  tablePage = Math.min(tablePage, pageCount - 1);
  const start = tablePage * TABLE_PAGE_SIZE;
  const visibleRows = filteredRows.slice(start, start + TABLE_PAGE_SIZE);
  $("tableEmpty").hidden = filteredRows.length > 0;
  $("tableCount").textContent = `${filteredRows.length} row${filteredRows.length === 1 ? "" : "s"}`;
  $("tablePage").textContent = `Page ${tablePage + 1} of ${pageCount}`;
  $("tablePrev").disabled = tablePage === 0;
  $("tableNext").disabled = tablePage >= pageCount - 1;
  $("tableBody").innerHTML = visibleRows
    .map((row) => {
      const quick = (section.quick || [])
        .map((q, i) => (q.when(row) ? `<button type="button" class="btn btn-sm btn-outline-light" data-quick="${i}">${esc(q.label)}</button>` : ""))
        .join(" ");
      return `<tr data-id="${esc(row.id)}">
        ${section.cols.map(([key]) => `<td>${cellText(key, row[key])}</td>`).join("")}
        <td class="text-end text-nowrap">
          ${quick}
          <button type="button" class="btn btn-sm btn-outline-info" data-edit>Edit</button>
          <button type="button" class="btn btn-sm btn-outline-danger" data-delete>Delete</button>
        </td>
      </tr>`;
    })
    .join("");
  if (!searchEnabled) $("tablePager").hidden = true;
}

$("tableSearch").addEventListener("input", () => {
  tablePage = 0;
  renderTable();
});

$("tablePrev").addEventListener("click", () => {
  tablePage = Math.max(0, tablePage - 1);
  renderTable();
});

$("tableNext").addEventListener("click", () => {
  tablePage += 1;
  renderTable();
});

$("tableBody").addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  const tr = event.target.closest("tr[data-id]");
  if (!button || !tr) return;
  const row = rows.find((r) => String(r.id) === tr.dataset.id);
  if (!row) return;

  if (button.hasAttribute("data-edit")) return openForm(row);

  if (button.hasAttribute("data-delete")) {
    if (!confirm("Delete this permanently? This cannot be undone.")) return;
    const { error } = await sb.from(section.table).delete().eq("id", row.id);
    if (error) return notice(`Delete failed: ${error.message}`);
    optionCache = {};
    return loadRows();
  }

  if (button.dataset.quick !== undefined) {
    const quick = section.quick[Number(button.dataset.quick)];
    const { data, error } = await sb.from(section.table).update(quick.patch).eq("id", row.id).select("id");
    if (error) return notice(`Update failed: ${error.message}`);
    // The database reports no error when its rules block an update, so check the result.
    if (!data?.length) return notice("The change was not saved. Log out, log in as admin and try again.");
    return loadRows();
  }
});

$("addNew").addEventListener("click", () => openForm(null));

/* ---------------- form ---------------- */
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const formatDate = (date) => `${date.getDate()} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;

// Calendar / Today buttons for "monthyear" fields (event delegation: the form is re-rendered on every open).
$("recordForm").addEventListener("change", (event) => {
  const picker = event.target.closest("[data-date-for]");
  if (!picker || !picker.value) return;
  formDirtyFields.add(picker.dataset.dateFor);
  const [year, month, day] = picker.value.split("-").map(Number);
  $(`f_${picker.dataset.dateFor}`).value = `${day} ${MONTH_NAMES[month - 1]} ${year}`;
});
$("recordForm").addEventListener("click", (event) => {
  const button = event.target.closest("[data-today-for]");
  if (!button) return;
  formDirtyFields.add(button.dataset.todayFor);
  $(`f_${button.dataset.todayFor}`).value = formatDate(new Date());
});

function fieldHTML(f, value, ctx) {
  const id = `f_${f.name}`;
  const hint = f.hint ? `<div class="form-text">${esc(f.hint)}</div>` : "";
  const req = f.required ? "required" : "";
  const label = `<label class="form-label" for="${id}">${esc(f.label)}${f.required ? " *" : ""}</label>`;
  const v = value ?? "";
  const locked = ctx.isEdit && f.readonlyOnEdit ? "disabled" : "";

  switch (f.type) {
    case "richtext":
      return `<div class="mb-3">${label}
        <textarea id="${id}" hidden ${req}></textarea>
        <div class="blog-editor-wrap">
          <div id="blogEditor" class="blog-editor"></div>
        </div>
        <div class="form-text" id="blogEditorStatus" role="status">${hint ? hint.replace(/^<div class="form-text">|<\/div>$/g, "") : ""}</div>
      </div>`;
    case "checkbox":
      return `<div class="form-check form-switch mb-3">
        <input class="form-check-input" type="checkbox" id="${id}" ${value ? "checked" : ""}>
        <label class="form-check-label" for="${id}">${esc(f.label)}</label>${hint}</div>`;
    case "textarea":
      return `<div class="mb-3">${label}<textarea class="form-control" id="${id}" rows="${f.rows || 3}" ${req}>${esc(v)}</textarea>${hint}</div>`;
    case "select": {
      const options = ctx.opts[f.name] || [];
      const placeholder =
        f.optionsFrom && !v
          ? '<option value="" disabled selected hidden>Choose...</option>'
          : "";
      return `<div class="mb-3">${label}<select class="form-select" id="${id}" ${req}>${placeholder}${options
        .map(
          (o) =>
            `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? "selected" : ""}>${esc(o.label)}</option>`,
        )
        .join("")}</select>${hint}</div>`;
    }
    case "number":
      return `<div class="mb-3">${label}<input class="form-control" id="${id}" type="number" step="${f.step ?? "any"}" ${f.min !== undefined ? `min="${f.min}"` : ""} ${f.type === "number" && f.max !== undefined ? `max="${f.max}"` : ""} value="${esc(v)}" ${req}>${hint}</div>`;
    case "datetime":
      return `<div class="mb-3">${label}<input class="form-control" id="${id}" type="datetime-local" value="${esc(toLocalInput(value))}" ${req}>${hint}</div>`;
    case "array":
      return `<div class="mb-3">${label}<input class="form-control" id="${id}" type="text" value="${esc(Array.isArray(value) ? value.join(", ") : "")}">${hint}</div>`;
    case "monthyear": {
      // Text value stays editable; the calendar and the Today button fill it in as "D Month YYYY".
      const initial = v || (ctx.isEdit ? "" : formatDate(new Date()));
      return `<div class="mb-3">${label}
        <div class="input-group">
          <input class="form-control" id="${id}" type="text" value="${esc(initial)}" placeholder="28 November 2026" ${req}>
          <input class="form-control" type="date" data-date-for="${f.name}" style="max-width:180px" aria-label="Pick a date from the calendar">
          <button class="btn btn-outline-light" type="button" data-today-for="${f.name}">Today</button>
        </div>${hint}</div>`;
    }
    case "image":
      return `<div class="mb-3">${label}
        <input class="form-control mb-2" id="${id}" type="text" value="${esc(v)}" placeholder="Image link, or upload a file below">
        <input class="form-control" type="file" accept="image/jpeg,image/png,image/webp" data-upload-for="${f.name}" data-folder="${f.folder || "misc"}">
        <img id="prev_${f.name}" class="mt-2 rounded" style="max-height:120px; ${v ? "" : "display:none"}" src="${esc(v)}" alt="">
        <div class="form-text" id="up_${f.name}">JPG, PNG or WebP, up to 2 MB.${f.hint ? " " + esc(f.hint) : ""}</div></div>`;
    default:
      return `<div class="mb-3">${label}<input class="form-control" id="${id}" type="text" value="${esc(v)}" ${f.max ? `maxlength="${f.max}"` : ""} ${req} ${locked}>${hint}</div>`;
  }
}

async function openForm(row) {
  editing = row;
  formDirtyFields = new Set();
  const opts = {};
  try {
    for (const f of section.fields) {
      if (f.type === "select") opts[f.name] = await resolveOptions(f);
    }
  } catch (error) {
    console.error("Options load failed:", error);
    return notice(`Could not load dropdown options: ${error.message}`);
  }
  const ctx = { isEdit: !!row, opts };
  $("formTitle").textContent = `${row ? "Edit" : "Add"}: ${section.label}`;
  $("formFeedback").textContent = "";
  // The vendors table has this column only after sql/21-vendor-content.sql was run.
  const contentColumnMissing =
    section.key === "vendors" && rows.length > 0 && !("content" in rows[0]);
  $("formBody").innerHTML = section.fields
    .filter((f) => !(contentColumnMissing && f.name === "content"))
    .map((f) => fieldHTML(f, row ? row[f.name] : f.default, ctx))
    .join("");
  if (section.onOpen) section.onOpen(row);
  if (section.key === "blog_posts") initBlogEditor(row?.content || "");
  if (contentColumnMissing) {
    $("formFeedback").textContent =
      "Popup content is not ready yet: run sql/21-vendor-content.sql in the Supabase SQL Editor, then reload.";
  } else if (section.key === "vendors") {
    initBlogEditor(
      row?.content || (row ? window.buildVendorArticleHtml?.(row.name) : "") || "",
    );
  }
  if (section.key === "exams") {
    const enabled = $("f_engine_enabled");
    const simulator = $("f_simulator_price")?.closest(".mb-3");
    const bundle = $("f_bundle_price")?.closest(".mb-3");
    const syncEngineFields = () => {
      if (simulator) {
        simulator.hidden = !enabled?.checked;
        $("f_simulator_price").disabled = !enabled?.checked;
      }
      if (bundle) {
        bundle.hidden = !enabled?.checked;
        $("f_bundle_price").disabled = !enabled?.checked;
      }
      let warning = document.getElementById("engineDemoWarning");
      if (!warning && enabled?.checked) {
        warning = document.createElement("div");
        warning.id = "engineDemoWarning";
        warning.className = "form-text text-warning";
        enabled.closest(".form-check").after(warning);
      }
      if (!enabled?.checked) {
        if (warning) warning.textContent = "";
        return;
      }
      if (!row?.id) {
        if (warning) warning.textContent = "Save the exam first, then add active demo questions.";
        return;
      }
      if (enabled?.checked && row?.id) {
        sb.from("engine_questions")
          .select("id", { count: "exact", head: true })
          .eq("exam_id", row.id)
          .eq("is_active", true)
          .eq("is_demo", true)
          .then(({ count, error }) => {
            if (error) return;
            let warning = document.getElementById("engineDemoWarning");
            if (!warning) {
              warning = document.createElement("div");
              warning.id = "engineDemoWarning";
              warning.className = "form-text text-warning";
              enabled.closest(".form-check").after(warning);
            }
            warning.textContent = count
              ? ""
              : "Warning: This exam has no active demo questions.";
          });
      }
    };
    enabled?.addEventListener("change", syncEngineFields);
    syncEngineFields();
  }
  formModal.show();
}

function editorHasContent(editor) {
  return editor
    .getContents()
    .ops.some((operation) =>
      typeof operation.insert === "string"
        ? operation.insert.trim().length > 0
        : Boolean(operation.insert),
    );
}

function plainTextToEditor(value) {
  const text = String(value || "");
  if (/^\s*</.test(text) && /<[^>]+>/i.test(text)) {
    contentEditor.clipboard.dangerouslyPasteHTML(0, text, "api");
    return;
  }
  contentEditor.setText(text);
}

function allowedLinkUrl(url) {
  const value = String(url || "").trim();
  return /^(?:https?:\/\/|mailto:)/i.test(value) ? value : "";
}

async function uploadBlogEditorImage(file) {
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("Image is larger than 2 MB. Choose a smaller one.");
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Only JPG, PNG and WebP images are supported.");
  }
  const safeName = file.name.toLowerCase().replace(/[^a-z0-9.\-_]/g, "-");
  const path = `blog/${Date.now()}-${safeName}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
  });
  if (error) throw error;
  const { data } = sb.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

function insertBlogEditorImage(url, alt) {
  const range = contentEditor.getSelection(true);
  contentEditor.insertEmbed(range.index, "image", url, "user");
  const image = [...contentEditor.root.querySelectorAll("img")].find(
    (item) => item.getAttribute("src") === url,
  );
  if (image) image.setAttribute("alt", alt);
  contentEditor.setSelection(range.index + 1, 0, "user");
}

function initBlogEditor(value) {
  contentEditor = new window.Quill("#blogEditor", {
    theme: "snow",
    modules: {
      toolbar: [
        [{ header: [false, 1, 2, 3, 4, 5, 6] }],
        ["bold", "italic", "underline", "strike"],
        [{ list: "ordered" }, { list: "bullet" }],
        ["blockquote", "code-block"],
        [{ align: [] }],
        ["link", "image"],
        ["undo", "redo"],
        ["clean"],
      ],
    },
  });

  const Link = window.Quill.import("formats/link");
  Link.sanitize = allowedLinkUrl;

  const toolbar = contentEditor.getModule("toolbar");
  toolbar.addHandler("image", async () => {
    const status = $("blogEditorStatus");
    const alt = window.prompt("Alt text for this image:");
    if (alt === null) return;
    if (!alt.trim()) {
      status.textContent = "Alt text is required for an image.";
      return;
    }
    const pastedUrl = window.prompt(
      "Paste an HTTPS image URL, or leave blank to choose a file:",
    );
    if (pastedUrl === null) return;
    try {
      let url = pastedUrl.trim();
      if (url) {
        if (!/^https:\/\//i.test(url)) {
          throw new Error("Pasted image URLs must start with https://.");
        }
      } else {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/jpeg,image/png,image/webp";
        input.hidden = true;
        document.body.append(input);
        const file = await new Promise((resolve) => {
          input.addEventListener("change", () => resolve(input.files?.[0] || null), {
            once: true,
          });
          input.addEventListener(
            "cancel",
            () => resolve(null),
            { once: true },
          );
          input.click();
        });
        input.remove();
        if (!file) return;
        status.textContent = "Uploading image...";
        url = await uploadBlogEditorImage(file);
      }
      insertBlogEditorImage(url, alt.trim());
      status.textContent = "Image added.";
    } catch (error) {
      console.error("Blog image insert failed:", error);
      status.textContent = error.message || "Image could not be added.";
    }
  });

  plainTextToEditor(value);
  contentEditor.on("text-change", () => {
    formDirtyFields.add("content");
    $("f_content").value = contentEditor.root.innerHTML;
  });
  $("f_content").value = contentEditor.root.innerHTML;
}

// Track edited fields so that saving an existing record sends only what changed
function markFormFieldDirty(event) {
  const upload = event.target.closest("[data-upload-for]");
  if (upload) {
    formDirtyFields.add(upload.dataset.uploadFor);
    return;
  }
  const date = event.target.closest("[data-date-for]");
  if (date) {
    formDirtyFields.add(date.dataset.dateFor);
    return;
  }
  const field = event.target.closest("[id^='f_']");
  if (field) formDirtyFields.add(field.id.slice(2));
}
$("formBody").addEventListener("input", markFormFieldDirty);
$("formBody").addEventListener("change", markFormFieldDirty);

// Image upload (Supabase Storage)
$("formBody").addEventListener("change", async (event) => {
  const input = event.target.closest("[data-upload-for]");
  if (!input || !input.files.length) return;
  const name = input.dataset.uploadFor;
  const status = $(`up_${name}`);
  const file = input.files[0];
  if (file.size > MAX_IMAGE_BYTES) {
    status.textContent = "Image is larger than 2 MB. Choose a smaller one.";
    input.value = "";
    return;
  }
  status.textContent = "Uploading...";
  const safeName = file.name.toLowerCase().replace(/[^a-z0-9.\-_]/g, "-");
  const path = `${input.dataset.folder}/${Date.now()}-${safeName}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
  });
  if (error) {
    console.error("Upload failed:", error);
    status.textContent = `Upload failed: ${error.message}`;
    return;
  }
  const { data } = sb.storage.from(BUCKET).getPublicUrl(path);
  $(`f_${name}`).value = data.publicUrl;
  const preview = $(`prev_${name}`);
  preview.src = data.publicUrl;
  preview.style.display = "";
  status.textContent = "Upload complete. Now click Save.";
});

function collect() {
  const out = {};
  section.fields.forEach((f) => {
    if (editing && !formDirtyFields.has(f.name)) return;
    const el = $(`f_${f.name}`);
    if (!el || el.disabled) return;
    if (f.type === "richtext") {
      // The vendor popup needs plain <ul>/<ol> lists; the editor's own HTML marks bullets with attributes.
      const html =
        section.key === "vendors"
          ? contentEditor.getSemanticHTML().replace(/&nbsp;/g, " ")
          : contentEditor.root.innerHTML;
      out[f.name] = editorHasContent(contentEditor) ? html : null;
      return;
    }
    if (f.type === "checkbox") {
      out[f.name] = el.checked;
      return;
    }
    let v = el.value.trim();
    if (v === "") {
      if (f.omitEmpty) return;
      out[f.name] = null;
      return;
    }
    if (f.type === "number") v = Number(v);
    else if (f.type === "datetime") v = fromLocalInput(v);
    else if (f.type === "array") {
      const list = v
        .split(",")
        .map((s) => (f.lower ? s.trim().toLowerCase() : s.trim()))
        .filter(Boolean);
      v = list.length ? list : null;
    } else if (f.transform === "upper") v = v.toUpperCase();
    out[f.name] = v;
  });
  return out;
}

$("recordForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) return;
  const feedback = $("formFeedback");
  const saveBtn = $("saveBtn");
  feedback.textContent = "Saving...";
  saveBtn.disabled = true;
  try {
    if (section.key === "exams") {
      for (const name of ["simulator_price", "bundle_price"]) {
        const input = $(`f_${name}`);
        if (input?.validity.badInput) {
          throw new Error(name === "simulator_price"
            ? "Simulator price must be a valid number."
            : "Bundle price must be a valid number.");
        }
      }
    }
    const payload = collect();
    if (
      (section.key === "blog_posts" || "content" in payload) &&
      contentEditor.root.querySelector('img[src^="data:"]')
    ) {
      throw new Error(
        "Base64 images are not supported. Upload the image or paste an HTTPS URL.",
      );
    }
    if (section.key === "exams") {
      for (const name of ["simulator_price", "bundle_price"]) {
        if (
          payload[name] !== null &&
          payload[name] !== undefined &&
          (!Number.isFinite(payload[name]) || payload[name] < 0)
        ) {
          throw new Error(name === "simulator_price"
            ? "Simulator price must be a valid number that is 0 or greater."
            : "Bundle price must be a valid number that is 0 or greater.");
        }
      }
    }
    if (
      section.key === "exams" &&
      payload.sale_price !== null &&
      payload.sale_price !== undefined &&
      !(payload.sale_price > 0 && payload.sale_price < Number(payload.price))
    ) {
      throw new Error("Discount price must be more than 0 and lower than the normal price. Leave it empty for no discount.");
    }
    let result;
    if (editing) {
      result = await sb.from(section.table).update(payload).eq("id", editing.id);
    } else {
      // For new rows, leave empty (null) fields out so the database defaults apply
      const clean = Object.fromEntries(
        Object.entries(payload).filter(([, v]) => v !== null),
      );
      result = await sb.from(section.table).insert(clean);
    }
    if (result.error) throw result.error;
    optionCache = {};
    formModal.hide();
    await loadRows();
  } catch (error) {
    console.error("Save failed:", error);
    feedback.textContent = error.message || "Save failed.";
  } finally {
    saveBtn.disabled = false;
  }
});

/* ---------------- start ---------------- */
sb.auth.onAuthStateChange((_event, session) => {
  const id = session?.user?.id || null;
  if (id === currentUserId) return;
  // Do not await inside the Supabase auth callback
  setTimeout(() => routeByAuth(session?.user || null), 0);
});

const {
  data: { session },
} = await sb.auth.getSession();
await routeByAuth(session?.user || null);

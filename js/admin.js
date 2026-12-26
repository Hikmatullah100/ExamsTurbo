// Admin panel: exams, vendors, contact messages aur newsletter manage karta hai.
// Asal security Supabase ki RLS policies se hoti hai; ye page sirf admin ko dikhne wala UI hai.
import { supabaseClient as db } from "./supabase.js";
import { initQuestionsAdmin } from "./admin-questions.js";

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const slugify = (value) =>
  String(value).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const fmtDate = (value) => (value ? new Date(value).toLocaleString() : "");

const state = { vendors: [], exams: [], subscribers: [] };

async function fetchAll(makeQuery) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await makeQuery().range(from, from + 999);
    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < 1000) return all;
  }
}

function toast(message, isError = false) {
  const box = $("#toastBox");
  box.className = `alert ${isError ? "alert-danger" : "alert-success"} shadow position-fixed bottom-0 end-0 m-3`;
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (box.hidden = true), 4000);
}

function showGate(html) {
  const gate = $("#gate");
  gate.hidden = false;
  gate.className = "alert alert-warning";
  gate.innerHTML = html;
}

/* ---------- Tabs ---------- */
function wireTabs() {
  $("#tabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-tab]");
    if (!button) return;
    const name = button.dataset.tab;
    document.querySelectorAll("#tabs .nav-link").forEach((b) => b.classList.toggle("active", b === button));
    document.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== name));
    if (name === "messages") loadMessages();
    if (name === "subscribers") loadSubscribers();
  });
}

/* ---------- Vendors ---------- */
async function loadVendors() {
  let data;
  try {
    data = await fetchAll(() =>
      db
        .from("vendors")
        .select("id,name,official_url,logo_text,description,categories")
        .order("name")
        .order("id"),
    );
  } catch (error) {
    return toast(error.message, true);
  }
  state.vendors = data;
  $("#vendorList").innerHTML = state.vendors
    .map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`)
    .join("");
  $("#vendorCount").textContent = `(${state.vendors.length})`;
  renderVendors();
}

function renderVendors() {
  const term = $("#vendorSearch").value.trim().toLowerCase();
  const matches = state.vendors.filter(
    (v) => !term || v.name.toLowerCase().includes(term) || v.id.toLowerCase().includes(term),
  );
  const shown = matches.slice(0, 50);
  $("#vendorRows").innerHTML =
    shown
      .map(
        (v) => `<tr>
          <td>${esc(v.name)}</td><td><code>${esc(v.id)}</code></td>
          <td>${esc((v.categories || []).join(", "))}</td>
          <td class="text-nowrap">
            <button class="btn btn-sm btn-outline-primary" data-edit="${esc(v.id)}" type="button">Edit</button>
            <button class="btn btn-sm btn-outline-danger" data-del="${esc(v.id)}" type="button">Delete</button>
          </td></tr>`,
      )
      .join("") || '<tr><td colspan="4" class="text-muted">No vendor found.</td></tr>';
  $("#vendorNote").textContent =
    matches.length > shown.length ? `Showing the first ${shown.length} of ${matches.length}. Use search to filter.` : "";
}

function openVendorForm(vendor) {
  $("#vendorForm").hidden = false;
  $("#vendorFormTitle").textContent = vendor ? `Edit vendor: ${vendor.name}` : "Add vendor";
  $("#vEditing").value = vendor ? vendor.id : "";
  $("#vName").value = vendor?.name || "";
  $("#vId").value = vendor?.id || "";
  $("#vId").readOnly = Boolean(vendor);
  $("#vUrl").value = vendor?.official_url || "";
  $("#vLogoText").value = vendor?.logo_text || "";
  $("#vDesc").value = vendor?.description || "";
  $("#vCats").value = (vendor?.categories || []).join(", ");
  $("#vendorForm").scrollIntoView({ behavior: "smooth" });
}

async function saveVendor(event) {
  event.preventDefault();
  const name = $("#vName").value.trim();
  const editing = $("#vEditing").value;
  const id = editing || slugify($("#vId").value || name);
  if (!name || !id) return toast("Vendor name is required.", true);
  const payload = {
    name,
    official_url: $("#vUrl").value.trim() || null,
    logo_text: $("#vLogoText").value.trim() || name,
    description: $("#vDesc").value.trim() || null,
    categories: $("#vCats").value.split(",").map((c) => c.trim()).filter(Boolean),
  };
  const { error } = editing
    ? await db.from("vendors").update(payload).eq("id", editing)
    : await db.from("vendors").insert({ id, ...payload });
  if (error) {
    return toast(error.code === "23505" ? "A vendor with this ID already exists." : error.message, true);
  }
  toast("Vendor saved.");
  $("#vendorForm").hidden = true;
  await loadVendors();
}

async function deleteVendor(id) {
  const vendor = state.vendors.find((v) => v.id === id);
  if (!confirm(`Delete "${vendor?.name || id}"? All related exams and certifications will also be deleted.`)) return;
  const { error } = await db.from("vendors").delete().eq("id", id);
  if (error) return toast(error.message, true);
  toast("Vendor deleted.");
  await Promise.all([loadVendors(), loadExams()]);
}

/* ---------- Exams ---------- */
const vendorName = (id) => state.vendors.find((v) => v.id === id)?.name || id;

function resolveVendor(input) {
  const text = input.trim().toLowerCase();
  return (
    state.vendors.find((v) => v.id.toLowerCase() === text) ||
    state.vendors.find((v) => v.name.toLowerCase() === text) ||
    null
  );
}

async function loadExams() {
  let data;
  try {
    data = await fetchAll(() =>
      db.from("exams").select("*").order("name").order("id"),
    );
  } catch (error) {
    return toast(error.message, true);
  }
  state.exams = data;
  renderExams();
}

function renderExams() {
  const shown = state.exams.slice(0, 100);
  $("#examRows").innerHTML =
    shown
      .map(
        (e) => `<tr>
          <td>${esc(e.code)}</td><td>${esc(e.name)}</td><td>${esc(vendorName(e.vendor_id))}</td>
          <td>$${Number(e.price).toFixed(2)}</td><td>${e.is_active ? "Yes" : "No"}</td>
          <td class="text-nowrap">
            <button class="btn btn-sm btn-outline-primary" data-edit="${esc(e.id)}" type="button">Edit</button>
            <button class="btn btn-sm btn-outline-danger" data-del="${esc(e.id)}" type="button">Delete</button>
          </td></tr>`,
      )
      .join("") || '<tr><td colspan="6" class="text-muted">No exams yet. Click "+ Add exam".</td></tr>';
  if (state.exams.length > shown.length) {
    const note = document.createElement("div");
    note.className = "text-secondary small mt-2";
    note.textContent = `Showing the first ${shown.length} of ${state.exams.length} exams.`;
    const table = $("#examRows").closest("table");
    table.nextElementSibling?.remove();
    table.insertAdjacentElement("afterend", note);
  }
}

function openExamForm(exam) {
  $("#examForm").hidden = false;
  $("#examFormTitle").textContent = exam ? `Edit exam: ${exam.name}` : "Add exam";
  $("#exId").value = exam ? exam.id : "";
  $("#exVendor").value = exam?.vendor_id || "";
  $("#exCode").value = exam?.code || "";
  $("#exPrice").value = exam ? exam.price : "";
  $("#exName").value = exam?.name || "";
  $("#exQuestions").value = exam?.question_count || "";
  $("#exYear").value = exam?.updated_year || String(new Date().getFullYear());
  $("#exAccess").value = exam?.access_type || "Instant Access";
  $("#exDemo").value = exam?.demo_url || "";
  $("#exShort").value = exam?.description || "";
  $("#exDetail").value = exam?.detail_description || "";
  $("#exBenefits").value = (exam?.benefits || []).join("\n");
  $("#exActive").checked = exam ? exam.is_active : true;
  $("#examForm").scrollIntoView({ behavior: "smooth" });
}

async function saveExam(event) {
  event.preventDefault();
  const vendor = resolveVendor($("#exVendor").value);
  if (!vendor) return toast("Vendor not found. Select it from the list.", true);
  const price = Number($("#exPrice").value);
  if (!Number.isFinite(price) || price < 0) return toast("Enter a valid price.", true);
  const name = $("#exName").value.trim();
  const code = $("#exCode").value.trim();
  if (!name) return toast("Exam title is required.", true);

  const payload = {
    vendor_id: vendor.id,
    name,
    code: code || null,
    price,
    question_count: $("#exQuestions").value.trim() || null,
    updated_year: $("#exYear").value.trim() || null,
    access_type: $("#exAccess").value.trim() || "Instant Access",
    demo_url: $("#exDemo").value.trim() || null,
    description: $("#exShort").value.trim() || null,
    detail_description: $("#exDetail").value.trim() || null,
    benefits: $("#exBenefits").value.split("\n").map((l) => l.trim()).filter(Boolean),
    is_active: $("#exActive").checked,
  };
  const editing = $("#exId").value;
  const { error } = editing
    ? await db.from("exams").update(payload).eq("id", editing)
    : await db.from("exams").insert({ id: slugify(`${vendor.id}-${code || name}`), ...payload });
  if (error) {
    if (error.code === "23514") return toast("The demo link must start with https://.", true);
    return toast(error.code === "23505" ? "This exam code already exists for this vendor." : error.message, true);
  }
  toast("Exam saved. Refresh the website to view it.");
  $("#examForm").hidden = true;
  await loadExams();
}

async function deleteExam(id) {
  const exam = state.exams.find((e) => e.id === id);
  if (!confirm(`Delete "${exam?.name || id}"?`)) return;
  const { error } = await db.from("exams").delete().eq("id", id);
  if (error) return toast(error.message, true);
  toast("Exam deleted.");
  await loadExams();
}

/* ---------- Messages ---------- */
async function loadMessages() {
  const { data, error } = await db
    .from("contact_messages")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return toast(error.message, true);
  $("#messageList").innerHTML =
    (data || [])
      .map(
        (m) => `<div class="card mb-3"><div class="card-body">
          <div class="d-flex justify-content-between gap-2">
            <div><strong>${esc(m.name)}</strong>
              <a href="mailto:${esc(m.email)}">${esc(m.email)}</a>
              <div class="text-muted small">${esc(fmtDate(m.created_at))}</div></div>
            <button class="btn btn-sm btn-outline-danger align-self-start" data-del="${esc(m.id)}" type="button">Delete</button>
          </div>
          ${m.subject ? `<h3 class="h6 mt-3">${esc(m.subject)}</h3>` : ""}
          <p class="mb-0 mt-2" style="white-space:pre-wrap">${esc(m.message)}</p>
        </div></div>`,
      )
      .join("") || '<p class="text-muted">No messages yet.</p>';
}

/* ---------- Subscribers ---------- */
async function loadSubscribers() {
  const { data, error, count } = await db
    .from("newsletter_subscribers")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) return toast(error.message, true);
  state.subscribers = data || [];
  $("#subCount").textContent = `(${count ?? state.subscribers.length})`;
  $("#subRows").innerHTML =
    state.subscribers
      .map(
        (s) => `<tr><td>${esc(s.email)}</td><td>${esc(fmtDate(s.created_at))}</td>
          <td><button class="btn btn-sm btn-outline-danger" data-del="${esc(s.email)}" type="button">Delete</button></td></tr>`,
      )
      .join("") || '<tr><td colspan="3" class="text-muted">No subscribers yet.</td></tr>';
}

/* ---------- Wiring ---------- */
function wireActions() {
  $("#addExamButton").addEventListener("click", () => openExamForm(null));
  $("#cancelExam").addEventListener("click", () => ($("#examForm").hidden = true));
  $("#examForm").addEventListener("submit", saveExam);
  $("#examRows").addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit]");
    const del = event.target.closest("[data-del]");
    if (edit) openExamForm(state.exams.find((e) => e.id === edit.dataset.edit));
    if (del) deleteExam(del.dataset.del);
  });

  $("#addVendorButton").addEventListener("click", () => openVendorForm(null));
  $("#cancelVendor").addEventListener("click", () => ($("#vendorForm").hidden = true));
  $("#vendorForm").addEventListener("submit", saveVendor);
  $("#vendorSearch").addEventListener("input", renderVendors);
  $("#vendorRows").addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit]");
    const del = event.target.closest("[data-del]");
    if (edit) openVendorForm(state.vendors.find((v) => v.id === edit.dataset.edit));
    if (del) deleteVendor(del.dataset.del);
  });

  $("#messageList").addEventListener("click", async (event) => {
    const del = event.target.closest("[data-del]");
    if (!del || !confirm("Delete this message?")) return;
    const { error } = await db.from("contact_messages").delete().eq("id", del.dataset.del);
    if (error) return toast(error.message, true);
    loadMessages();
  });

  $("#subRows").addEventListener("click", async (event) => {
    const del = event.target.closest("[data-del]");
    if (!del || !confirm(`Delete ${del.dataset.del}?`)) return;
    const { error } = await db.from("newsletter_subscribers").delete().eq("email", del.dataset.del);
    if (error) return toast(error.message, true);
    loadSubscribers();
  });
  $("#copyEmails").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(state.subscribers.map((s) => s.email).join(", "));
      toast("All emails copied.");
    } catch {
      toast("Could not copy.", true);
    }
  });

  $("#logoutButton").hidden = false;
  $("#logoutButton").addEventListener("click", async () => {
    await db.auth.signOut();
    window.location.reload();
  });
}

function addQuestionsTab() {
  const tabs = $("#tabs");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "nav-link";
  button.dataset.tab = "questions";
  button.textContent = "Questions";
  if (tabs.matches("ul, ol")) {
    const item = document.createElement("li");
    item.className = "nav-item";
    item.append(button);
    tabs.append(item);
  } else tabs.append(button);

  const panel = document.createElement("div");
  panel.dataset.panel = "questions";
  panel.hidden = true;
  [...document.querySelectorAll("[data-panel]")].at(-1).after(panel);
  initQuestionsAdmin(panel);
}

async function init() {
  try {
    const {
      data: { session },
    } = await db.auth.getSession();
    if (!session) {
      showGate('Please <a href="../login/">log in</a> with your admin account, then reopen this page.');
      return;
    }
    const { data: profile, error } = await db
      .from("profiles")
      .select("role")
      .eq("id", session.user.id)
      .maybeSingle();
    if (error) throw error;
    if (!profile || profile.role !== "admin") {
      showGate("Access denied. This page is for admins only.");
      return;
    }
    $("#gate").hidden = true;
    $("#app").hidden = false;
    $("#adminEmail").textContent = session.user.email || "";
    wireTabs();
    wireActions();
    addQuestionsTab();
    await loadVendors();
    await loadExams();
  } catch (error) {
    console.error(error);
    showGate(`Admin page could not load: ${esc(error.message || error)}`);
  }
}

init();

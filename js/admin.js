// Admin panel: exams, vendors, contact messages aur newsletter manage karta hai.
// Asal security Supabase ki RLS policies se hoti hai; ye page sirf admin ko dikhne wala UI hai.
import { supabaseClient as db } from "./supabase.js";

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
  const { data, error } = await db
    .from("vendors")
    .select("id,name,official_url,logo_text,description,categories")
    .order("name");
  if (error) return toast(error.message, true);
  state.vendors = data || [];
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
      .join("") || '<tr><td colspan="4" class="text-muted">Koi vendor nahi mila.</td></tr>';
  $("#vendorNote").textContent =
    matches.length > shown.length ? `${matches.length} me se pehle ${shown.length} dikh rahe hain. Search se filter karo.` : "";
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
  if (!name || !id) return toast("Vendor ka naam zaroori hai.", true);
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
    return toast(error.code === "23505" ? "Is ID ka vendor pehle se maujood hai." : error.message, true);
  }
  toast("Vendor save ho gaya.");
  $("#vendorForm").hidden = true;
  await loadVendors();
}

async function deleteVendor(id) {
  const vendor = state.vendors.find((v) => v.id === id);
  if (!confirm(`"${vendor?.name || id}" delete karna hai? Is ke saare exams aur certifications bhi delete ho jayenge.`)) return;
  const { error } = await db.from("vendors").delete().eq("id", id);
  if (error) return toast(error.message, true);
  toast("Vendor delete ho gaya.");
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
  const { data, error } = await db.from("exams").select("*").order("name");
  if (error) return toast(error.message, true);
  state.exams = data || [];
  renderExams();
}

function renderExams() {
  $("#examRows").innerHTML =
    state.exams
      .map(
        (e) => `<tr>
          <td>${esc(e.code)}</td><td>${esc(e.name)}</td><td>${esc(vendorName(e.vendor_id))}</td>
          <td>$${Number(e.price).toFixed(2)}</td><td>${e.is_active ? "Yes" : "No"}</td>
          <td class="text-nowrap">
            <button class="btn btn-sm btn-outline-primary" data-edit="${esc(e.id)}" type="button">Edit</button>
            <button class="btn btn-sm btn-outline-danger" data-del="${esc(e.id)}" type="button">Delete</button>
          </td></tr>`,
      )
      .join("") || '<tr><td colspan="6" class="text-muted">Abhi koi exam nahi hai. "+ Add exam" dabao.</td></tr>';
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
  if (!vendor) return toast("Vendor nahi mila. List se chuno.", true);
  const price = Number($("#exPrice").value);
  if (!Number.isFinite(price) || price < 0) return toast("Sahi price likho.", true);
  const name = $("#exName").value.trim();
  const code = $("#exCode").value.trim();
  if (!name) return toast("Exam title zaroori hai.", true);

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
    if (error.code === "23514") return toast("Demo link https:// se shuru hona chahiye.", true);
    return toast(error.code === "23505" ? "Is vendor ke liye ye exam code pehle se maujood hai." : error.message, true);
  }
  toast("Exam save ho gaya. Website refresh karke dekho.");
  $("#examForm").hidden = true;
  await loadExams();
}

async function deleteExam(id) {
  const exam = state.exams.find((e) => e.id === id);
  if (!confirm(`"${exam?.name || id}" delete karna hai?`)) return;
  const { error } = await db.from("exams").delete().eq("id", id);
  if (error) return toast(error.message, true);
  toast("Exam delete ho gaya.");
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
      .join("") || '<p class="text-muted">Abhi koi message nahi aaya.</p>';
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
      .join("") || '<tr><td colspan="3" class="text-muted">Abhi koi subscriber nahi.</td></tr>';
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
    if (!del || !confirm("Ye message delete karna hai?")) return;
    const { error } = await db.from("contact_messages").delete().eq("id", del.dataset.del);
    if (error) return toast(error.message, true);
    loadMessages();
  });

  $("#subRows").addEventListener("click", async (event) => {
    const del = event.target.closest("[data-del]");
    if (!del || !confirm(`${del.dataset.del} ko delete karna hai?`)) return;
    const { error } = await db.from("newsletter_subscribers").delete().eq("email", del.dataset.del);
    if (error) return toast(error.message, true);
    loadSubscribers();
  });
  $("#copyEmails").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(state.subscribers.map((s) => s.email).join(", "));
      toast("Saari emails copy ho gayin.");
    } catch {
      toast("Copy nahi ho saka.", true);
    }
  });

  $("#logoutButton").hidden = false;
  $("#logoutButton").addEventListener("click", async () => {
    await db.auth.signOut();
    window.location.reload();
  });
}

async function init() {
  try {
    const {
      data: { session },
    } = await db.auth.getSession();
    if (!session) {
      showGate('Pehle apne admin account se <a href="../login/">login</a> karo, phir ye page dobara kholo.');
      return;
    }
    const { data: profile, error } = await db
      .from("profiles")
      .select("role")
      .eq("id", session.user.id)
      .maybeSingle();
    if (error) throw error;
    if (!profile || profile.role !== "admin") {
      showGate("Access denied. Ye page sirf admin ke liye hai.");
      return;
    }
    $("#gate").hidden = true;
    $("#app").hidden = false;
    $("#adminEmail").textContent = session.user.email || "";
    wireTabs();
    wireActions();
    await loadVendors();
    await loadExams();
  } catch (error) {
    console.error(error);
    showGate(`Admin page load nahi hua: ${esc(error.message || error)}`);
  }
}

init();

import { supabaseClient } from "./supabase.js";

const PACKAGE_CONFIG = {
  2: { percent: 10 },
  3: { percent: 15 },
  5: { percent: 20 },
  10: { percent: 25 },
};
const SEARCH_MIN = 2;
const DEBOUNCE_MS = 300;
const selected = [];
let packageSize = 2;
let timer = null;

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );
const money = (value) => `$${Number(value || 0).toFixed(2)}`;

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, "\\$&");
}

function examPrice(exam, product) {
  if (product === "engine") {
    return Number(exam.simulator_price || window.TEST_ENGINE_CONFIG?.ENGINE_PRICE || 60);
  }
  if (product === "bundle") {
    return Number(exam.bundle_price || window.TEST_ENGINE_CONFIG?.BUNDLE_PRICE || 65);
  }
  const normal = Number(exam.price);
  const sale = Number(exam.sale_price);
  return sale > 0 && sale < normal ? sale : normal;
}

function currentPackage() {
  return PACKAGE_CONFIG[packageSize];
}

function renderSummary() {
  const subtotal = selected.reduce(
    (sum, exam) => sum + examPrice(exam, exam.product),
    0,
  );
  const complete = selected.length === packageSize;
  const discount = complete ? subtotal * (currentPackage().percent / 100) : 0;
  $("bulkSelectedCount").textContent = `${selected.length} selected`;
  $("bulkRequiredCount").textContent = `${packageSize} required`;
  $("bulkSubtotal").textContent = money(subtotal);
  $("bulkDiscount").textContent = `-${money(discount)}`;
  $("bulkTotal").textContent = money(subtotal - discount);
  $("bulkAddPackage").disabled = !complete;

  $("bulkSelectedList").innerHTML = selected
    .map(
      (exam, index) => `
        <article class="bulk-selected-item">
          <h3>${esc(exam.exam_code || "Exam")} · ${esc(exam.name)}</h3>
          <p>${esc(exam.vendor_name)}</p>
          <div class="bulk-selected-actions">
            <select data-product-index="${index}" aria-label="Choose product for ${esc(exam.name)}">
              <option value="pdf" ${exam.product === "pdf" ? "selected" : ""}>PDF · ${money(examPrice(exam, "pdf"))}</option>
              ${exam.engine_enabled
                ? `<option value="engine" ${exam.product === "engine" ? "selected" : ""}>Exam Simulator · ${money(examPrice(exam, "engine"))}</option>
                   <option value="bundle" ${exam.product === "bundle" ? "selected" : ""}>PDF + Simulator · ${money(examPrice(exam, "bundle"))}</option>`
                : ""}
            </select>
            <button class="bulk-remove" type="button" data-remove-index="${index}">Remove</button>
          </div>
        </article>`,
    )
    .join("");
}

function addExam(exam) {
  if (selected.some((item) => item.id === exam.id)) return;
  if (selected.length >= packageSize) {
    $("bulkSearchMessage").textContent = `This package requires exactly ${packageSize} exams.`;
    return;
  }
  selected.push({ ...exam, product: "pdf" });
  $("bulkSearchResults").hidden = true;
  $("bulkExamSearch").value = "";
  renderSummary();
}

async function search(term) {
  const escaped = escapeLike(term);
  const pattern = `%${escaped}%`;
  const [vendorResult, exactResult, codeResult, nameResult] = await Promise.all([
    supabaseClient.from("vendors").select("id,name").ilike("name", pattern).limit(5),
    supabaseClient.from("exams").select("id,slug,name,exam_code,vendor_id,price,sale_price,simulator_price,bundle_price,engine_enabled").eq("is_published", true).ilike("exam_code", escaped).limit(8),
    supabaseClient.from("exams").select("id,slug,name,exam_code,vendor_id,price,sale_price,simulator_price,bundle_price,engine_enabled").eq("is_published", true).ilike("exam_code", pattern).limit(8),
    supabaseClient.from("exams").select("id,slug,name,exam_code,vendor_id,price,sale_price,simulator_price,bundle_price,engine_enabled").eq("is_published", true).ilike("name", pattern).limit(8),
  ]);
  const error = [vendorResult, exactResult, codeResult, nameResult].find((result) => result.error)?.error;
  if (error) throw error;

  const vendorIds = (vendorResult.data || []).map((vendor) => vendor.id);
  let vendorExams = [];
  if (vendorIds.length) {
    const { data, error: vendorExamError } = await supabaseClient
      .from("exams")
      .select("id,slug,name,exam_code,vendor_id,price,sale_price,simulator_price,bundle_price,engine_enabled")
      .eq("is_published", true)
      .in("vendor_id", vendorIds)
      .limit(8);
    if (vendorExamError) throw vendorExamError;
    vendorExams = data || [];
  }

  const vendorNames = new Map(
    (vendorResult.data || []).map((vendor) => [vendor.id, vendor.name]),
  );
  const allVendors = [...(vendorResult.data || [])];
  const vendorIdsNeeded = [...new Set([
    ...(exactResult.data || []).map((exam) => exam.vendor_id),
    ...(codeResult.data || []).map((exam) => exam.vendor_id),
    ...(nameResult.data || []).map((exam) => exam.vendor_id),
    ...vendorExams.map((exam) => exam.vendor_id),
  ])];
  if (vendorIdsNeeded.length) {
    const { data: extraVendors, error: extraError } = await supabaseClient
      .from("vendors")
      .select("id,name")
      .in("id", vendorIdsNeeded);
    if (extraError) throw extraError;
    extraVendors?.forEach((vendor) => {
      if (!vendorNames.has(vendor.id)) {
        vendorNames.set(vendor.id, vendor.name);
        allVendors.push(vendor);
      }
    });
  }

  const rows = [];
  const seen = new Set();
  [...(exactResult.data || []), ...(codeResult.data || []), ...(nameResult.data || []), ...vendorExams]
    .forEach((exam) => {
      if (seen.has(exam.id)) return;
      seen.add(exam.id);
      rows.push({ ...exam, vendor_name: vendorNames.get(exam.vendor_id) || exam.vendor_id });
    });
  return rows.slice(0, 8);
}

function renderSearch(rows) {
  const results = $("bulkSearchResults");
  if (!rows.length) {
    results.innerHTML = `<div class="bulk-builder-message">No results found</div>`;
  } else {
    results.innerHTML = rows
      .map(
        (exam, index) => `
          <button type="button" class="bulk-search-result" data-search-index="${index}">
            <span><strong>${esc(exam.exam_code || "Exam")} · ${esc(exam.name)}</strong><span>${esc(exam.vendor_name)}</span></span>
            <small>${money(examPrice(exam, "pdf"))}</small>
          </button>`,
      )
      .join("");
  }
  results.hidden = false;
  results.dataset.rows = JSON.stringify(rows);
}

const requested = new URLSearchParams(window.location.search).get("package");
packageSize = PACKAGE_CONFIG[Number(requested)] ? Number(requested) : 2;
$("bulkPackageTitle").textContent = `${packageSize} Exams Files Package`;
$("bulkPackageDescription").textContent =
  `Choose ${packageSize} different exams and save ${currentPackage().percent}% on the package.`;

$("bulkExamSearch").addEventListener("input", () => {
  window.clearTimeout(timer);
  const term = $("bulkExamSearch").value.trim();
  if (term.length < SEARCH_MIN) {
    $("bulkSearchResults").hidden = true;
    return;
  }
  timer = window.setTimeout(async () => {
    $("bulkSearchMessage").textContent = "Searching...";
    try {
      const rows = await search(term);
      $("bulkSearchMessage").textContent = "";
      renderSearch(rows);
    } catch (error) {
      console.error("Bulk exam search failed:", error);
      $("bulkSearchMessage").textContent = "Search unavailable.";
    }
  }, DEBOUNCE_MS);
});

$("bulkSearchResults").addEventListener("click", (event) => {
  const button = event.target.closest("[data-search-index]");
  if (!button) return;
  const rows = JSON.parse($("bulkSearchResults").dataset.rows || "[]");
  addExam(rows[Number(button.dataset.searchIndex)]);
});

$("bulkSelectedList").addEventListener("change", (event) => {
  const select = event.target.closest("[data-product-index]");
  if (!select) return;
  selected[Number(select.dataset.productIndex)].product = select.value;
  renderSummary();
});

$("bulkSelectedList").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-index]");
  if (!button) return;
  selected.splice(Number(button.dataset.removeIndex), 1);
  renderSummary();
});

$("bulkAddPackage").addEventListener("click", () => {
  if (selected.length !== packageSize) return;
  window.CertiCart?.addPackage({
    size: packageSize,
    discountPercent: currentPackage().percent,
    items: selected.map((exam) => ({
      id: exam.id,
      name: exam.name,
      code: exam.exam_code,
      vendor: exam.vendor_name,
      product: exam.product,
      price: examPrice(exam, exam.product),
    })),
  });
  $("bulkPackageMessage").textContent = "Package added to your cart.";
  window.document.getElementById("openCart")?.click();
});

renderSummary();

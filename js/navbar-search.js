import { supabaseClient } from "./supabase.js";

const SEARCH_MIN = 2;
const DEBOUNCE_MS = 300;
const VENDOR_LIMIT = 5;
const EXAM_LIMIT = 8;

function escapeHTML(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, "\\$&");
}

function examHref(row) {
  const exam = {
    id: row.id,
    slug: row.slug || row.id,
    sourceSlug: row.slug || row.id,
    vendorId: row.vendor_id,
    examCode: row.exam_code || "",
    examTitle: row.name || "",
  };
  const vendor = { id: row.vendor_id, slug: row.vendor_id };
  const vendors = [vendor];
  const canonicalSlug = window.ExamRoutes?.examSlug(exam, vendor);
  return (
    window.ExamRoutes?.localPagePath(exam) ||
    window.ExamRoutes?.pagePath(exam, vendors) ||
    `/vendors/${encodeURIComponent(row.vendor_id)}/${encodeURIComponent(canonicalSlug || row.slug || row.id)}/`
  );
}

function vendorHref(row) {
  return `/vendors/?vendor=${encodeURIComponent(row.id)}#vendors`;
}

async function searchSupabase(term) {
  const escaped = escapeLike(term);
  const pattern = `%${escaped}%`;
  const [vendorsResult, exactCodeResult, codeResult, nameResult] =
    await Promise.all([
      supabaseClient
        .from("vendors")
        .select("id,name")
        .ilike("name", pattern)
        .order("name")
        .limit(VENDOR_LIMIT),
      supabaseClient
        .from("exams")
        .select("id,slug,name,exam_code,vendor_id")
        .eq("is_published", true)
        .ilike("exam_code", escaped)
        .order("exam_code")
        .limit(EXAM_LIMIT),
      supabaseClient
        .from("exams")
        .select("id,slug,name,exam_code,vendor_id")
        .eq("is_published", true)
        .ilike("exam_code", pattern)
        .order("exam_code")
        .limit(EXAM_LIMIT),
      supabaseClient
        .from("exams")
        .select("id,slug,name,exam_code,vendor_id")
        .eq("is_published", true)
        .ilike("name", pattern)
        .order("name")
        .limit(EXAM_LIMIT),
    ]);

  const results = [
    vendorsResult,
    exactCodeResult,
    codeResult,
    nameResult,
  ];
  const error = results.find((result) => result.error)?.error;
  if (error) throw error;

  const exactCodes = exactCodeResult.data || [];
  const codeMatches = codeResult.data || [];
  const nameMatches = nameResult.data || [];
  const exams = [];
  const seen = new Set();
  [...exactCodes, ...codeMatches, ...nameMatches].forEach((exam) => {
    if (seen.has(exam.id)) return;
    seen.add(exam.id);
    exams.push(exam);
  });

  return {
    vendors: vendorsResult.data || [],
    exams: exams.slice(0, EXAM_LIMIT),
  };
}

function renderResults(dropdown, results, term) {
  const { vendors, exams } = results;
  if (!vendors.length && !exams.length) {
    dropdown.innerHTML = `<div class="navbar-search-empty">No results found</div>`;
    dropdown.hidden = false;
    return;
  }

  const vendorHTML = vendors.length
    ? `<div class="navbar-search-group">
        <div class="navbar-search-label">Vendors</div>
        ${vendors
          .map(
            (vendor) =>
              `<a class="navbar-search-result" href="${escapeHTML(vendorHref(vendor))}" role="option">
                <i class="fa-solid fa-building" aria-hidden="true"></i>
                <span>${escapeHTML(vendor.name)}</span>
              </a>`,
          )
          .join("")}
      </div>`
    : "";
  const examHTML = exams.length
    ? `<div class="navbar-search-group">
        <div class="navbar-search-label">Exams</div>
        ${exams
          .map(
            (exam) =>
              `<a class="navbar-search-result" href="${escapeHTML(examHref(exam))}" role="option">
                <i class="fa-solid fa-graduation-cap" aria-hidden="true"></i>
                <span><strong>${escapeHTML(exam.exam_code || "Exam")}</strong>${escapeHTML(exam.name)}</span>
              </a>`,
          )
          .join("")}
      </div>`
    : "";
  dropdown.innerHTML = `${vendorHTML}${examHTML}`;
  dropdown.hidden = false;
  dropdown.dataset.term = term;
}

function initializeSearch(container, anchor = null) {
  if (container.dataset.navSearchReady === "true") return;
  container.dataset.navSearchReady = "true";

  const wrapper = document.createElement("div");
  wrapper.className = "navbar-search";
  wrapper.innerHTML = `
    <button class="navbar-search-toggle" type="button" aria-label="Open search" aria-expanded="false">
      <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
    </button>
    <form class="navbar-search-form" role="search">
      <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
      <label class="visually-hidden" for="navbarSearchInput">Search exams or vendors</label>
      <input id="navbarSearchInput" class="navbar-search-input" type="search" autocomplete="off" placeholder="Search exams or vendors" aria-controls="navbarSearchDropdown" aria-expanded="false" />
      <div id="navbarSearchDropdown" class="navbar-search-dropdown" role="listbox" hidden></div>
    </form>`;

  const firstAction = container.querySelector(".cart-button, .portal-btn");
  container.insertBefore(wrapper, anchor || firstAction || container.firstChild);

  const toggle = wrapper.querySelector(".navbar-search-toggle");
  const form = wrapper.querySelector(".navbar-search-form");
  const input = wrapper.querySelector(".navbar-search-input");
  const dropdown = wrapper.querySelector(".navbar-search-dropdown");
  let timer = null;
  let requestId = 0;
  let activeIndex = -1;

  function closeDropdown() {
    dropdown.hidden = true;
    input.setAttribute("aria-expanded", "false");
    activeIndex = -1;
  }

  function setActive(index) {
    const links = [...dropdown.querySelectorAll(".navbar-search-result")];
    if (!links.length) return;
    activeIndex = (index + links.length) % links.length;
    links.forEach((link, linkIndex) => {
      link.classList.toggle("active", linkIndex === activeIndex);
      link.setAttribute("aria-selected", linkIndex === activeIndex ? "true" : "false");
    });
    links[activeIndex].scrollIntoView({ block: "nearest" });
  }

  function openMobile() {
    wrapper.classList.add("open");
    toggle.setAttribute("aria-expanded", "true");
    input.focus();
  }

  toggle.addEventListener("click", () => {
    if (wrapper.classList.contains("open")) {
      wrapper.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
      closeDropdown();
    } else {
      openMobile();
    }
  });

  input.addEventListener("input", () => {
    window.clearTimeout(timer);
    const term = input.value.trim();
    const currentRequest = ++requestId;
    closeDropdown();
    if (term.length < SEARCH_MIN) return;
    timer = window.setTimeout(async () => {
      dropdown.innerHTML = `<div class="navbar-search-empty">Searching...</div>`;
      dropdown.hidden = false;
      input.setAttribute("aria-expanded", "true");
      try {
        const results = await searchSupabase(term);
        if (currentRequest !== requestId) return;
        renderResults(dropdown, results, term);
      } catch (error) {
        if (currentRequest !== requestId) return;
        console.error("Navbar search failed:", error);
        dropdown.innerHTML = `<div class="navbar-search-empty">Search unavailable</div>`;
        dropdown.hidden = false;
      }
    }, DEBOUNCE_MS);
  });

  input.addEventListener("keydown", (event) => {
    const links = [...dropdown.querySelectorAll(".navbar-search-result")];
    if (event.key === "Escape") {
      event.preventDefault();
      closeDropdown();
      wrapper.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive(activeIndex + 1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive(activeIndex - 1);
      return;
    }
    if (event.key === "Enter" && links.length) {
      event.preventDefault();
      links[activeIndex >= 0 ? activeIndex : 0].click();
    }
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const first = dropdown.querySelector(".navbar-search-result");
    if (first) first.click();
  });

  document.addEventListener("click", (event) => {
    if (!wrapper.contains(event.target)) {
      closeDropdown();
      wrapper.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    }
  });
}

function removeExploreButton(container) {
  container.querySelectorAll("a.btn-orange").forEach((link) => {
    const text = link.textContent.trim().toLowerCase();
    if (
      text.includes("start exploring") ||
      text.includes("browse vendors") ||
      text.includes("explore paths")
    ) {
      link.remove();
    }
  });
}

document.querySelectorAll(".nav-actions").forEach((container) => {
  removeExploreButton(container);
  initializeSearch(container);
});

const authActions = document.querySelector(".auth-topbar-inner");
if (authActions) {
  initializeSearch(authActions, authActions.querySelector(".auth-home-link"));
}

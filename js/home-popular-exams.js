import { supabaseClient } from "./supabase.js";

const grid = document.getElementById("popularExamGrid");
if (grid) {
  const fallback = grid.innerHTML;

  function escapeHTML(value) {
    return String(value ?? "").replace(
      /[&<>"']/g,
      (char) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
    );
  }

  function examHref(row) {
    const exam = {
      id: row.exam_id,
      slug: row.exam_slug,
      sourceSlug: row.exam_slug,
      vendorId: row.vendor_id,
      examCode: row.exam_code || "",
      examTitle: row.exam_name || "",
    };
    const vendor = { id: row.vendor_id, slug: row.vendor_slug };
    const vendors = [vendor];
    const canonicalSlug = window.ExamRoutes?.examSlug(exam, vendor);
    return (
      window.ExamRoutes?.localPagePath(exam) ||
      window.ExamRoutes?.pagePath(exam, vendors) ||
      `/vendors/${encodeURIComponent(row.vendor_slug)}/${encodeURIComponent(canonicalSlug || row.exam_slug)}/`
    );
  }

  grid.setAttribute("aria-busy", "true");
  grid.innerHTML = `
    <div class="category-tile-loading" aria-live="polite">
      <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
      <span>Loading popular exams...</span>
    </div>`;

  supabaseClient
    .rpc("get_random_popular_exams", { p_limit: 12 })
    .then(({ data, error }) => {
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      if (!rows.length) throw new Error("No published exams were returned.");

      grid.innerHTML = rows
        .map(
          (row) => `
            <a href="${escapeHTML(examHref(row))}" aria-label="View ${escapeHTML(row.exam_name)}">
              <i class="fa-solid fa-graduation-cap" aria-hidden="true"></i>
              <span class="popular-exam-code">${escapeHTML(row.exam_code || "Exam")}</span>
              <strong>${escapeHTML(row.exam_name)}</strong>
              <span class="popular-exam-vendor">${escapeHTML(row.vendor_name)}</span>
            </a>`,
        )
        .join("");
    })
    .catch((error) => {
      console.error("Popular exams could not be loaded:", error);
      grid.innerHTML = fallback;
    })
    .finally(() => {
      grid.setAttribute("aria-busy", "false");
    });
}

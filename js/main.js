(() => {
  // The year in the exam title follows the calendar.
  const currentYear = new Date().getFullYear();
  let vendors = Array.isArray(window.VENDORS) ? window.VENDORS : [];
  const grid = document.getElementById("vendorGrid");
  const filters = document.getElementById("alphabetFilters");
  const categoryFilters = document.getElementById(
    "certificationCategoryFilters",
  );
  const search = document.getElementById("vendorSearch");
  const searchSuggestions = document.getElementById("searchSuggestions");
  const searchSuggestionOptions = document.getElementById(
    "searchSuggestionOptions",
  );
  const searchNoResults = document.getElementById("searchNoResults");
  const searchShell = search.closest(".search-shell");
  const clearSearch = document.getElementById("clearSearch");
  const resultCount = document.getElementById("resultCount");
  const status = document.getElementById("directoryStatus");
  const empty = document.getElementById("emptyState");
  const sort = document.getElementById("sortVendors");
  let activeLetter = "All";
  let activeCategory = "All";
  let currentVendor = null;
  let activeVendorLibraryExams = [];
  let activeExam = null;
  let currentSearchSuggestions = [];
  let activeSearchSuggestionIndex = -1;
  let visibleVendorCount = 48;
  let matchedExamVendorIds = new Set();
  let directoryExamSearchRequest = 0;
  let directoryExamSearchTimer = null;
  let examLibrary = Array.isArray(window.EXAMS) ? window.EXAMS : [];
  let vendorsById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
  const defaultExamCover = "/assets/exam-covers/aace-psp.webp";
  const examPathPattern = /^\/exams\/([a-z0-9-]+)\/?$/i;
  const vendorPathPattern = /^\/vendors\/([a-z0-9-]+)\/?$/i;
  async function fetchAll(makeQuery) {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await makeQuery().range(from, from + 999);
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < 1000) return all;
    }
  }
  function goToVendor(vendor) {
    const path = `/vendors/${vendor.id}/`;
    if (window.location.pathname !== path) {
      window.history.pushState({ vendorId: vendor.id }, "", path);
    }
    openVendor(vendor);
  }
  const examCodeSlug = (exam) =>
    String(exam?.examCode || exam?.code || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
  const examPageRoute = (exam) =>
    window.ExamRoutes?.localPagePath(exam) ||
    window.ExamRoutes?.pagePath(exam, vendors) ||
    "";
  const certificationCategories = window.CERTIFICATION_CATEGORIES || [];
  const initialSearch = new URLSearchParams(window.location.search).get("q");
  if (initialSearch) search.value = initialSearch;

  const sortedVendors = () =>
    [...vendors].sort((a, b) =>
      (a.sortName || a.name).localeCompare(b.sortName || b.name),
    );
  const escapeHTML = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );

  function collectSearchText(value, visited = new WeakSet()) {
    if (value === null || value === undefined) return "";
    if (["string", "number", "boolean"].includes(typeof value))
      return String(value);
    if (typeof value !== "object" || visited.has(value)) return "";
    visited.add(value);
    const values = Array.isArray(value) ? value : Object.values(value);
    return values.map((item) => collectSearchText(item, visited)).join(" ");
  }
  function getSearchableRecordText(record, excludedFields = []) {
    const fields = {};
    for (const [key, value] of Object.entries(record || {})) {
      if (!excludedFields.includes(key)) fields[key] = value;
    }
    return collectSearchText(fields).toLowerCase();
  }
  function getSearchTerms(value) {
    return value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  }
  function matchesSearchTerms(text, terms) {
    return terms.every((term) => text.includes(term));
  }

  function renderAlphabet() {
    const letters = ["All", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
    filters.innerHTML = letters
      .map(
        (letter) =>
          `<button type="button" class="letter-btn ${letter === "All" ? "all-btn" : ""} ${activeLetter === letter ? "active" : ""}" data-letter="${letter}" aria-pressed="${activeLetter === letter}">${letter}</button>`,
      )
      .join("");
  }
  function renderCategoryFilters() {
    const categories = [
      ...new Set(
        vendors.flatMap((vendor) =>
          (vendor.certifications || []).flatMap(
            (certification) => certification.categories || [],
          ),
        ),
      ),
    ];
    const orderedCategories = [
      ...certificationCategories.filter((category) => categories.includes(category)),
      ...categories
        .filter((category) => !certificationCategories.includes(category))
        .sort((a, b) => a.localeCompare(b)),
    ];
    const buttons = [
      "All",
      ...orderedCategories,
    ];
    categoryFilters.innerHTML = buttons
      .map((category) => {
        const count =
          category === "All"
            ? vendors.length
            : vendors.filter((vendor) =>
                (vendor.certifications || []).some((certification) =>
                  (certification.categories || []).includes(category),
                ),
              ).length;
        const label = category === "All" ? "All Categories" : category;
        return `<button type="button" class="category-filter-btn ${activeCategory === category ? "active" : ""}" data-category="${escapeHTML(category)}" aria-pressed="${activeCategory === category}">${escapeHTML(label)} <span>${count}</span></button>`;
      })
      .join("");
  }
  function getFiltered() {
    const terms = getSearchTerms(search.value);
    let list = sortedVendors().filter((vendor) => {
      const filterName = vendor.sortName || vendor.name;
      const matchesLetter =
        activeLetter === "All" ||
        filterName.toUpperCase().startsWith(activeLetter);
      const certifications = vendor.certifications || [];
      const searchable = [
        getSearchableRecordText(vendor, ["certifications", "exams"]),
        ...certifications.map((certification) =>
          getSearchableRecordText(certification),
        ),
      ].join(" ");
      const matchesCategory =
        activeCategory === "All" ||
        certifications.some((certification) =>
          (certification.categories || []).includes(activeCategory),
        );
      const matchesSearch =
        matchesSearchTerms(searchable, terms) ||
        matchedExamVendorIds.has(vendor.id);
      return (
        matchesLetter &&
        matchesCategory &&
        matchesSearch
      );
    });
    if (sort.value === "za") list.reverse();
    return list;
  }
  function fitVendorLogoFallback(text) {
    const longestWord = String(text || "")
      .trim()
      .split(/\s+/)
      .reduce((longest, word) => (word.length > longest.length ? word : longest), "");
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context || !longestWord) return 14;
    const fontFamily = getComputedStyle(document.body).fontFamily;
    context.font = `800 14px ${fontFamily}`;
    const wordWidth = context.measureText(longestWord).width;
    return wordWidth > 74 ? (14 * 74) / wordWidth : 14;
  }
  function renderVendors() {
    const list = getFiltered();
    const visible = list.slice(0, visibleVendorCount);
    resultCount.textContent = list.length;
    status.textContent = search.value.trim()
      ? `Search results for “${search.value.trim()}”`
      : activeCategory !== "All"
        ? `Showing ${activeCategory} certifications`
        : activeLetter === "All"
          ? "Showing all vendors"
          : `Showing vendors starting with ${activeLetter}`;
    grid.innerHTML = visible
      .map((vendor) => {
        const fallbackText = vendor.logoText || vendor.name;
        const fallbackFontSize = fitVendorLogoFallback(fallbackText);
        const logo = vendor.logoUrl
          ? `<img src="${escapeHTML(vendor.logoUrl)}" alt="${escapeHTML(vendor.name)} logo" width="84" height="84" loading="lazy" decoding="async" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><span class="vendor-logo-fallback" style="font-size:${fallbackFontSize}px" hidden>${escapeHTML(fallbackText)}</span>`
          : `<span class="vendor-logo-fallback" style="font-size:${fallbackFontSize}px">${escapeHTML(fallbackText)}</span>`;
        const certificationTags = [
          ...new Set(
            (vendor.certifications || []).flatMap(
              (certification) => certification.categories || [],
            ),
          ),
        ];
        const categories = (
          certificationTags.length
            ? certificationTags
            : vendor.categories || [vendor.category]
        )
          .slice(0, 2)
          .map(
            (category) =>
              `<span class="vendor-category">${escapeHTML(category)}</span>`,
          )
          .join("");
        return `
      <a class="vendor-card" href="#" data-vendor="${escapeHTML(vendor.id)}" aria-label="Open ${escapeHTML(vendor.name)} exam library">
        <div class="vendor-card-top"><div class="vendor-logo">${logo}</div><div class="vendor-categories">${categories}</div></div>
        <h3>${escapeHTML(vendor.name)}</h3>
        <p>${escapeHTML(vendor.description)}</p>
        <span class="vendor-link"><span>EXPLORE LIBRARY</span><i class="fa-solid fa-arrow-right"></i></span>
      </a>`;
      })
      .join("");
    if (list.length > visible.length) {
      grid.insertAdjacentHTML(
        "beforeend",
        '<button type="button" id="loadMoreVendors" class="vendor-load-more">Load More Vendors <i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>',
      );
      document
        .getElementById("loadMoreVendors")
        ?.addEventListener("click", () => {
          visibleVendorCount += 48;
          renderVendors();
        }, { once: true });
    }
    empty.classList.toggle("d-none", list.length !== 0);
    grid.classList.toggle("d-none", list.length === 0);
  }
  function renderAll() {
    renderAlphabet();
    renderCategoryFilters();
    renderVendors();
  }
  function updateDirectoryExamMatches(query) {
    window.clearTimeout(directoryExamSearchTimer);
    const request = ++directoryExamSearchRequest;
    matchedExamVendorIds = new Set();
    const term = query.trim();
    if (term.length < 2) {
      renderVendors();
      return;
    }
    directoryExamSearchTimer = window.setTimeout(async () => {
      try {
        const client = window.supabaseClient ||
          (await import("/js/supabase.js")).supabaseClient;
        const pattern = `%${String(term).replace(/[\\%_]/g, "\\$&")}%`;
        const [nameRows, codeRows] = await Promise.all([
          fetchAll(() =>
            client
              .from("exams")
              .select("id,vendor_id")
              .eq("is_published", true)
              .ilike("name", pattern)
              .order("id"),
          ),
          fetchAll(() =>
            client
              .from("exams")
              .select("id,vendor_id")
              .eq("is_published", true)
              .ilike("exam_code", pattern)
              .order("id"),
          ),
        ]);
        if (request !== directoryExamSearchRequest) return;
        matchedExamVendorIds = new Set(
          [...nameRows, ...codeRows]
            .map((row) => row.vendor_id)
            .filter(Boolean),
        );
        renderVendors();
      } catch (error) {
        if (request !== directoryExamSearchRequest) return;
        console.warn("Directory exam search failed:", error);
      }
    }, 250);
  }

  function buildSearchSuggestions(query) {
    const terms = getSearchTerms(query);
    if (!terms.length) return [];

    const results = [];
    const seen = new Set();
    const addResult = (result) => {
      if (seen.has(result.key)) return;
      seen.add(result.key);
      results.push(result);
    };
    const matches = (recordText) => matchesSearchTerms(recordText, terms);

    vendors.forEach((vendor) => {
      const vendorText = getSearchableRecordText(vendor, [
        "certifications",
        "exams",
      ]);
      if (matches(vendorText)) {
        addResult({
          key: `vendor:${vendor.id || vendor.name}`,
          kind: "vendor",
          title: vendor.name || vendor.id,
          detail: vendor.description || vendor.category || "",
          type: "Vendor",
          vendor,
        });
      }

      (vendor.certifications || []).forEach((certification) => {
        const certificationText = getSearchableRecordText(certification);
        if (!matches(`${vendor.name || ""} ${certificationText}`.toLowerCase()))
          return;
        const code = certification.code || certification.credentialCode || "";
        addResult({
          key: `certification:${vendor.id}:${certification.id || code || certification.name}`,
          kind: "certification",
          title: certification.name || code || "Certification",
          detail: [vendor.name, code ? `Code ${code}` : ""]
            .filter(Boolean)
            .join(" · "),
          type: code ? `Certification · Code ${code}` : "Certification",
          vendor,
        });
      });

      (vendor.exams || []).forEach((material) => {
        const materialText =
          `${vendor.name || ""} ${getSearchableRecordText(material)}`.toLowerCase();
        if (!matches(materialText)) return;
        const code = material.code || material.examCode || "";
        addResult({
          key: `material:${vendor.id}:${material.id || code || material.name}`,
          kind: "material",
          title: material.name || material.examTitle || material.id,
          detail: [vendor.name, code ? `Code ${code}` : ""]
            .filter(Boolean)
            .join(" · "),
          type: code ? `Study material · Code ${code}` : "Study material",
          vendor,
        });
      });
    });

    examLibrary.forEach((exam) => {
      if (!matches(getSearchableRecordText(exam))) return;
      const vendor = vendorsById.get(exam.vendorId);
      const code = exam.examCode || exam.code || "";
      addResult({
        key: `exam:${exam.vendorId}:${exam.id || exam.slug || code || exam.examTitle}`,
        kind: "exam",
        title: exam.examTitle || exam.name || exam.id || exam.slug,
        detail:
          [exam.vendor || (vendor && vendor.name), code ? `Code ${code}` : ""]
            .filter(Boolean)
            .join(" · ") || exam.shortDescription || "",
        type: code ? `Exam · Code ${code}` : "Exam",
        vendor,
        exam,
      });
    });

    return results;
  }
  function positionSearchSuggestions() {
    if (searchSuggestions.hidden) return;
    const bounds = searchShell.getBoundingClientRect();
    if (bounds.bottom < 0 || bounds.top > window.innerHeight) {
      closeSearchSuggestions();
      return;
    }
    searchSuggestions.style.left = `${Math.round(bounds.left)}px`;
    searchSuggestions.style.top = `${Math.round(bounds.bottom + 8)}px`;
    searchSuggestions.style.width = `${Math.round(bounds.width)}px`;
  }
  function closeSearchSuggestions() {
    searchSuggestions.hidden = true;
    search.setAttribute("aria-expanded", "false");
    search.removeAttribute("aria-activedescendant");
    activeSearchSuggestionIndex = -1;
    currentSearchSuggestions = [];
  }
  function renderSuggestionOptions() {
    searchSuggestionOptions.innerHTML = currentSearchSuggestions
      .map(
        (suggestion, index) => `
          <button
            type="button"
            class="search-suggestion"
            id="searchSuggestion-${index}"
            role="option"
            tabindex="-1"
            aria-selected="false"
            data-search-suggestion-index="${index}"
          >
            <span class="search-suggestion-title">${escapeHTML(suggestion.title)}</span>
            <span class="search-suggestion-detail">${escapeHTML(suggestion.detail)}</span>
            <span class="search-suggestion-type">${escapeHTML(suggestion.type)}</span>
          </button>`,
      )
      .join("");
    searchSuggestionOptions.hidden = currentSearchSuggestions.length === 0;
    searchNoResults.hidden = currentSearchSuggestions.length !== 0;
    searchSuggestions.hidden = false;
    search.setAttribute("aria-expanded", "true");
    positionSearchSuggestions();
  }
  function setActiveSearchSuggestion(index) {
    const options = searchSuggestionOptions.querySelectorAll(
      "[data-search-suggestion-index]",
    );
    if (!options.length) return;
    activeSearchSuggestionIndex =
      (index + options.length) % options.length;
    options.forEach((option, optionIndex) => {
      const active = optionIndex === activeSearchSuggestionIndex;
      option.setAttribute("aria-selected", String(active));
      if (active) {
        search.setAttribute("aria-activedescendant", option.id);
        option.scrollIntoView({ block: "nearest" });
      }
    });
  }
  function selectSearchSuggestion(index) {
    const suggestion = currentSearchSuggestions[index];
    if (!suggestion) return;
    closeSearchSuggestions();
    if (suggestion.kind === "exam") {
      const route = examPageRoute(suggestion.exam);
      if (route) window.location.assign(route);
      else if (suggestion.vendor) goToVendor(suggestion.vendor);
      return;
    }
    if (suggestion.vendor) goToVendor(suggestion.vendor);
  }
  function renderSearchSuggestions() {
    const query = search.value.trim();
    if (!query) {
      closeSearchSuggestions();
      return;
    }

    currentSearchSuggestions = buildSearchSuggestions(query);
    activeSearchSuggestionIndex = -1;
    search.removeAttribute("aria-activedescendant");
    renderSuggestionOptions();
  }

  let serverSearchTimer = null;
  let serverSearchRequest = 0;
  async function searchServerExams(query) {
    const sb = window.supabaseClient ||
      (await import("/js/supabase.js")).supabaseClient;
    const escaped = String(query).replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escaped}%`;
    const [exact, code, name] = await Promise.all([
      sb
        .from("exams")
        .select("id,slug,name,exam_code,vendor_id")
        .eq("is_published", true)
        .ilike("exam_code", escaped)
        .limit(8),
      sb
        .from("exams")
        .select("id,slug,name,exam_code,vendor_id")
        .eq("is_published", true)
        .ilike("exam_code", pattern)
        .limit(8),
      sb
        .from("exams")
        .select("id,slug,name,exam_code,vendor_id")
        .eq("is_published", true)
        .ilike("name", pattern)
        .limit(8),
    ]);
    const error = [exact, code, name].find((result) => result.error)?.error;
    if (error) throw error;
    const rows = [];
    const seen = new Set();
    [...(exact.data || []), ...(code.data || []), ...(name.data || [])]
      .forEach((exam) => {
        if (seen.has(exam.id)) return;
        seen.add(exam.id);
        rows.push(exam);
      });
    return rows.slice(0, 8);
  }

  function updateServerSuggestions(query) {
    window.clearTimeout(serverSearchTimer);
    const request = ++serverSearchRequest;
    if (query.length < 2) return;
    serverSearchTimer = window.setTimeout(async () => {
      try {
        const serverExams = await searchServerExams(query);
        if (request !== serverSearchRequest) return;
        const local = buildSearchSuggestions(query);
        const seen = new Set(local.map((item) => item.key));
        serverExams.forEach((exam) => {
          const vendor = vendorsById.get(exam.vendor_id);
          const code = exam.exam_code || "";
          const key = `exam:${exam.vendor_id}:${exam.id}`;
          if (seen.has(key)) return;
          seen.add(key);
          local.push({
            key,
            kind: "exam",
            title: exam.name || exam.id,
            detail: [vendor?.name || exam.vendor_id, code ? `Code ${code}` : ""]
              .filter(Boolean)
              .join(" · "),
            type: code ? `Exam · Code ${code}` : "Exam",
            vendor,
            exam: {
              id: exam.id,
              slug: exam.slug || exam.id,
              vendorId: exam.vendor_id,
              examTitle: exam.name,
              examCode: code,
            },
          });
        });
        currentSearchSuggestions = local;
        activeSearchSuggestionIndex = -1;
        renderSuggestionOptions();
      } catch (error) {
        console.warn("Server exam search failed:", error);
      }
    }, 300);
  }

  filters.addEventListener("click", (event) => {
    const button = event.target.closest("[data-letter]");
    if (!button) return;
    activeLetter = button.dataset.letter;
    renderAll();
  });
  categoryFilters.addEventListener("click", (event) => {
    const button = event.target.closest("[data-category]");
    if (!button) return;
    activeCategory = button.dataset.category;
    renderAll();
  });
  search.addEventListener("input", () => {
    visibleVendorCount = 48;
    renderVendors();
    renderSearchSuggestions();
    updateDirectoryExamMatches(search.value);
    updateServerSuggestions(search.value.trim());
  });
  search.addEventListener("focus", renderSearchSuggestions);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !searchSuggestions.hidden) {
      event.preventDefault();
      closeSearchSuggestions();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (searchSuggestions.hidden) renderSearchSuggestions();
      if (!currentSearchSuggestions.length) return;
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex =
        activeSearchSuggestionIndex === -1
          ? direction === 1
            ? 0
            : currentSearchSuggestions.length - 1
          : activeSearchSuggestionIndex + direction;
      setActiveSearchSuggestion(nextIndex);
      return;
    }
    if (event.key === "Enter" && !searchSuggestions.hidden) {
      const index =
        activeSearchSuggestionIndex === -1
          ? 0
          : activeSearchSuggestionIndex;
      if (currentSearchSuggestions[index]) {
        event.preventDefault();
        selectSearchSuggestion(index);
      }
    }
  });
  searchSuggestionOptions.addEventListener("click", (event) => {
    const option = event.target.closest("[data-search-suggestion-index]");
    if (!option) return;
    selectSearchSuggestion(Number(option.dataset.searchSuggestionIndex));
  });
  document.addEventListener("click", (event) => {
    if (!searchShell.contains(event.target)) closeSearchSuggestions();
  });
  window.addEventListener("resize", positionSearchSuggestions);
  window.addEventListener("scroll", positionSearchSuggestions, true);
  clearSearch.addEventListener("click", () => {
    search.value = "";
    search.focus();
    updateDirectoryExamMatches("");
    renderVendors();
    renderSearchSuggestions();
  });
  sort.addEventListener("change", renderVendors);
  document.getElementById("resetFilters").addEventListener("click", () => {
    activeLetter = "All";
    activeCategory = "All";
    search.value = "";
    closeSearchSuggestions();
    sort.value = "az";
    renderAll();
  });

  const modalElement = document.getElementById("vendorModal");
  const vendorModal = new bootstrap.Modal(modalElement);
  const modalDialog = modalElement.querySelector(".modal-dialog");
  const vendorExamLibraryView = document.getElementById(
    "vendorExamLibraryView",
  );
  const vendorExamDetail = document.getElementById("vendorExamDetail");
  const vendorModalCategories = document.getElementById(
    "vendorModalCategories",
  );
  const vendorLibrarySearch = document.getElementById("vendorLibrarySearch");
  const vendorLibrarySearchControls = document.getElementById(
    "vendorLibrarySearchControls",
  );
  const vendorSearchEmpty = document.getElementById("vendorSearchEmpty");
  const vendorExamLibrary = document.getElementById("vendorExamLibrary");
  const vendorExamActionStatus = document.getElementById(
    "vendorExamActionStatus",
  );
  const vendorModalBody = modalElement.querySelector(".modal-body");
  let vendorExamListScrollTop = 0;

  function showVendorExamLibrary() {
    window.dispatchEvent(new CustomEvent("exam:closed"));
    activeExam = null;
    vendorExamDetail.hidden = true;
    vendorExamLibraryView.hidden = false;
    vendorModalCategories.hidden = vendorModalCategories.childElementCount === 0;
    vendorLibrarySearchControls.hidden = false;
    vendorModalBody.scrollTop = vendorExamListScrollTop;
  }

  function showVendorExamDetail(exam) {
    if (!vendorExamLibraryView.hidden) {
      vendorExamListScrollTop = vendorModalBody.scrollTop;
    }
    activeExam = exam;
    vendorExamLibraryView.hidden = true;
    vendorExamDetail.hidden = false;
    vendorModalCategories.hidden = true;
    vendorLibrarySearchControls.hidden = true;
    vendorModalBody.scrollTop = 0;
    const article = document.getElementById("vendorExamArticle");
    article.hidden = exam.vendorId !== article.dataset.vendorId;
    modalDialog.classList.remove("modal-lg");
    modalDialog.classList.add("modal-xl");
    vendorExamActionStatus.textContent = "";

    const coverImage = exam.coverImage || defaultExamCover;
    const cover = document.getElementById("vendorExamCover");
    cover.src = coverImage;
    cover.alt = `${exam.vendor} ${exam.examCode} exam preparation study guide cover`;
    document.getElementById("vendorExamVendor").textContent = exam.vendor;
    document.getElementById("vendorExamDetailTitle").textContent =
      exam.examCode ? `${exam.examCode} Dumps ${currentYear}` : exam.examTitle;
    document.getElementById("vendorExamMetrics").innerHTML = [
      ["Exam Code", exam.examCode],
      ["Vendor", exam.vendor],
      ["Exam Name", exam.examTitle],
      ["Content Update", exam.updatedYear],
      [
        "Questions",
        Number(exam.questionCount) > 0
          ? `${exam.questionCount}+ With Detailed Explanations`
          : "",
      ],
      ["Product Type", "Exam Prep Material & Practice Simulator"],
      ["File Format", "PDF + Exam Simulator"],
    ]
      .filter(([, value]) => String(value || "").trim())
      .map(([label, value]) => {
        const fullWidth = label === "Exam Code" ? ' class="exam-info-full"' : "";
        return `<div${fullWidth}><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong></div>`;
      })
      .join("");
    document.getElementById("vendorExamDescription").textContent =
      exam.detailDescription;
    document.getElementById("vendorExamBenefits").innerHTML = (
      exam.benefits || []
    )
      .map((benefit) => `<li>${escapeHTML(benefit)}</li>`)
      .join("");
    document.getElementById("vendorExamPrice").textContent =
      `$${Number(exam.price).toFixed(2)}`;
    document.getElementById("buyExamNow").textContent =
      `Buy Now for $${Number(exam.price).toFixed(2)}`;

    const previewImage = document.getElementById("examCoverPreviewImage");
    previewImage.src = coverImage;
    previewImage.alt = cover.alt;
    window.dispatchEvent(new CustomEvent("exam:detail", { detail: exam }));
  }

  // Text below the exam list: written in the admin panel (Vendors > Edit > Popup content),
  // or the default guide when nothing has been written for this vendor.
  async function loadVendorContent(vendor) {
    const box = document.getElementById("vendorContent");
    if (!box) return;
    box.hidden = true;
    box.replaceChildren();
    let html = "";
    try {
      const client = window.supabaseClient ||
        (await import("/js/supabase.js")).supabaseClient;
      const { data, error } = await client
        .from("vendors")
        .select("content")
        .eq("id", vendor.id)
        .maybeSingle();
      if (error) throw error;
      html = data?.content || "";
    } catch (error) {
      console.warn(`Could not load the content of ${vendor.id}; showing the default text:`, error);
    }
    if (currentVendor?.id !== vendor.id) return;
    html = html || window.buildVendorArticleHtml?.(vendor.name) || "";
    const sanitize = window.__examPublic?.sanitizeHTML;
    if (!html || !sanitize) return;
    box.replaceChildren(sanitize(html));
    box.hidden = false;
  }

  function openVendor(vendor, requestedExamId = "") {
    currentVendor = vendor;
    document.getElementById("vendorModalTitle").textContent = vendor.name;
    document.getElementById("vendorModalDescription").textContent =
      vendor.description;
    const fallbackText = vendor.logoText || vendor.name;
    const fallbackFontSize = fitVendorLogoFallback(fallbackText);
    const logo = vendor.logoUrl
      ? `<img src="${escapeHTML(vendor.logoUrl)}" alt="${escapeHTML(vendor.name)} logo" width="84" height="84" decoding="async" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><span class="vendor-logo-fallback" style="font-size:${fallbackFontSize}px" hidden>${escapeHTML(fallbackText)}</span>`
      : `<span class="vendor-logo-fallback" style="font-size:${fallbackFontSize}px">${escapeHTML(fallbackText)}</span>`;
    document.getElementById("vendorModalLogo").innerHTML = logo;
    const certifications = vendor.certifications || [];
    const visibleCertifications =
      activeCategory === "All"
        ? certifications
        : certifications.filter((certification) =>
            (certification.categories || []).includes(activeCategory),
          );
    const modalCategories = [
      ...new Set(
        visibleCertifications.flatMap(
          (certification) => certification.categories || [],
        ),
      ),
    ];
    document.getElementById("vendorModalCategories").innerHTML = (
      modalCategories.length ? modalCategories : vendor.categories || []
    )
      .map(
        (category) =>
          `<span class="vendor-category">${escapeHTML(category)}</span>`,
      )
      .join("");
    let vendorLibraryExams = [];
    let vendorExamLoadState = "loading";
    let vendorExamLoadError = "";
    activeVendorLibraryExams = vendorLibraryExams;
    vendorExamListScrollTop = 0;
    vendorModalBody.scrollTop = 0;
    showVendorExamLibrary();
    const demoCartSection = document.getElementById("demoCartSection");
    vendorLibrarySearch.value = requestedExamId;

    loadVendorContent(vendor);

    async function loadVendorExams() {
      vendorExamLoadState = "loading";
      vendorExamLoadError = "";
      renderVendorLibrary();
      try {
        const client = window.supabaseClient ||
          (await import("/js/supabase.js")).supabaseClient;
        const rows = await fetchAll(() =>
          client
            .from("exams")
            .select("id,slug,name,exam_code,vendor_id,short_description,detail_description,question_count,updated_year,price,sale_price,simulator_price,bundle_price,engine_enabled,access_type,cover_image,formats")
            .eq("vendor_id", vendor.id)
            .eq("is_published", true)
            .order("name")
            .order("id")
        );
        if (currentVendor?.id !== vendor.id) return;
        vendorLibraryExams = rows.map((row) => {
          const normalPrice = Number(row.price);
          const sale = Number(row.sale_price);
          const onSale = sale > 0 && sale < normalPrice;
          return {
            id: row.id,
            slug: row.slug || row.id,
            sourceSlug: row.slug || row.id,
            vendorId: row.vendor_id,
            vendor: vendor.name,
            examCode: row.exam_code || "",
            examTitle: row.name,
            shortDescription: row.short_description || "",
            detailDescription: row.detail_description || row.short_description || "",
            questionCount: row.question_count || "",
            updatedYear: row.updated_year || "2026",
            price: onSale ? sale : normalPrice,
            originalPrice: onSale ? normalPrice : null,
            engineEnabled: row.engine_enabled !== false,
            simulatorPrice: row.simulator_price,
            bundlePrice: row.bundle_price,
            formats: row.formats || [],
            accessType: row.access_type || "Instant Access",
            coverImage: row.cover_image || defaultExamCover,
          };
        });
        if (window.ExamRoutes) {
          vendorLibraryExams = window.ExamRoutes.assignExamSlugs(
            vendorLibraryExams,
            vendors,
          );
        }
        activeVendorLibraryExams = vendorLibraryExams;
        vendorExamLoadState = "success";
        const requestedExam = vendorLibraryExams.find(
          (exam) => exam.id === requestedExamId || exam.slug === requestedExamId,
        );
        if (requestedExam) showVendorExamDetail(requestedExam);
      } catch (error) {
        console.error(`Could not load published exams for ${vendor.id}:`, error);
        vendorExamLoadState = "error";
        vendorExamLoadError = "Could not load exams. Please try again.";
      }
      if (currentVendor?.id !== vendor.id) return;
      modalDialog.classList.toggle("modal-xl", vendorLibraryExams.length > 0);
      modalDialog.classList.toggle("modal-lg", vendorLibraryExams.length === 0);
      renderVendorLibrary();
    }

    function renderVendorLibrary() {
      const term = vendorLibrarySearch.value.trim().toLowerCase();
      const filteredCertifications = visibleCertifications.filter(
        (certification) =>
          !term ||
          `${certification.name || ""} ${certification.code || ""} ${certification.credentialCode || ""} ${certification.description || ""}`
            .toLowerCase()
            .includes(term),
      );
      const filteredExams = vendorLibraryExams.filter(
        (exam) =>
          !term ||
          `${exam.id || ""} ${exam.examCode || ""} ${exam.examTitle || ""} ${exam.shortDescription || ""} ${exam.detailDescription || ""} ${exam.description || ""}`
            .toLowerCase()
            .includes(term),
      );
      vendorExamLibrary.innerHTML = vendorExamLoadState === "loading"
        ? `<li class="sk-card" aria-hidden="true"><span class="sk sk-line" style="width:20%"></span><span class="sk sk-line" style="width:75%"></span><span class="sk sk-line" style="width:45%"></span></li>`.repeat(4)
        : vendorExamLoadState === "error"
          ? `<li class="certification-empty" role="alert">${escapeHTML(vendorExamLoadError)} <button type="button" class="btn btn-sm btn-outline-light" data-retry-vendor-exams>Retry</button></li>`
          : filteredExams.length
            ? filteredExams
                .map((exam) => {
                  const metrics = [
                    exam.questionCount,
                    exam.updatedYear ? `Updated ${exam.updatedYear}` : "",
                  ].filter(Boolean);
                  const hasPrice =
                    exam.price !== null &&
                    exam.price !== undefined &&
                    Number.isFinite(Number(exam.price));
                  const price = hasPrice
                    ? `$${Number(exam.price).toFixed(2)}`
                    : "";
                  const formats = Array.isArray(exam.formats)
                    ? exam.formats
                        .filter((format) => typeof format === "string" && format.trim())
                        .map((format) => format.trim())
                        .join(", ")
                    : "";
                  const detailUrl = examPageRoute(exam) || "#";
                  return `
          <li>
            <a class="vendor-exam-row" href="${escapeHTML(detailUrl)}" data-exam-id="${escapeHTML(exam.id)}" aria-label="View details for ${escapeHTML(exam.examTitle)}">
            <div class="vendor-exam-row-information">
              <img class="vendor-exam-row-cover" src="${escapeHTML(exam.coverImage || defaultExamCover)}" alt="${escapeHTML(exam.examCode)} exam preparation book cover" width="1024" height="1024" loading="lazy" decoding="async">
              <div>
                <span class="vendor-exam-row-code">${escapeHTML(exam.examCode)}</span>
                ${metrics.length ? `<span class="vendor-exam-row-meta">${metrics.map(escapeHTML).join(" · ")}</span>` : ""}
                <h4 class="vendor-exam-row-title">${escapeHTML(exam.examTitle)}</h4>
                <p class="vendor-exam-row-description">${escapeHTML(exam.shortDescription)}</p>
              </div>
            </div>
            <div class="vendor-exam-row-actions">
              ${price ? `<span class="vendor-exam-row-price">${price}</span>` : ""}
              ${exam.accessType ? `<span class="vendor-exam-row-access">${formats ? `${escapeHTML(formats)} · ` : ""}${escapeHTML(exam.accessType)}</span>` : ""}
              <span class="vendor-exam-row-button">Details <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></span>
            </div>
            </a>
          </li>`;
                })
                .join("")
            : term
              ? ""
              : `<li class="certification-empty">No verified exam listings are available for this vendor.</li>`;
      vendorSearchEmpty.hidden =
        !term ||
        vendorExamLoadState !== "success" ||
        filteredCertifications.length > 0 ||
        filteredExams.length > 0;
      vendorExamLibrary.querySelector("[data-retry-vendor-exams]")?.addEventListener(
        "click",
        loadVendorExams,
      );
    }
    vendorLibrarySearch.oninput = renderVendorLibrary;
    renderVendorLibrary();
    loadVendorExams();
    demoCartSection.hidden = !(vendor.exams || []).length;

    const examList = document.getElementById("examList");
    examList.innerHTML =
      (vendor.exams || [])
        .map(
          (exam) => `
      <div class="exam-item">
        <div><h4>${escapeHTML(exam.name)}</h4><p>Demo cart item · not an official exam</p></div>
        <div class="d-flex align-items-center gap-3"><span class="exam-price">$${Number(exam.price).toFixed(2)}</span><button class="btn btn-orange add-product" data-exam="${escapeHTML(exam.id)}"><i class="fa-solid fa-cart-plus me-1"></i> Add</button></div>
      </div>`,
        )
        .join("") ||
      `<p class="muted-copy">No sample products have been added for this vendor yet.</p>`;
    vendorModal.show();
  }
  document
    .getElementById("backToExamLibrary")
    .addEventListener("click", () => {
      if (examPathPattern.test(window.location.pathname)) {
        window.history.replaceState(
          { vendorId: currentVendor?.id },
          "",
          currentVendor ? `/vendors/${currentVendor.id}/` : "/vendors/",
        );
      }
      showVendorExamLibrary();
    });
  document.getElementById("previewExamCover").addEventListener("click", () => {
    if (activeExam) document.getElementById("examCoverPreview").showModal();
  });
  document
    .getElementById("closeExamCoverPreview")
    .addEventListener("click", () => {
      document.getElementById("examCoverPreview").close();
    });
  document
    .getElementById("examCoverPreview")
    .addEventListener("click", (event) => {
      if (event.target === event.currentTarget) event.currentTarget.close();
    });
  document.getElementById("addExamToCart").addEventListener("click", () => {
    if (!activeExam) return;
    if (!window.CertiCart?.add) {
      vendorExamActionStatus.textContent =
        "Cart integration is unavailable. The item was not added.";
      return;
    }
    window.CertiCart.add(
      {
        id: activeExam.id,
        name: activeExam.examTitle,
        code: activeExam.examCode,
        price: activeExam.price,
      },
      activeExam.vendor,
    );
    vendorExamActionStatus.textContent = `${activeExam.examTitle} added to your cart.`;
  });
  document.getElementById("buyExamNow").addEventListener("click", () => {
    if (!activeExam) return;
    if (!window.CertiCart?.add) {
      vendorExamActionStatus.textContent =
        "Cart integration is unavailable. The item was not added.";
      return;
    }
    window.CertiCart.add(
      {
        id: activeExam.id,
        name: activeExam.examTitle,
        code: activeExam.examCode,
        price: activeExam.price,
      },
      activeExam.vendor,
    );
    window.location.href = "/checkout.html";
  });
  grid.addEventListener("click", (event) => {
    const link = event.target.closest("[data-vendor]");
    if (!link) return;
    event.preventDefault();
    const vendor = vendors.find((item) => item.id === link.dataset.vendor);
    if (vendor) goToVendor(vendor);
  });
  document.getElementById("examList").addEventListener("click", (event) => {
    const button = event.target.closest(".add-product");
    if (!button || !currentVendor) return;
    const exam = currentVendor.exams.find(
      (item) => item.id === button.dataset.exam,
    );
    if (exam) window.CertiCart?.add(exam, currentVendor.name);
  });

  function openExamRoute(codeSlug) {
    const exam = examLibrary.find(
      (item) => examCodeSlug(item) === codeSlug.toLowerCase(),
    );
    const vendor = exam && vendorsById.get(exam.vendorId);
    if (!exam || !vendor) return false;
    openVendor(vendor, exam.id);
    return true;
  }

  window.addEventListener("popstate", () => {
    const path = window.location.pathname;
    const examMatch = path.match(examPathPattern);
    if (examMatch) {
      if (!openExamRoute(examMatch[1])) {
        window.history.replaceState(null, "", "/vendors/");
      }
      return;
    }
    const vendorMatch = path.match(vendorPathPattern);
    const vendor = vendorMatch && vendorsById.get(vendorMatch[1]);
    if (vendor) {
      openVendor(vendor);
      return;
    }
    if (activeExam) showVendorExamLibrary();
    vendorModal.hide();
  });

  modalElement.addEventListener("hidden.bs.modal", () => {
    const path = window.location.pathname;
    if (vendorPathPattern.test(path) || examPathPattern.test(path)) {
      window.history.replaceState(null, "", "/vendors/");
    }
  });

  const heroVendorCount = document.getElementById("heroVendorCount");
  if (heroVendorCount) heroVendorCount.textContent = vendors.length;
  renderAll();

  window.dataReady?.then(() => {
    if (!Array.isArray(window.VENDORS)) return;
    const freshVendors = window.VENDORS;
    vendors = freshVendors;
    vendorsById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
    if (heroVendorCount) heroVendorCount.textContent = vendors.length;
    renderAll();
    const query = new URLSearchParams(window.location.search);
    const routeVendorId =
      query.get("vendor") || window.location.pathname.match(vendorPathPattern)?.[1];
    const refreshedVendor = routeVendorId && vendorsById.get(routeVendorId);
    if (refreshedVendor && currentVendor !== refreshedVendor) {
      openVendor(refreshedVendor, query.get("exam") || "");
    }
  });

  const pendingPath = sessionStorage.getItem("examTurboPendingPath");
  if (initialSearch) updateDirectoryExamMatches(initialSearch);
  if (pendingPath) {
    sessionStorage.removeItem("examTurboPendingPath");
    const pendingMatch = pendingPath.match(examPathPattern);
    if (pendingMatch) {
      window.history.replaceState(
        { examCode: pendingMatch[1].toLowerCase() },
        "",
        `/exams/${pendingMatch[1].toLowerCase()}`,
      );
    }
    if (vendorPathPattern.test(pendingPath)) {
      window.history.replaceState(null, "", pendingPath);
    }
  }

  const examRoute = window.location.pathname.match(examPathPattern);
  if (examRoute) {
    if (!openExamRoute(examRoute[1])) {
      window.history.replaceState(null, "", "/vendors/");
    }
  } else {
    const vendorRoute = window.location.pathname.match(vendorPathPattern);
    if (vendorRoute && vendorsById.has(vendorRoute[1])) {
      openVendor(vendorsById.get(vendorRoute[1]));
    }
    const query = new URLSearchParams(window.location.search);
    const requestedVendor = query.get("vendor");
    if (requestedVendor) {
      const vendor = vendors.find((item) => item.id === requestedVendor);
      if (vendor) openVendor(vendor, query.get("exam") || "");
    }
  }
})();

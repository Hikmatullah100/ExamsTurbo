// Exam page (/vendors/<vendor>/<exam>/).
// Two ways this page can run:
//  1) A page that was generated at build time (window.EXAM_PAGE_DATA is set).
//     Price, discount, title, code etc. are refreshed from the database as soon as the page opens,
//     so changes made in the admin panel show up without rebuilding the site.
//  2) The shared template (exam-template.html, served by 404.html for exams that have no generated page yet).
//     The exam is found from the address in the browser and the whole page is filled from the database.
// data-loader.js has a top-level await, so when the code below runs window.EXAMS / window.EXAM_CONTENT are ready.
import "./data-loader.js";

(() => {
  const status = document.getElementById("vendorExamActionStatus");
  const baked =
    window.EXAM_PAGE_DATA && window.EXAM_PAGE_DATA.exam
      ? window.EXAM_PAGE_DATA
      : null;

  const $ = (selector) => document.querySelector(selector);
  const setText = (selector, value) => {
    const el = $(selector);
    if (el) el.textContent = value;
  };
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
          c
        ],
    );
  const money = (value) => `$${Number(value).toFixed(2)}`;
  const normalizePath = (value) =>
    String(value || "").replace(/\/+$/, "").toLowerCase();

  // Price with the old price crossed out and a "-20%" tag while a discount is active.
  function priceMarkup(exam) {
    const now = money(exam.price);
    const was = Number(exam.originalPrice);
    if (!Number.isFinite(was) || was <= Number(exam.price)) return now;
    const off = Math.round((1 - Number(exam.price) / was) * 100);
    return `<s style="opacity:.6;font-size:.7em;margin-right:6px;font-weight:600">${money(was)}</s>${now}<span style="margin-left:8px;padding:2px 7px;border-radius:6px;background:#ff8a1f;color:#071a2f;font-size:.55em;font-weight:800;vertical-align:middle">-${off}%</span>`;
  }

  function articleHtml(article) {
    if (!article) return "";
    const list = (items) =>
      `<ul>${(items || []).map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;
    return `<h2>${esc(article.heading)}</h2>
    <p>${esc(article.introduction)}</p>
    <h3>Benefits of ${esc(article.label)} Certification</h3>
    ${list(article.benefits)}
    <h3>How to Prepare for ${esc(article.label)} Exams</h3>
    <p>${esc(article.preparation)}</p>
    <h3>Why Choose Our ${esc(article.label)} Preparation Resources?</h3>
    ${list(article.whyChoose)}
    <p>${esc(article.final)}</p>`;
  }

  // The exam as it is in the database right now.
  // list === null means the database could not be reached (keep whatever the page already shows).
  function findCurrent() {
    const list = Array.isArray(window.EXAMS) ? window.EXAMS : null;
    if (!list) return { list: null, exam: null };
    const requestedId = new URLSearchParams(window.location.search).get("exam");
    if (requestedId) {
      return {
        list,
        exam:
          list.find(
            (item) =>
              String(item.id) === requestedId ||
              String(item.slug) === requestedId ||
              String(item.sourceSlug) === requestedId,
          ) || null,
      };
    }
    if (baked) {
      return {
        list,
        exam: list.find((item) => String(item.id) === String(baked.exam.id)) || null,
      };
    }
    const here = normalizePath(window.location.pathname);
    const routes = window.ExamRoutes;
    const exam =
      list.find(
        (item) =>
          normalizePath(routes?.pagePath(item, window.VENDORS || [])) === here,
      ) || null;
    return { list, exam };
  }

  function setButtonsEnabled(enabled) {
    ["buyExamNow", "addExamToCart"].forEach((id) => {
      const button = document.getElementById(id);
      if (button) button.disabled = !enabled;
    });
  }

  function applyExam(exam, fullPage) {
    const initialDemoButton = document.getElementById("examDemoButton");
    if (initialDemoButton) initialDemoButton.hidden = exam.engineEnabled !== true;
    const initialOptions = document.getElementById("examProductOptions");
    if (initialOptions) initialOptions.hidden = exam.engineEnabled !== true;
    setText(".vendor-exam-information .section-kicker", exam.vendor);
    setText("#vendorExamDetailTitle", exam.examTitle);
    const metrics = document.querySelectorAll(".vendor-exam-metrics strong");
    [
      exam.examCode || "Not specified",
      exam.questionCount || "Not specified",
      exam.updatedYear || "2026",
    ].forEach((value, index) => {
      if (metrics[index]) metrics[index].textContent = value;
    });
    setText(".vendor-exam-description", exam.detailDescription || "");
    const benefits = $(".vendor-exam-benefits");
    if (benefits) {
      benefits.replaceChildren(
        ...(exam.benefits || []).map((benefit) => {
          const li = document.createElement("li");
          li.textContent = benefit;
          return li;
        }),
      );
    }
    const price = $(".vendor-exam-price");
    if (price) price.innerHTML = priceMarkup(exam);
    setText("#buyExamNow", `Buy Now for ${money(exam.price)}`);
    setText(".vendor-exam-access span", exam.accessType || "Instant Access");

    const cover = document.getElementById("vendorExamCover");
    if (cover && exam.coverImage) {
      cover.src = exam.coverImage;
      cover.alt = `${exam.vendor} ${exam.examCode} exam preparation study guide cover`;
    }
    const preview = document.getElementById("examCoverPreviewImage");
    if (preview && exam.coverImage) {
      preview.src = exam.coverImage;
      preview.alt = `Preview of the ${exam.examCode} study guide cover`;
    }

    const crumbs = document.querySelectorAll(".exam-breadcrumb li");
    if (crumbs.length >= 4) {
      const vendorLink = crumbs[2].querySelector("a");
      if (vendorLink) {
        vendorLink.textContent = exam.vendor;
        vendorLink.href = `/vendors/?vendor=${encodeURIComponent(exam.vendorId)}#vendors`;
      }
      crumbs[3].textContent = exam.examCode || exam.examTitle;
    }

    if (fullPage) {
      document.title = `${exam.examCode || exam.examTitle} Exam Preparation | ExamsTurbo`;
      const description = document.querySelector('meta[name="description"]');
      if (description) {
        description.setAttribute(
          "content",
          exam.detailDescription ||
            `Independent ${exam.vendor} ${exam.examCode} exam preparation resources and digital study materials on ExamsTurbo.`,
        );
      }
      const canonical = document.querySelector('link[rel="canonical"]');
      const pagePath = window.ExamRoutes?.pagePath(exam, window.VENDORS || []);
      if (canonical && pagePath) canonical.href = `https://examsturbo.com${pagePath}`;
      const article = document.getElementById("vendorExamArticle");
      if (article) article.innerHTML = articleHtml(exam.article);
    }
    setButtonsEnabled(true);
  }

  function showUnavailable(message) {
    setButtonsEnabled(false);
    if (status) status.textContent = message;
  }

  const { list, exam: fresh } = findCurrent();
  let current = fresh || (baked ? baked.exam : null);

  if (!baked && !fresh) {
    // Template page but no exam matches this address.
    document.title = "Exam Not Found | ExamsTurbo";
    setText("#vendorExamDetailTitle", list ? "Exam not found" : "Exam could not be loaded");
    setText(".vendor-exam-information .section-kicker", "ExamsTurbo");
    setText(
      ".vendor-exam-description",
      list
        ? "This exam is not available. Please browse the vendor library."
        : "The exam details could not be loaded right now. Please reload this page.",
    );
    const panel = document.getElementById("examPurchasePanel");
    if (panel) panel.hidden = true;
    return;
  }

  if (baked && list && !fresh) {
    // The page was generated earlier, but the exam is no longer published.
    showUnavailable("This exam is no longer available.");
  } else if (fresh) {
    applyExam(fresh, !baked);
  } else {
    setButtonsEnabled(true); // database unreachable: keep the generated content
  }

  // Newest published content wins; the generated copy is only a fallback.
  const freshContent = (window.EXAM_CONTENT || {})[current.id];
  const content = freshContent || (baked ? baked.content : null);
  if (content) {
    window.EXAM_CONTENT = { ...(window.EXAM_CONTENT || {}), [current.id]: content };
  }

  let selectedProduct = "pdf";

  function addToCart(openCart) {
    if (selectedProduct !== "pdf") return;
    if (!window.CertiCart?.add) {
      status.textContent =
        "Cart integration is unavailable. The item was not added.";
      return;
    }
    window.CertiCart.add(
      {
        id: current.id,
        name: current.examTitle,
        code: current.examCode,
        price: current.price,
        product: "pdf",
      },
      current.vendor,
    );
    status.textContent = `${current.examTitle} added to your cart.`;
    if (openCart) document.getElementById("openCart")?.click();
  }

  document
    .getElementById("addExamToCart")
    ?.addEventListener("click", () => addToCart(false));
  document
    .getElementById("buyExamNow")
    ?.addEventListener("click", () => addToCart(true));

  async function loadEngineConfig() {
    if (!window.TEST_ENGINE_CONFIG) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "/js/test-engine-config.js";
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }
  }

  function openInlineEngine() {
    let overlay = document.getElementById("engineInlineOverlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "engineInlineOverlay";
      overlay.className = "engine-inline-overlay";
      overlay.innerHTML = `
        <div class="engine-inline-dialog" role="dialog" aria-modal="true" aria-label="Test Engine">
          <button type="button" class="engine-inline-close" id="engineInlineClose" aria-label="Close Test Engine">
            <i class="fa-solid fa-xmark"></i> Close
          </button>
          <iframe id="engineInlineFrame" title="ExamsTurbo Test Engine"></iframe>
        </div>`;
      document.body.appendChild(overlay);
    }
    document.getElementById("engineInlineFrame").src =
      `/engine/?exam=${encodeURIComponent(current.id)}&embed=1&v=20261225-0644`;
    overlay.classList.add("open");
    document.body.style.overflow = "hidden";
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) closeInlineEngine();
    });
    document.addEventListener("keydown", function closeOnEscape(event) {
      if (event.key === "Escape" && overlay.classList.contains("open")) {
        closeInlineEngine();
        document.removeEventListener("keydown", closeOnEscape);
      }
    });
  }

  function closeInlineEngine() {
    const overlay = document.getElementById("engineInlineOverlay");
    if (!overlay) return;
    overlay.classList.remove("open");
    document.getElementById("engineInlineFrame").src = "about:blank";
    document.body.style.overflow = "";
  }

  async function renderProductOptions() {
    if (current.engineEnabled !== true) {
      const detail = document.querySelector(".vendor-exam-detail");
      const pdfPrice = Number(current.price);
      const questionCount = current.questionCount || "Not specified";
      const access = current.accessType || "Instant Access";
      let options = document.getElementById("examProductOptions");
      if (detail) {
        if (!options) {
          options = document.createElement("section");
          options.id = "examProductOptions";
          const article = document.getElementById("vendorExamArticle");
          detail.insertBefore(options, article);
        }
        options.hidden = false;
        options.className = "exam-product-options exam-product-options-pdf-only";
        options.innerHTML = `
          <div class="etbar">
            <i class="etbar-icon fa-solid fa-file-pdf"></i>
            <div class="etbar-info">
              <div class="etbar-title">PDF Study Guide</div>
              <ul class="etbar-list">
                <li>Digital study guide</li>
                <li>${esc(questionCount)} questions</li>
                <li>Access: ${esc(access)}</li>
              </ul>
            </div>
            <div class="etbar-price">$${pdfPrice.toFixed(2)}</div>
            <button type="button" class="etbar-btn">Buy PDF</button>
          </div>
        `;
      }
      const purchasePanel = document.getElementById("examPurchasePanel");
      if (purchasePanel) purchasePanel.hidden = false;
      const demoButton = document.getElementById("examDemoButton");
      if (demoButton) demoButton.remove();
      const buyButton = document.getElementById("buyExamNow");
      const addButton = document.getElementById("addExamToCart");
      if (buyButton) {
        buyButton.disabled = false;
        buyButton.textContent = `Buy Now for $${Number(current.price).toFixed(2)}`;
      }
      if (addButton) {
        addButton.disabled = false;
        addButton.innerHTML = '<i class="fa-solid fa-cart-plus me-2"></i>Add to Cart';
      }
      document.querySelector(".exam-product-options-pdf-only .etbar-btn")?.addEventListener("click", () => addToCart(true));
      return;
    }
    await loadEngineConfig().catch(() => {});
    const config = window.TEST_ENGINE_CONFIG || {};
    const enginePrice = Number(config.ENGINE_PRICE || 60);
    const bundlePrice = Number(config.BUNDLE_PRICE || 65);
    const examEnginePrice = current.simulatorPrice === null ||
      current.simulatorPrice === undefined ||
      current.simulatorPrice === ""
      ? enginePrice
      : Number(current.simulatorPrice);
    const examBundlePrice = current.bundlePrice === null ||
      current.bundlePrice === undefined ||
      current.bundlePrice === ""
      ? bundlePrice
      : Number(current.bundlePrice);
    const pdfPrice = Number(current.price);
    const saving = pdfPrice + examEnginePrice - examBundlePrice;
    const questionCount = current.questionCount || "Not specified";
    const access = current.accessType || "Instant Access";

    const detail = document.querySelector(".vendor-exam-detail");
    if (!detail) return;
    const purchasePanel = document.getElementById("examPurchasePanel");
    if (purchasePanel) purchasePanel.hidden = false;
    let options = document.getElementById("examProductOptions");
    if (!options) {
      options = document.createElement("section");
      options.id = "examProductOptions";
      const article = document.getElementById("vendorExamArticle");
      detail.insertBefore(options, article);
    }
    options.hidden = false;
    options.className = "exam-product-options";
    options.innerHTML = `
      <div class="exam-product-heading">
        <div class="section-kicker">CHOOSE YOUR OPTION</div>
        <h2>Study format and access</h2>
      </div>
      <div class="exam-product-grid">
        <article class="exam-product-card selected" data-product="pdf" tabindex="0" role="button" aria-label="Select PDF Study Guide">
          <div class="exam-product-icon"><i class="fa-solid fa-file-pdf"></i></div>
          <h3>PDF Study Guide</h3>
          <div class="exam-product-price">$${pdfPrice.toFixed(2)} <small>PDF price</small></div>
          <ul>
            <li>Digital study guide</li>
            <li>${esc(questionCount)} questions</li>
            <li>Access: ${esc(access)}</li>
          </ul>
          <button type="button" class="btn btn-orange" id="buyPdfOption">Buy PDF</button>
        </article>
        <article class="exam-product-card exam-product-popular" data-product="simulator" tabindex="0" role="button" aria-label="Select Exam Simulator">
          <span class="exam-product-badge">Exam Simulator</span>
          <div class="exam-product-icon"><i class="fa-solid fa-gauge-high"></i></div>
          <h3>Exam Simulator</h3>
          <div class="exam-product-price">$${examEnginePrice.toFixed(2)} <small>Simulator price</small></div>
          <ul>
            <li>Rapid mode</li>
            <li>Practice mode</li>
            <li>Exam mode</li>
            <li>3 months of simulator access</li>
          </ul>
          <button type="button" class="btn btn-outline-light" id="tryEngineOption"><i class="fa-solid fa-play me-1"></i> Try Demo</button>
          <button type="button" class="btn btn-secondary mt-2" disabled>Coming soon</button>
        </article>
        <article class="exam-product-card" data-product="bundle" tabindex="0" role="button" aria-label="Select PDF and Exam Simulator bundle">
          <div class="exam-product-icon"><i class="fa-solid fa-layer-group"></i></div>
          <h3>PDF + Exam Simulator</h3>
          <div class="exam-product-price">$${examBundlePrice.toFixed(2)} <small>Bundle price</small></div>
          <p class="exam-product-saving">Save $${Math.max(0, saving).toFixed(2)} compared with buying separately</p>
          <ul>
            <li>PDF study guide</li>
            <li>Rapid, Practice and Exam modes</li>
            <li>3 months of simulator access</li>
          </ul>
          <button type="button" class="btn btn-secondary" disabled>Coming soon</button>
        </article>
      </div>
      <p class="exam-product-note">PDF purchases use the existing cart and checkout. Simulator and bundle purchases are not enabled yet.</p>
    `;

    const purchaseTitle = purchasePanel?.querySelector("h2");
    const purchasePrice = purchasePanel?.querySelector(".vendor-exam-price");
    const purchaseAccess = purchasePanel?.querySelector(".vendor-exam-access span");
    const buyButton = document.getElementById("buyExamNow");
    const addButton = document.getElementById("addExamToCart");

    let demoButton = document.getElementById("examDemoButton");
    if (!demoButton && purchasePanel) {
      demoButton = document.createElement("button");
      demoButton.id = "examDemoButton";
      demoButton.type = "button";
      demoButton.className = "btn btn-outline-light w-100";
      demoButton.innerHTML =
        '<i class="fa-solid fa-play me-2" aria-hidden="true"></i>Exam Simulator';
      purchasePanel.append(demoButton);
    }
    if (demoButton) demoButton.hidden = false;
    demoButton?.addEventListener("click", openInlineEngine);

    function selectProduct(product) {
      selectedProduct = product;
      options.querySelectorAll("[data-product]").forEach((card) => {
        card.classList.toggle("selected", card.dataset.product === product);
      });

      if (product === "simulator") {
        if (purchaseTitle) purchaseTitle.textContent = "Exam Simulator";
        if (purchasePrice) purchasePrice.innerHTML = `$${examEnginePrice.toFixed(2)} <small>3 months</small>`;
        if (purchaseAccess) purchaseAccess.textContent = "3 months of access";
        if (buyButton) {
          buyButton.textContent = "Coming soon";
          buyButton.disabled = true;
        }
        if (addButton) {
          addButton.textContent = "Coming soon";
          addButton.disabled = true;
        }
      } else if (product === "bundle") {
        if (purchaseTitle) purchaseTitle.textContent = "PDF + Exam Simulator";
        if (purchasePrice) purchasePrice.innerHTML = `$${examBundlePrice.toFixed(2)} <small>Bundle · 3 months</small>`;
        if (purchaseAccess) purchaseAccess.textContent = "PDF + 3 months of simulator access";
        if (buyButton) {
          buyButton.textContent = "Coming soon";
          buyButton.disabled = true;
        }
        if (addButton) {
          addButton.textContent = "Coming soon";
          addButton.disabled = true;
        }
      } else {
        if (purchaseTitle) purchaseTitle.textContent = "Get Exam Study Guide";
        if (purchasePrice) purchasePrice.innerHTML = priceMarkup(current);
        if (purchaseAccess) purchaseAccess.textContent = access;
        if (buyButton) {
          buyButton.textContent = `Buy Now for $${pdfPrice.toFixed(2)}`;
          buyButton.disabled = false;
        }
        if (addButton) {
          addButton.innerHTML = '<i class="fa-solid fa-cart-plus me-2"></i>Add to Cart';
          addButton.disabled = false;
        }
      }
    }

    document.getElementById("buyPdfOption")?.addEventListener("click", () => {
      selectProduct("pdf");
      addToCart(true);
    });
    document.getElementById("tryEngineOption")?.addEventListener("click", () => {
      selectProduct("simulator");
      openInlineEngine();
    });
    options.querySelectorAll("[data-product]").forEach((card) => {
      card.addEventListener("click", (event) => {
        if (event.target.closest("#tryEngineOption")) return;
        if (event.target.closest("#buyPdfOption")) return;
        selectProduct(card.dataset.product);
      });
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectProduct(card.dataset.product);
        }
      });
    });

    selectProduct("pdf");
  }

  document.addEventListener("click", (event) => {
    if (event.target.closest("#engineInlineClose")) closeInlineEngine();
  });
  document.getElementById("engineInlineOverlay")?.addEventListener("mousedown", (event) => {
    if (event.target === event.currentTarget) closeInlineEngine();
  });

  renderProductOptions().catch((error) => {
    status.textContent = `Product options could not be loaded: ${error.message}`;
  });

  const preview = document.getElementById("examCoverPreview");
  document.getElementById("previewExamCover")?.addEventListener("click", () => {
    preview?.showModal();
  });
  document
    .getElementById("closeExamCoverPreview")
    ?.addEventListener("click", () => preview?.close());
  preview?.addEventListener("click", (event) => {
    if (event.target === preview) preview.close();
  });

  if (!(baked && list && !fresh)) {
    window.dispatchEvent(new CustomEvent("exam:detail", { detail: current }));
  }
})();

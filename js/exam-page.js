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
    if (initialDemoButton) initialDemoButton.hidden = false;
    const vendorLink = document.getElementById("vendorExamVendorLink");
    if (vendorLink) {
      vendorLink.textContent = exam.vendor;
      vendorLink.href = `/vendors/?vendor=${encodeURIComponent(exam.vendorId)}#vendors`;
    }
    setText("#vendorExamDetailTitle", exam.examTitle);
    const fileFormat = Array.isArray(exam.formats)
      ? (exam.formats.filter((value) => typeof value === "string" && value.trim()).join(", ") || "PDF")
      : "PDF";
    const metricItems = [
      ["Exam Code", exam.examCode],
      ["Vendor", exam.vendor],
      ["File Format", fileFormat],
      ["Content Update", exam.updatedYear],
      ["Questions", exam.questionCount],
      ["Product Type", "Digital Practice Material"],
      ["Access", exam.accessType],
    ].filter(([, value]) => String(value || "").trim());
    const metrics = document.getElementById("vendorExamMetrics");
    if (metrics) {
      metrics.innerHTML = metricItems.map(([label, value], index) => {
        const safeValue = esc(value);
        const fullWidth = index === 0 ? " exam-info-full" : "";
        const vendorValue = label === "Vendor"
          ? `<a href="/vendors/?vendor=${encodeURIComponent(exam.vendorId)}#vendors">${safeValue}</a>`
          : safeValue;
        return `<div class="${fullWidth ? "exam-info-full" : ""}"><span>${esc(label)}</span><strong>${vendorValue}</strong></div>`;
      }).join("");
    }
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

  function getSelectedProductData() {
    const prices = window.__examPrices || {};
    if (selectedProduct === "engine") {
      return { cartProduct: "engine", price: Number(prices.engine) };
    }
    if (selectedProduct === "bundle") {
      return { cartProduct: "bundle", price: Number(prices.bundle) };
    }
    return { cartProduct: "pdf", price: Number(current.price) };
  }

  function addToCart(openCart) {
    if (selectedProduct === "engine" && current.engineEnabled !== true) return;
    if (selectedProduct === "bundle" && current.engineEnabled !== true) return;
    if (!window.CertiCart?.add) {
      status.textContent =
        "Cart integration is unavailable. The item was not added.";
      return;
    }
    const productData = getSelectedProductData();
    if (!productData) return;
    window.CertiCart.add(
      {
        id: current.id,
        name: current.examTitle,
        code: current.examCode,
        price: productData.price,
        product: productData.cartProduct,
      },
      current.vendor,
    );
    status.textContent = `${current.examTitle} added to your cart.`;
    if (openCart) window.location.href = "/checkout.html";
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
      `/engine/?exam=${encodeURIComponent(current.id)}&embed=1&demo=1&v=20261226-0029`;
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

  async function hasActiveDemoQuestions() {
    if (!window.supabaseClient) {
      throw new Error("Supabase is unavailable.");
    }
    const { data, error } = await window.supabaseClient
      .from("engine_questions")
      .select("id")
      .eq("exam_id", current.id)
      .eq("is_demo", true)
      .eq("is_active", true)
      .limit(1);
    if (error) throw error;
    return Array.isArray(data) && data.length > 0;
  }

  async function renderProductOptions() {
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
    const engineAvailable = current.engineEnabled === true;
    let demoAvailable = false;
    if (engineAvailable) {
      try {
        demoAvailable = await hasActiveDemoQuestions();
      } catch (error) {
        status.textContent =
          `Simulator demo could not be checked: ${error.message}`;
      }
    }

    const detail = document.querySelector(".vendor-exam-detail");
    if (!detail) return;
    let options = document.getElementById("examProductOptions");
    if (!options) {
      options = document.createElement("section");
      options.id = "examProductOptions";
      const support = detail.querySelector(".exam-support-sections");
      detail.insertBefore(options, support);
    }
    options.hidden = false;
    options.className = "exam-product-options";
    options.innerHTML = `
      <div class="exam-product-grid">
        <article class="exam-product-card" id="pdfProductCard" data-product="pdf" tabindex="0" role="button" aria-label="Select PDF Study Guide">
          <div class="exam-product-icon"><i class="fa-solid fa-file-pdf"></i></div>
          <h3>PDF Study Guide</h3>
          <div class="exam-product-price">${esc(money(pdfPrice))}<small>Instant Access</small></div>
          <ul><li>${esc(questionCount)} questions</li><li>Digital study guide</li></ul>
          <button type="button" class="btn btn-orange" data-card-buy="pdf">Buy Now</button>
        </article>
        <article class="exam-product-card exam-product-popular" id="simulatorProductCard" data-product="engine" tabindex="0" role="button" aria-label="Select Exam Simulator">
          <div class="exam-product-icon"><i class="fa-solid fa-gauge-high"></i></div>
          <h3>Exam Simulator</h3>
          <div class="exam-product-price">${esc(money(examEnginePrice))}<small>3 months access</small></div>
          <ul><li>Rapid, Practice and Exam modes</li></ul>
          ${demoAvailable
            ? '<button type="button" class="btn btn-outline-light" data-card-demo><i class="fa-solid fa-play me-1"></i>Try Demo</button>'
            : '<button type="button" class="btn btn-secondary" disabled>Simulator Coming Soon</button>'}
          ${engineAvailable
            ? '<button type="button" class="btn btn-orange" data-card-buy="engine">Buy Now</button>'
            : '<button type="button" class="btn btn-secondary" disabled>Coming Soon</button>'}
        </article>
        <article class="exam-product-card" id="bundleProductCard" data-product="bundle" tabindex="0" role="button" aria-label="Select PDF and Exam Simulator bundle">
          <div class="exam-product-icon"><i class="fa-solid fa-layer-group"></i></div>
          <h3>PDF + Exam Simulator</h3>
          <div class="exam-product-price">${esc(money(examBundlePrice))}<small>Bundle · 3 months access</small></div>
          ${saving > 0 ? `<p class="exam-product-saving">Save ${esc(money(saving))}</p>` : ""}
          <ul><li>PDF guide + full simulator</li></ul>
          ${engineAvailable
            ? '<button type="button" class="btn btn-orange" data-card-buy="bundle">Buy Now</button>'
            : '<button type="button" class="btn btn-secondary" disabled>Coming Soon</button>'}
        </article>
      </div>
    `;

    const optionList = document.getElementById("examOptionList");
    const buyButton = document.getElementById("buyExamNow");
    const addButton = document.getElementById("addExamToCart");
    if (optionList) {
      optionList.innerHTML = `
        <label class="exam-option">
          <input type="radio" name="examOption" value="pdf" />
          <span class="exam-option-copy"><strong>PDF Study Guide</strong><small>Instant access</small></span>
          <strong class="exam-option-price">${esc(money(pdfPrice))}</strong>
        </label>
        <label class="exam-option${engineAvailable ? "" : " disabled"}">
          <input type="radio" name="examOption" value="engine"${engineAvailable ? "" : " disabled"} />
          <span class="exam-option-copy"><strong>Exam Simulator</strong><small>3 months access</small></span>
          <strong class="exam-option-price">${esc(money(examEnginePrice))}</strong>
        </label>
        <label class="exam-option${engineAvailable ? "" : " disabled"}">
          <input type="radio" name="examOption" value="bundle"${engineAvailable ? "" : " disabled"} />
          <span class="exam-option-copy"><strong>PDF + Simulator</strong>${saving > 0 ? `<small>Save ${esc(money(saving))}</small>` : ""}</span>
          <strong class="exam-option-price">${esc(money(examBundlePrice))}</strong>
        </label>
      `;
    }

    window.__examPrices = { pdf: pdfPrice, engine: examEnginePrice, bundle: examBundlePrice };

    const demoButton = document.getElementById("examDemoButton");
    if (demoButton) {
      demoButton.disabled = !demoAvailable;
      demoButton.textContent = demoAvailable
        ? "Exam Simulator"
        : "Simulator Coming Soon";
      if (demoAvailable) demoButton.addEventListener("click", openInlineEngine);
    }

    function selectProduct(product) {
      selectedProduct = product;
      options.querySelectorAll("[data-product]").forEach((card) => {
        card.classList.toggle("selected", card.dataset.product === product);
      });
      const radio = optionList?.querySelector(`input[value="${product}"]`);
      if (radio && !radio.disabled) radio.checked = true;
      const productData = getSelectedProductData();
      if (buyButton) {
        buyButton.disabled = !engineAvailable && product !== "pdf";
        buyButton.textContent = buyButton.disabled
          ? "Coming Soon"
          : `Buy Now for ${money(productData.price)}`;
      }
      if (addButton) {
        addButton.disabled = !engineAvailable && product !== "pdf";
        addButton.innerHTML = addButton.disabled
          ? "Coming Soon"
          : '<i class="fa-solid fa-cart-plus me-2"></i>Add to Cart';
      }
    }

    optionList?.querySelectorAll('input[name="examOption"]').forEach((radio) => {
      radio.addEventListener("change", () => selectProduct(radio.value));
    });
    options.querySelectorAll("[data-product]").forEach((card) => {
      card.addEventListener("click", (event) => {
        if (event.target.closest("[data-card-buy]")) return;
        selectProduct(card.dataset.product);
      });
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectProduct(card.dataset.product);
        }
      });
    });
    options.querySelectorAll("[data-card-buy]").forEach((button) => {
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        selectProduct(button.dataset.cardBuy);
        addToCart(true);
      });
    });
    options.querySelectorAll("[data-card-demo]").forEach((button) => {
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        openInlineEngine();
      });
    });

    selectProduct(engineAvailable ? "bundle" : "pdf");
  }

  document.addEventListener("click", (event) => {
    if (event.target.closest("#engineInlineClose")) closeInlineEngine();
  });
  document.getElementById("engineInlineOverlay")?.addEventListener("mousedown", (event) => {
    if (event.target === event.currentTarget) closeInlineEngine();
  });
  window.addEventListener("message", (event) => {
    if (
      event.origin !== window.location.origin ||
      event.data?.type !== "examsTurboCloseEngine"
    ) return;
    const frame = document.getElementById("engineInlineFrame");
    if (event.source === frame?.contentWindow) closeInlineEngine();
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

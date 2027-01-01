// Exam page (/vendors/<vendor>/<exam>/).
// Two ways this page can run:
//  1) A page that was generated at build time (window.EXAM_PAGE_DATA is set).
//     Price, discount, title, code etc. are refreshed from the database as soon as the page opens,
//     so changes made in the admin panel show up without rebuilding the site.
//  2) The shared template (exam-template.html, served by 404.html for exams that have no generated page yet).
//     The exam is found from the address in the browser and the whole page is filled from the database.
// Product details are fetched directly from Supabase; generated pages refresh their baked data on open.
import { supabaseClient as sb } from "./supabase.js";

window.supabaseClient = sb;

(async () => {
  // The year in the exam title follows the calendar.
  const currentYear = new Date().getFullYear();
  const status = document.getElementById("vendorExamActionStatus");
  const baked =
    window.EXAM_PAGE_DATA && window.EXAM_PAGE_DATA.exam
      ? window.EXAM_PAGE_DATA
      : null;

  async function loadTemplateExam() {
    const requested = new URLSearchParams(window.location.search).get("exam");
    if (!requested) return;
    let result = await sb
      .from("exams")
      .select(
        "id,slug,name,exam_code,vendor_id,short_description,detail_description,question_count,updated_year,price,sale_price,simulator_price,bundle_price,engine_enabled,access_type,cover_image,formats",
      )
      .or(`id.eq.${requested},slug.eq.${requested}`)
      .maybeSingle();
    if (result.error || !result.data) return;
    const row = result.data;
    const vendorResult = sb
      .from("vendors")
      .select("id,name")
      .eq("id", row.vendor_id)
      .maybeSingle();
    const contentResult = sb
      .from("exam_content")
      .select(
        "exam_id,meta_title,meta_description,meta_keywords,faqs,demo_questions,scenarios,article_html",
      )
      .eq("exam_id", row.id)
      .eq("status", "published")
      .maybeSingle();
    const [vendorResponse, contentResponse] = await Promise.all([
      vendorResult,
      contentResult,
    ]);
    const vendor = vendorResponse.data;
    if (contentResponse.data) {
      window.EXAM_CONTENT = {
        ...(window.EXAM_CONTENT || {}),
        [row.id]: contentResponse.data,
      };
    }
    const normalPrice = Number(row.price);
    const sale = Number(row.sale_price);
    const onSale = sale > 0 && sale < normalPrice;
    window.VENDORS = [{ id: row.vendor_id, name: vendor?.name || row.vendor_id }];
    window.EXAMS = [{
      id: row.id,
      slug: row.slug || row.id,
      sourceSlug: row.slug || row.id,
      vendorId: row.vendor_id,
      vendor: vendor?.name || row.vendor_id,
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
      coverImage: row.cover_image || "/assets/exam-covers/aace-psp.jpeg",
      benefits: [],
      article: null,
    }];
  }

  if (!baked) await loadTemplateExam();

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
    setText(
      "#vendorExamDetailTitle",
      exam.examCode ? `${exam.examCode} Dumps ${currentYear}` : exam.examTitle,
    );
    const questionCount = Number(exam.questionCount);
    const questionMetric = Number.isFinite(questionCount) && questionCount > 0
      ? `${questionCount}+ With Detailed Explanations`
      : "";
    const metricItems = [
      ["Exam Code", exam.examCode],
      ["Vendor", exam.vendor],
      ["Exam Name", exam.examTitle],
      ["Content Update", exam.updatedYear],
      ["Questions", questionMetric],
      ["Product Type", "Exam Prep Material & Practice Simulator"],
      ["File Format", "PDF + Exam Simulator"],
    ].filter(([, value]) => String(value || "").trim());
    const metrics = document.getElementById("vendorExamMetrics");
    if (metrics) {
      metrics.innerHTML = metricItems.map(([label, value]) => {
        const safeValue = esc(value);
        const vendorValue = label === "Vendor"
          ? `<a href="/vendors/?vendor=${encodeURIComponent(exam.vendorId)}#vendors">${safeValue}</a>`
          : safeValue;
        const fullWidth = label === "Exam Code" ? ' class="exam-info-full"' : "";
        return `<div${fullWidth}><span>${esc(label)}</span><strong>${vendorValue}</strong></div>`;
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
  let simulatorPurchaseAvailable = false;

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
    if (
      (selectedProduct === "engine" || selectedProduct === "bundle") &&
      !simulatorPurchaseAvailable
    ) return;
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
    localStorage.setItem("examsTurboEngineDemo", current.id);
    window.open(
      `/engine/${encodeURIComponent(current.id)}`,
      "_blank",
      "noopener",
    );
  }

  function closeInlineEngine() {
    const overlay = document.getElementById("engineInlineOverlay");
    if (!overlay) return;
    overlay.classList.remove("open");
    document.getElementById("engineInlineFrame").src = "about:blank";
    document.body.style.overflow = "";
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
    const questionCountNumber = Number(current.questionCount);
    const questionCountText =
      Number.isFinite(questionCountNumber) && questionCountNumber > 0
        ? `${questionCountNumber} Practice Questions`
        : "Practice Questions";
    const access = current.accessType || "Instant Access";
    const engineAvailable = current.engineEnabled === true;
    simulatorPurchaseAvailable = engineAvailable;

    const detail = document.querySelector(".vendor-exam-detail");
    if (!detail) return;
    let options = document.getElementById("examProductOptions");
    if (!options) {
      options = document.createElement("section");
      options.id = "examProductOptions";
      const support = detail.querySelector(".exam-support-sections");
      detail.insertBefore(options, support);
    }
    options.hidden = !engineAvailable;
    options.className = "exam-product-options";
    options.innerHTML = `
      <div class="exam-product-grid">
        <article class="exam-product-card" id="pdfProductCard" data-product="pdf" tabindex="0" role="button" aria-label="Select PDF Study Guide">
          <div class="exam-product-icon"><i class="fa-solid fa-file-pdf"></i></div>
          <h3>PDF Study Guide</h3>
          <div class="exam-product-price">${esc(money(pdfPrice))}<small>Instant Access</small></div>
          <ul>
            <li>${esc(questionCountText)}</li>
            <li>Detailed Answer Explanations</li>
            <li>Downloadable PDF Guide</li>
            <li>Instant Digital Access</li>
          </ul>
          <button type="button" class="btn btn-orange" data-card-buy="pdf">Buy Now</button>
        </article>
        <article class="exam-product-card exam-product-popular" id="simulatorProductCard" data-product="engine" tabindex="0" role="button" aria-label="Select Exam Simulator">
          <div class="exam-product-icon"><i class="fa-solid fa-gauge-high"></i></div>
          <h3>Exam Simulator</h3>
          <div class="exam-product-price">${esc(money(examEnginePrice))}<small>3 months access</small></div>
          <ul>
            <li>3 Months Unlimited Access</li>
            <li>Rapid, Practice &amp; Exam Modes</li>
            <li>Realistic Exam Experience</li>
            <li>Track Your Performance</li>
          </ul>
          ${engineAvailable
            ? '<button type="button" class="btn btn-outline-light" data-card-demo><i class="fa-solid fa-play me-1"></i>Try Demo</button>'
            : ""}
          ${engineAvailable
            ? '<button type="button" class="btn btn-orange" data-card-buy="engine">Buy Now</button>'
            : ""}
        </article>
        <article class="exam-product-card" id="bundleProductCard" data-product="bundle" tabindex="0" role="button" aria-label="Select PDF and Exam Simulator bundle">
          <div class="exam-product-icon"><i class="fa-solid fa-layer-group"></i></div>
          <h3>PDF + Exam Simulator</h3>
          <div class="exam-product-price">${esc(money(examBundlePrice))}<small>Bundle · 3 months access</small></div>
          ${saving > 0 ? `<p class="exam-product-saving">Save ${esc(money(saving))}</p>` : ""}
          <ul>
            <li>Complete PDF Study Guide</li>
            <li>Full Exam Simulator Access</li>
            <li>3 Months Simulator Access</li>
            <li>Practice Anytime, Anywhere</li>
          </ul>
          ${engineAvailable
            ? '<button type="button" class="btn btn-orange" data-card-buy="bundle">Buy Now</button>'
            : ""}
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
        ${engineAvailable ? `<label class="exam-option">
          <input type="radio" name="examOption" value="engine" />
          <span class="exam-option-copy"><strong>Exam Simulator</strong><small>3 months access</small></span>
          <strong class="exam-option-price">${esc(money(examEnginePrice))}</strong>
        </label>` : ""}
        ${engineAvailable ? `<label class="exam-option">
          <input type="radio" name="examOption" value="bundle" />
          <span class="exam-option-copy"><strong>PDF + Simulator</strong>${saving > 0 ? `<small>Save ${esc(money(saving))}</small>` : ""}</span>
          <strong class="exam-option-price">${esc(money(examBundlePrice))}</strong>
        </label>` : ""}
      `;
    }

    window.__examPrices = { pdf: pdfPrice, engine: examEnginePrice, bundle: examBundlePrice };

    const demoButton = document.getElementById("examDemoButton");
    if (demoButton) {
      demoButton.hidden = !engineAvailable;
      demoButton.disabled = !engineAvailable;
      demoButton.textContent = "Exam Simulator";
      if (engineAvailable) demoButton.addEventListener("click", openInlineEngine);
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
        buyButton.disabled = false;
        buyButton.textContent = `Buy Now for ${money(productData.price)}`;
      }
      if (addButton) {
        addButton.disabled = false;
        addButton.innerHTML = '<i class="fa-solid fa-cart-plus me-2"></i>Add to Cart';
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
    const showDetail = () =>
      window.dispatchEvent(new CustomEvent("exam:detail", { detail: current }));
    if (!baked) {
      showDetail();
    } else {
      // Load the published content live; on error the baked copy stays in place.
      sb.from("exam_content")
        .select(
          "exam_id,meta_title,meta_description,meta_keywords,faqs,demo_questions,scenarios,article_html",
        )
        .eq("exam_id", current.id)
        .eq("status", "published")
        .maybeSingle()
        .then(
          ({ data, error }) => {
            if (error) {
              console.warn("Exam content refresh failed:", error);
              return;
            }
            window.EXAM_CONTENT = {
              ...(window.EXAM_CONTENT || {}),
              [current.id]: data,
            };
          },
          (error) => console.warn("Exam content refresh failed:", error),
        )
        .then(showDetail);
    }
  }

  if (baked) {
    Promise.all([
      sb
        .from("exams")
        .select(
          "id,name,exam_code,price,sale_price,simulator_price,bundle_price,engine_enabled,question_count,updated_year,access_type,cover_image,formats",
        )
        .eq("id", current.id)
        .maybeSingle(),
      sb
        .from("vendors")
        .select("id,name")
        .eq("id", current.vendorId)
        .maybeSingle(),
    ])
      .then(([examResult, vendorResult]) => {
        const row = examResult.data;
        if (!row || examResult.error) return;
        const normalPrice = Number(row.price);
        const sale = Number(row.sale_price);
        const onSale = sale > 0 && sale < normalPrice;
        current.examTitle = row.name || current.examTitle;
        current.examCode = row.exam_code || current.examCode;
        current.price = onSale ? sale : normalPrice;
        current.originalPrice = onSale ? normalPrice : null;
        current.simulatorPrice = row.simulator_price;
        current.bundlePrice = row.bundle_price;
        current.engineEnabled = row.engine_enabled !== false;
        current.questionCount = row.question_count || current.questionCount;
        current.updatedYear = row.updated_year || current.updatedYear;
        current.accessType = row.access_type || current.accessType;
        current.coverImage = row.cover_image || current.coverImage;
        current.formats = row.formats || current.formats;
        current.vendor = vendorResult.data?.name || current.vendor;
        applyExam(current, false);
        renderProductOptions();
      })
      .catch((error) =>
        console.warn("Exam background refresh failed:", error),
      );
  }
})();

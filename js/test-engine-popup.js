(() => {
  const config = window.TEST_ENGINE_CONFIG || {};
  const engineExams = new Set((config.ENGINE_EXAMS || []).map((value) => String(value).toLowerCase()));
  const popups = [];
  let previousBodyOverflow = "";

  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
    );
  const money = (value) => `$${Number(value).toFixed(2)}`;
  const normalizedExamId = (value) => String(value || "").replace(/^\/+|\/+$/g, "").toLowerCase();

  function isEngineExam(exam) {
    return engineExams.has(normalizedExamId(exam.id));
  }

  function lockPage() {
    if (popups.length === 1) previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }

  function unlockPage() {
    if (!popups.length) document.body.style.overflow = previousBodyOverflow;
  }

  function getFocusable(root) {
    return [...root.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => !element.hidden && element.offsetParent !== null);
  }

  function showAddedToast() {
    let toast = document.getElementById("testEngineAddedToast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "testEngineAddedToast";
      toast.className = "test-engine-added-toast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.appendChild(toast);
    }
    toast.innerHTML =
      '<i class="fa-solid fa-circle-check" aria-hidden="true"></i><span>Added to cart</span><a href="/checkout.html" id="testEngineViewCart">View cart</a>';
    toast.classList.add("show");
    toast.querySelector("#testEngineViewCart").addEventListener("click", (event) => {
      event.preventDefault();
      toast.classList.remove("show");
      document.getElementById("openCart")?.click();
    });
    window.setTimeout(() => toast.classList.remove("show"), 4000);
  }

  function closePopup(popup) {
    const index = popups.indexOf(popup);
    if (index === -1) return;
    popup.classList.remove("open");
    popups.splice(index, 1);
    window.setTimeout(() => {
      if (popup.parentNode) popup.parentNode.removeChild(popup);
    }, 200);
    unlockPage();
    popup.returnFocus?.focus();
  }

  function openPopup(exam, returnFocus) {
    if (!exam) return;
    if (!isEngineExam(exam)) {
      const status = document.getElementById("vendorExamActionStatus");
      if (status) status.textContent = "The Exam Simulator for this exam is coming soon.";
      return;
    }

    const pdfPrice = Number(exam.price);
    const enginePrice = Number(config.ENGINE_PRICE || 60);
    const bundlePrice = Number(config.BUNDLE_PRICE || 65);
    const saving = pdfPrice + enginePrice - bundlePrice;
    const examName = exam.examTitle || exam.name || "Exam";
    const questionCount = exam.questionCount || "Practice questions";
    let vendorSlug = String(exam.vendorId || exam.vendorSlug || "").trim();
    let examSlug = String(exam.examSlug || exam.slug || "").trim();
    if (!examSlug) {
      const idParts = normalizedExamId(exam.id).split("/");
      examSlug = idParts[idParts.length - 1];
    }
    if (!vendorSlug) {
      const idParts = normalizedExamId(exam.id).split("/");
      vendorSlug = idParts[0];
    }

    const overlay = document.createElement("div");
    overlay.className = "test-engine-popup-overlay";
    overlay.setAttribute("role", "presentation");
    overlay.innerHTML = `
      <div class="test-engine-dialog" role="dialog" aria-modal="true" aria-labelledby="testEngineDialogTitle" tabindex="-1">
        <button class="test-engine-close" type="button" aria-label="Close study format options">
          <i class="fa-solid fa-xmark" aria-hidden="true"></i>
        </button>
        <div class="test-engine-heading">
          <div class="section-kicker">STUDY FORMAT OPTIONS</div>
          <h2 id="testEngineDialogTitle">Choose your study format</h2>
          <p>${esc(examName)}</p>
        </div>
        <div class="test-engine-card-grid">
          <article class="test-engine-card">
            <div class="test-engine-icon"><i class="fa-solid fa-file-pdf" aria-hidden="true"></i></div>
            <h3>PDF Study Guide</h3>
            <div class="test-engine-price">${money(pdfPrice)}</div>
            <ul>
              <li>Instant digital access</li>
              <li>${esc(questionCount)} questions</li>
              <li>Printable study material</li>
            </ul>
            <button class="btn btn-orange test-engine-add" type="button" data-product="pdf">Add to Cart</button>
          </article>
          <article class="test-engine-card test-engine-popular">
            <span class="test-engine-badge">Most popular</span>
            <div class="test-engine-icon"><i class="fa-solid fa-gauge-high" aria-hidden="true"></i></div>
            <h3>Exam Simulator</h3>
            <div class="test-engine-price">${money(enginePrice)}</div>
            <ul>
              <li>Practice, rapid and exam modes with timer</li>
              <li>Instant score and review</li>
              <li>Use on any device</li>
            </ul>
            <button class="btn btn-orange test-engine-demo" type="button">Try Free Demo</button>
            <button class="btn btn-outline-light test-engine-add" type="button" data-product="engine">Add to Cart</button>
          </article>
          <article class="test-engine-card test-engine-value">
            <span class="test-engine-badge">Best value</span>
            <div class="test-engine-icon"><i class="fa-solid fa-layer-group" aria-hidden="true"></i></div>
            <h3>PDF + Exam Simulator</h3>
            <div class="test-engine-price">${money(bundlePrice)}</div>
            <p class="test-engine-saving">Save ${money(saving)} compared to buying separately</p>
            <ul>
              <li>PDF study guide</li>
              <li>Full Exam Simulator access</li>
              <li>Maximum preparation value</li>
            </ul>
            <button class="btn btn-orange test-engine-add" type="button" data-product="bundle">Add to Cart</button>
          </article>
        </div>
      </div>`;

    overlay.returnFocus = returnFocus || document.activeElement;
    document.body.appendChild(overlay);
    popups.push(overlay);
    lockPage();
    requestAnimationFrame(() => overlay.classList.add("open"));

    const dialog = overlay.querySelector(".test-engine-dialog");
    const closeButton = overlay.querySelector(".test-engine-close");
    closeButton.addEventListener("click", () => closePopup(overlay));
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) closePopup(overlay);
    });

    overlay.querySelector(".test-engine-demo").addEventListener("click", () => {
      const url = `${config.ENGINE_BASE_URL || "https://testengine-platform.vercel.app"}/engine/${encodeURIComponent(config.SITE_SLUG || "examsturbo")}/${encodeURIComponent(vendorSlug)}/${encodeURIComponent(examSlug)}`;
      window.open(url, "_blank", "noopener");
    });

    overlay.querySelectorAll(".test-engine-add").forEach((button) => {
      button.addEventListener("click", () => {
        const productType = button.dataset.product;
        const names = {
          pdf: `${examName} - PDF Study Guide`,
          engine: `${examName} - Exam Simulator`,
          bundle: `${examName} - PDF + Exam Simulator`,
        };
        const prices = { pdf: pdfPrice, engine: enginePrice, bundle: bundlePrice };
        if (window.CertiCart?.add) {
          window.CertiCart.add(
            {
              id: exam.id,
              name: names[productType],
              code: exam.examCode || "",
              price: prices[productType],
              product: productType,
            },
            exam.vendor || exam.vendorName || "",
          );
          showAddedToast();
          closePopup(overlay);
        }
      });
    });

    closeButton.focus();
  }

  document.addEventListener("keydown", (event) => {
    if (!popups.length) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      closePopup(popups[popups.length - 1]);
      return;
    }
    if (event.key !== "Tab") return;
    const top = popups[popups.length - 1];
    const dialog = top?.querySelector(".test-engine-dialog");
    if (!dialog) return;
    const focusable = getFocusable(dialog);
    if (!focusable.length) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }, true);

  window.openTestEnginePopup = openPopup;
  window.isTestEngineExam = isEngineExam;
})();

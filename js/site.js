(() => {
  const byId = (id) => document.getElementById(id);
  const drawer = byId("cartDrawer");
  const backdrop = byId("drawerBackdrop");

  function closeCart() {
    if (!drawer || !backdrop) return;
    drawer.classList.remove("open");
    backdrop.classList.remove("show");
    drawer.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }
  function openCart() {
    if (!drawer || !backdrop) return;
    drawer.classList.add("open");
    backdrop.classList.add("show");
    drawer.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  byId("closeCart")?.addEventListener("click", closeCart);
  backdrop?.addEventListener("click", closeCart);
  document.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("#openCart")) {
      openCart();
    }
  });
  document.addEventListener("submit", (event) => {
    if (event.target instanceof HTMLFormElement && event.target.id === "checkoutForm") {
      event.preventDefault();
      window.location.href = "/checkout.html";
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeCart();
  });

  // Listens on the document because exam pages add their footer after this script runs.
  document.addEventListener("submit", async (event) => {
    if (!(event.target instanceof HTMLFormElement) || event.target.id !== "newsletterForm") return;
    event.preventDefault();
    const email = byId("newsletterEmail");
    const message = byId("newsletterMessage");
    if (!email.checkValidity()) {
      email.reportValidity();
      return;
    }
    message.style.color = "#ff9a2e";
    try {
      if (!window.submitNewsletter) await import("/js/forms-api.js");
      if (!window.submitNewsletter) throw new Error("Newsletter service not ready");
      const result = await window.submitNewsletter(email.value);
      message.textContent =
        result === "already" ? "You are already subscribed." : "Thanks! You are subscribed.";
      email.value = "";
    } catch (error) {
      console.error("Newsletter failed:", error);
      message.textContent = "Sorry, subscription failed. Please try again.";
    }
  });

  byId("homeSearchForm")?.addEventListener("submit", (event) => {
    const input = byId("homeSearch");
    if (input.value.trim()) return;
    event.preventDefault();
    input.focus();
  });

  const year = byId("currentYear");
  if (year) year.textContent = new Date().getFullYear();

  const homeVendorCount = byId("homeVendorCount");
  const showVendorCount = () => {
    if (homeVendorCount && Array.isArray(window.VENDORS)) {
      homeVendorCount.textContent = window.VENDORS.length;
    }
  };
  showVendorCount();
  window.dataReady?.then(showVendorCount);

  window.showSiteToast = (message) => {
    const toast = byId("siteToast");
    const label = byId("toastMessage");
    if (!toast || !label || !window.bootstrap) return;
    label.textContent = message;
    bootstrap.Toast.getOrCreateInstance(toast, { delay: 2200 }).show();
  };

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      document.body.classList.remove("page-loading");
    }
  });

  // Back to top button. Inside the full-screen vendor library it scrolls that list.
  const topButton = document.createElement("button");
  topButton.type = "button";
  topButton.className = "back-to-top";
  topButton.setAttribute("aria-label", "Back to top");
  topButton.innerHTML = '<i class="fa-solid fa-arrow-up" aria-hidden="true"></i>';
  document.body.append(topButton);
  const scrollArea = () =>
    document.querySelector("#vendorModal.show .modal-body") || document.scrollingElement;
  const updateTopButton = () =>
    topButton.classList.toggle("show", scrollArea().scrollTop > 400);
  // Capturing also catches the scrolling of the vendor library.
  document.addEventListener("scroll", updateTopButton, { passive: true, capture: true });
  document.addEventListener("shown.bs.modal", updateTopButton);
  document.addEventListener("hidden.bs.modal", updateTopButton);
  updateTopButton();
  topButton.addEventListener("click", () => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollArea().scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
  });

  const prefetched = new Set();
  const prefetchPage = (href) => {
    try {
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (["/admin/", "/engine/", "/login/", "/checkout.html"].some((p) => url.pathname.startsWith(p))) return;
      if (prefetched.has(url.href)) return;
      prefetched.add(url.href);
      const link = document.createElement("link");
      link.rel = "prefetch";
      link.href = url.href;
      document.head.appendChild(link);
    } catch {}
  };
  document.addEventListener("pointerover", (event) => {
    const anchor = event.target.closest("a[href]");
    if (anchor) prefetchPage(anchor.href);
  }, { passive: true });
  document.addEventListener("touchstart", (event) => {
    const anchor = event.target.closest("a[href]");
    if (anchor) prefetchPage(anchor.href);
  }, { passive: true });

  document.addEventListener("click", (event) => {
    const card = event.target.closest("[data-package-url]");
    if (card) window.location.href = card.dataset.packageUrl;
  });
  document.addEventListener("keydown", (event) => {
    const card = event.target.closest("[data-package-url]");
    if (card && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      window.location.href = card.dataset.packageUrl;
    }
  });

  if (document.body.classList.contains("exam-page")) {
    import("/js/footer.js")
      .then(({ initFooter }) => initFooter())
      .catch((error) => {
        console.error("Footer could not be loaded:", error);
      });
  }

  import("/js/announcement.js")
    .then(({ initAnnouncement }) => initAnnouncement())
    .catch((error) => {
      console.error("Announcement could not be loaded:", error);
    });

  import("/js/navbar.js")
    .then(({ initNavbar }) => {
      initNavbar();
      return import("/js/navbar-search.js");
    })
    .catch((error) => {
      console.error("Navbar could not be loaded:", error);
    });
})();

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

  byId("newsletterForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = byId("newsletterEmail");
    const message = byId("newsletterMessage");
    if (!email.checkValidity()) {
      email.reportValidity();
      return;
    }
    message.style.color = "#ff9a2e";
    try {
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

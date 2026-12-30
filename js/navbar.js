import { supabaseClient } from "./supabase.js";

const navbarMarkup = `
  <nav class="navbar navbar-expand-xl container">
    <a class="navbar-brand brand" href="/" aria-label="ExamsTurbo home">
      <span class="brand-mark"><img src="/assets/images/exams-turbo-icon.webp" alt="" width="30" height="30" decoding="async" aria-hidden="true" /></span>
      <span><span class="brand-exams">EXAMS</span><span class="brand-turbo">TURBO</span></span>
    </a>
    <button class="navbar-toggler nav-toggle" type="button" data-bs-toggle="collapse" data-bs-target="#mainNav" aria-controls="mainNav" aria-expanded="false" aria-label="Toggle navigation">
      <i class="fa-solid fa-bars" aria-hidden="true"></i>
    </button>
    <div class="collapse navbar-collapse" id="mainNav">
      <ul class="navbar-nav mx-auto">
        <li class="nav-item"><a class="nav-link" href="/">Home</a></li>
        <li class="nav-item"><a class="nav-link" href="/vendors/">Vendors</a></li>
        <li class="nav-item"><a class="nav-link" href="/blog/">Blog</a></li>
        <li class="nav-item"><a class="nav-link" href="/community/">Community</a></li>
        <li class="nav-item"><a class="nav-link" href="/about/">About Us</a></li>
        <li class="nav-item"><a class="nav-link" href="/contact/">Contact</a></li>
      </ul>
      <div class="nav-actions">
        <div class="navbar-search">
          <button class="navbar-search-toggle" type="button" aria-label="Open search" aria-expanded="false">
            <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          </button>
          <form class="navbar-search-form" role="search">
            <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
            <label class="visually-hidden" for="navbarSearchInput">Search exams or vendors</label>
            <input id="navbarSearchInput" class="navbar-search-input" type="search" autocomplete="off" placeholder="Search exams or vendors" aria-controls="navbarSearchDropdown" aria-expanded="false" />
            <div id="navbarSearchDropdown" class="navbar-search-dropdown" role="listbox" hidden></div>
          </form>
        </div>
        <button class="cart-button" id="openCart" aria-label="Open shopping cart">
          <i class="fa-solid fa-cart-shopping" aria-hidden="true"></i>
          <span class="cart-label">Cart</span>
          <span class="cart-count" id="cartCount">0</span>
        </button>
        <div class="navbar-auth-state">
          <a class="btn btn-outline-light btn-sm portal-btn" data-navbar-login href="/login/" hidden>Login Portal</a>
          <div class="navbar-account" data-navbar-account hidden>
            <a class="navbar-account-profile" href="/dashboard/" aria-label="My Profile">
              <i class="fa-solid fa-user" aria-hidden="true"></i>
              <span data-navbar-name></span>
            </a>
            <button class="navbar-account-toggle" type="button" data-navbar-menu-toggle aria-label="Open account menu" aria-haspopup="true" aria-expanded="false">
              <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
            </button>
            <div class="navbar-account-menu" role="menu" hidden>
              <a href="/dashboard/" role="menuitem">My Profile</a>
              <button type="button" role="menuitem" data-navbar-signout>Sign Out</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </nav>`;

function normalizePath(path) {
  let normalized = path.replace(/\/+$/, "") || "/";
  if (normalized === "/index.html") return "/";
  if (normalized === "/blog-post.html") return "/blog";
  if (normalized === "/exam-template.html") return "/vendors";
  if (normalized.endsWith(".html")) normalized = normalized.slice(0, -5);
  return normalized;
}

export function initNavbar() {
  let header = document.querySelector(".site-header");
  const authHeader = document.querySelector(".auth-topbar");
  if (!header && authHeader) {
    header = document.createElement("header");
    header.className = "site-header";
    authHeader.replaceWith(header);
  }
  if (!header) return;

  if (!header.querySelector(".navbar")) {
    header.innerHTML = navbarMarkup;
  }

  const currentPath = normalizePath(window.location.pathname);
  const navLinks = header.querySelectorAll(".navbar-nav .nav-link");
  navLinks.forEach((link) => {
    const linkPath = normalizePath(new URL(link.href, window.location.href).pathname);
    const active =
      linkPath === currentPath ||
      (linkPath === "/vendors" && currentPath.startsWith("/vendors/")) ||
      (linkPath === "/blog" && currentPath.startsWith("/blog/"));
    link.classList.toggle("active", active);
    if (active) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });

  const account = header.querySelector("[data-navbar-account]");
  const menuToggle = header.querySelector("[data-navbar-menu-toggle]");
  const accountMenu = account?.querySelector(".navbar-account-menu");
  if (account && menuToggle && accountMenu && account.dataset.menuReady !== "true") {
    account.dataset.menuReady = "true";
    const setMenuOpen = (open) => {
      accountMenu.hidden = !open;
      menuToggle.setAttribute("aria-expanded", String(open));
    };
    menuToggle.addEventListener("click", () => {
      setMenuOpen(accountMenu.hidden);
    });
    document.addEventListener("click", (event) => {
      if (!account.contains(event.target)) setMenuOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    });
  }

  header.querySelector("[data-navbar-signout]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { error } = await supabaseClient.auth.signOut();
      if (error) throw error;
    } catch (error) {
      console.error("Navbar sign out failed:", error);
      window.showSiteToast?.("Could not sign out. Please try again.");
    } finally {
      button.disabled = false;
    }
  });

  let authEventVersion = 0;
  let authReady = false;
  let latestAuthUser = null;
  const showSession = (user) => {
    const loggedIn = !!user;
    const name = [
      user?.user_metadata?.full_name,
      user?.user_metadata?.display_name,
      user?.email?.split("@")[0],
    ].find((value) => typeof value === "string" && value.trim())?.trim() || "";
    header.querySelectorAll(".navbar-auth-state").forEach((state) => {
      const loginLink = state.querySelector("[data-navbar-login]");
      const accountArea = state.querySelector("[data-navbar-account]");
      const nameLabel = state.querySelector("[data-navbar-name]");
      if (nameLabel) nameLabel.textContent = name;
      if (loginLink) loginLink.hidden = loggedIn;
      if (accountArea) accountArea.hidden = !loggedIn;
    });
  };
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "INITIAL_SESSION") return;
    authEventVersion += 1;
    latestAuthUser = session?.user || null;
    if (authReady) showSession(latestAuthUser);
  });
  const initialAuthEventVersion = authEventVersion;
  supabaseClient.auth.getSession().then(({ data, error }) => {
    if (error) throw error;
    authReady = true;
    showSession(
      authEventVersion === initialAuthEventVersion
        ? data.session?.user || null
        : latestAuthUser,
    );
  }).catch((error) => {
    console.error("Navbar session could not be loaded:", error);
    authReady = true;
    showSession(
      authEventVersion === initialAuthEventVersion ? null : latestAuthUser,
    );
  });
}

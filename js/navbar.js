export function initNavbar() {
  const header = document.querySelector(".site-header");
  const authHeader = document.querySelector(".auth-topbar");
  const target = header || authHeader;
  if (!target) return;

  const markup = `
    <nav class="navbar navbar-expand-xl container">
      <a class="navbar-brand brand" href="/" aria-label="ExamsTurbo home">
        <span class="brand-mark">
          <img src="/assets/images/exams-turbo-icon.webp" alt="" width="30" height="30" decoding="async" aria-hidden="true" />
        </span>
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
          <button class="cart-button" id="openCart" aria-label="Open shopping cart">
            <i class="fa-solid fa-cart-shopping" aria-hidden="true"></i>
            <span class="cart-label">Cart</span>
            <span class="cart-count" id="cartCount">0</span>
          </button>
          <a class="btn btn-outline-light btn-sm portal-btn" href="/login/">Login Portal</a>
        </div>
      </div>
    </nav>`;

  if (authHeader) {
    const standardHeader = document.createElement("header");
    standardHeader.className = "site-header";
    standardHeader.innerHTML = markup;
    authHeader.replaceWith(standardHeader);
  } else {
    target.innerHTML = markup;
  }
}

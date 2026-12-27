// Cart state. Payment happens on checkout.html (PayPal, verified server-side).
(() => {
  const STORAGE_KEY = "certivault_cart_v1";
  let cart = [];
  try {
    cart = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    cart = [];
  }
  const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
  cart = cart.filter((item) =>
    item &&
    (item.product === "package" ||
      ["pdf", "engine", "bundle"].includes(item.product || "pdf")),
  );
  save();

  const money = (value) => "$" + Number(value).toFixed(2);
  const count = () =>
    cart.reduce(
      (sum, item) =>
        sum + (item.product === "package" ? item.items.length : item.quantity),
      0,
    );
  const packageDiscount = () =>
    cart.reduce((sum, item) => {
      if (item.product !== "package" || item.items?.length !== item.size) return sum;
      const packageSubtotal = item.items.reduce(
        (total, entry) => total + Number(entry.price || 0),
        0,
      );
      return sum + packageSubtotal * (Number(item.discountPercent || 0) / 100);
    }, 0);
  const subtotal = () =>
    cart.reduce((sum, item) => {
      if (item.product === "package") {
        return sum + item.items.reduce(
          (total, entry) => total + Number(entry.price || 0),
          0,
        );
      }
      return sum + item.price * item.quantity;
    }, 0);
  const total = () => subtotal() - packageDiscount();

  function render() {
    const countEl = document.getElementById("cartCount");
    const drawerCount = document.getElementById("drawerCount");
    const itemsEl = document.getElementById("cartItems");
    const emptyEl = document.getElementById("cartEmpty");
    const checkout = document.getElementById("checkoutPanel");
    const subtotalEl = document.getElementById("cartSubtotal");
    if (!countEl || !itemsEl) return;
    countEl.textContent = count();
    drawerCount.textContent = `(${count()})`;
    subtotalEl.textContent = money(total());
    itemsEl.innerHTML = "";
    emptyEl.classList.toggle("d-none", cart.length > 0);
    checkout.classList.toggle("d-none", cart.length === 0);

    cart.forEach((item) => {
      if (item.product === "package") {
        const complete = item.items?.length === item.size;
        const row = document.createElement("div");
        row.className = "cart-line cart-package";
        row.innerHTML = `
          <div>
            <h4>${escapeHTML(item.name)}</h4>
            <p>${complete ? `${item.discountPercent}% package discount applied` : "Package incomplete — discount removed"}</p>
            ${item.items.map((entry) => `
              <div class="cart-package-item">
                <span>${escapeHTML(entry.name)} · ${escapeHTML(entry.code || "")} · ${escapeHTML(entry.product === "engine" ? "Exam Simulator" : entry.product === "bundle" ? "PDF + Exam Simulator" : "PDF Study Guide")}</span>
                <button type="button" class="remove-item" data-package-remove="${escapeHTML(item.id)}" data-package-item="${escapeHTML(entry.id)}">Remove</button>
              </div>`).join("")}
          </div>
          <div class="cart-line-price">${money(item.items.reduce((sum, entry) => sum + Number(entry.price || 0), 0) - (complete ? item.items.reduce((sum, entry) => sum + Number(entry.price || 0), 0) * (Number(item.discountPercent || 0) / 100) : 0))}</div>`;
        itemsEl.appendChild(row);
        return;
      }
      const row = document.createElement("div");
      row.className = "cart-line";
      const productLabel =
        item.product === "engine"
          ? "Exam Simulator"
          : item.product === "bundle"
            ? "PDF + Exam Simulator"
            : "PDF Study Guide";
      row.innerHTML = `
        <div><h4>${escapeHTML(item.name)}</h4><p>${escapeHTML(item.vendor)}${item.code ? ` · ${escapeHTML(item.code)}` : ""} · ${escapeHTML(productLabel)}</p>
          <div class="cart-line-controls">
            <button class="qty-btn" data-action="decrease" data-id="${escapeHTML(item.id)}" data-product="${escapeHTML(item.product || "pdf")}" aria-label="Decrease quantity">−</button>
            <span class="qty-value">${item.quantity}</span>
            <button class="qty-btn" data-action="increase" data-id="${escapeHTML(item.id)}" data-product="${escapeHTML(item.product || "pdf")}" aria-label="Increase quantity">+</button>
            <button class="remove-item" data-action="remove" data-id="${escapeHTML(item.id)}" data-product="${escapeHTML(item.product || "pdf")}">Remove</button>
          </div>
        </div><div class="cart-line-price">${money(item.price * item.quantity)}</div>`;
      itemsEl.appendChild(row);
    });
  }
  function escapeHTML(value) {
    return String(value).replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );
  }
  function add(product, vendor) {
    const productType = product.product || "pdf";
    if (!["pdf", "engine", "bundle"].includes(productType)) return false;
    const existing = cart.find(
      (item) =>
        item.id === product.id &&
        (item.product || "pdf") === productType,
    );
    if (existing) existing.quantity += 1;
    else
      cart.push({
        id: product.id,
        name: product.name,
        vendor,
        code: product.code || "",
        price: Number(product.price),
        quantity: 1,
        product: productType,
      });
    save();
    render();
    window.showSiteToast?.(`${product.name} added to your cart`);
    return true;
  }
  function addPackage(package) {
    if (
      !package ||
      ![2, 3, 5, 10].includes(Number(package.size)) ||
      !Array.isArray(package.items) ||
      package.items.length !== Number(package.size)
    ) return false;
    cart = cart.filter((item) => item.product !== "package");
    cart.push({
      id: `bulk-package-${package.size}-${Date.now()}`,
      name: `${package.size} Exams Files Package`,
      product: "package",
      size: Number(package.size),
      discountPercent: Number(package.discountPercent),
      items: package.items.map((item) => ({ ...item })),
      quantity: 1,
    });
    save();
    render();
    window.showSiteToast?.("Bulk package added to your cart");
    return true;
  }
  function update(id, action, product) {
    const item = cart.find(
      (entry) =>
        entry.id === id &&
        (entry.product || "pdf") === (product || "pdf"),
    );
    if (!item) return;
    if (action === "increase") item.quantity += 1;
    if (action === "decrease") item.quantity -= 1;
    if (action === "remove" || item.quantity <= 0)
      cart = cart.filter((entry) => entry.id !== id);
    save();
    render();
  }
  document.addEventListener("click", (event) => {
    const packageRemove = event.target.closest("[data-package-remove]");
    if (packageRemove) {
      const packageItem = cart.find(
        (entry) => entry.id === packageRemove.dataset.packageRemove,
      );
      if (packageItem) {
        packageItem.items = packageItem.items.filter(
          (entry) => entry.id !== packageRemove.dataset.packageItem,
        );
        if (!packageItem.items.length) {
          cart = cart.filter((entry) => entry.id !== packageItem.id);
        }
        save();
        render();
      }
      return;
    }
    const button = event.target.closest("[data-action]");
    if (button) {
      update(button.dataset.id, button.dataset.action, button.dataset.product);
    }
  });
  window.CertiCart = { add, addPackage, render, count, subtotal };
  render();
})();

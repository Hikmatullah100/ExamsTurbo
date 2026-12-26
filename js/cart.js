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
    item && ["pdf", "engine", "bundle"].includes(item.product || "pdf"),
  );
  save();

  const money = (value) => "$" + Number(value).toFixed(2);
  const count = () => cart.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = () =>
    cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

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
    subtotalEl.textContent = money(subtotal());
    itemsEl.innerHTML = "";
    emptyEl.classList.toggle("d-none", cart.length > 0);
    checkout.classList.toggle("d-none", cart.length === 0);

    cart.forEach((item) => {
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
            <button class="qty-btn" data-action="decrease" data-id="${escapeHTML(item.id)}" aria-label="Decrease quantity">−</button>
            <span class="qty-value">${item.quantity}</span>
            <button class="qty-btn" data-action="increase" data-id="${escapeHTML(item.id)}" aria-label="Increase quantity">+</button>
            <button class="remove-item" data-action="remove" data-id="${escapeHTML(item.id)}">Remove</button>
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
  function update(id, action) {
    const item = cart.find((entry) => entry.id === id);
    if (!item) return;
    if (action === "increase") item.quantity += 1;
    if (action === "decrease") item.quantity -= 1;
    if (action === "remove" || item.quantity <= 0)
      cart = cart.filter((entry) => entry.id !== id);
    save();
    render();
  }
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (button) update(button.dataset.id, button.dataset.action);
  });
  window.CertiCart = { add, render, count, subtotal };
  render();
})();

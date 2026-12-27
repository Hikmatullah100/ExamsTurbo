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

  const PACKAGE_DISCOUNTS = { 2: 10, 3: 15, 5: 20, 10: 25 };
  let examsById = new Map();
  let detailStatus = "loading";
  let detailRequest = 0;
  const money = (value) => "$" + Number(value).toFixed(2);
  const productLabel = (product) =>
    product === "engine"
      ? "Exam Simulator"
      : product === "bundle"
        ? "PDF + Exam Simulator"
        : "PDF Study Guide";
  const cartEntries = () =>
    cart.flatMap((item) =>
      item.product === "package" ? (Array.isArray(item.items) ? item.items : []) : [item],
    );
  const count = () =>
    cart.reduce(
      (sum, item) =>
        sum +
        (item.product === "package"
          ? Array.isArray(item.items) ? item.items.length : 0
          : Number(item.quantity) || 0),
      0,
    );
  function getPrice(exam, product) {
    let price;
    if (product === "engine") {
      if (exam.engine_enabled !== true) return null;
      price = exam.simulator_price;
    } else if (product === "bundle") {
      if (exam.engine_enabled !== true) return null;
      price = exam.bundle_price;
    } else {
      const regular = Number(exam.price);
      const sale = Number(exam.sale_price);
      price = sale > 0 && sale < regular ? sale : regular;
    }
    const value = Number(price);
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  function detailsFor(item) {
    if (detailStatus !== "ready") {
      const price = Number(item.price);
      return {
        available: true,
        name: item.name || "Exam",
        vendor: item.vendor || "",
        code: item.code || "",
        price: Number.isFinite(price) && price > 0 ? price : 0,
      };
    }
    const exam = examsById.get(item.id);
    const price = exam && getPrice(exam, item.product || "pdf");
    if (!exam || exam.is_active !== true || exam.is_published !== true || price === null) {
      return {
        available: false,
        name: exam?.name || item.name || "Unavailable exam",
        vendor: item.vendor || "",
        code: exam?.exam_code || item.code || "",
        price: 0,
      };
    }
    return {
      available: true,
      name: exam.name,
      vendor: item.vendor || "",
      code: exam.exam_code || item.code || "",
      price,
    };
  }
  const itemSubtotal = (item) => {
    const details = detailsFor(item);
    const quantity = Number(item.quantity);
    return details.available
      ? details.price * (Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1)
      : 0;
  };
  const packagePercent = (item) =>
    PACKAGE_DISCOUNTS[Number(item.size)] || Number(item.discountPercent) || 0;
  const packageDiscount = () =>
    cart.reduce((sum, item) => {
      if (
        item.product !== "package" ||
        !Array.isArray(item.items) ||
        item.items.length !== Number(item.size) ||
        !item.items.every((entry) => detailsFor(entry).available)
      ) return sum;
      const packageSubtotal = item.items.reduce(
        (total, entry) => total + itemSubtotal(entry),
        0,
      );
      return sum + packageSubtotal * (packagePercent(item) / 100);
    }, 0);
  const subtotal = () =>
    cart.reduce((sum, item) => {
      if (item.product === "package") {
        return sum + (Array.isArray(item.items) ? item.items.reduce(
          (total, entry) => total + itemSubtotal(entry),
          0,
        ) : 0);
      }
      return sum + itemSubtotal(item);
    }, 0);
  const total = () => subtotal() - packageDiscount();

  async function refreshCartDetails() {
    const request = ++detailRequest;
    const ids = [...new Set(cartEntries().map((item) => item.id).filter(Boolean))];
    if (!ids.length) {
      examsById = new Map();
      detailStatus = "ready";
      render();
      return;
    }
    detailStatus = "loading";
    render();
    try {
      const { supabaseClient } = await import("./supabase.js");
      const { data, error } = await supabaseClient
        .from("exams")
        .select("id,name,exam_code,price,sale_price,simulator_price,bundle_price,engine_enabled,is_active,is_published")
        .in("id", ids);
      if (error) throw error;
      if (request !== detailRequest) return;
      examsById = new Map((data || []).map((exam) => [exam.id, exam]));
      detailStatus = "ready";
    } catch (error) {
      if (request !== detailRequest) return;
      console.error("Could not refresh cart exam details:", error);
      detailStatus = "error";
    }
    render();
  }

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

    if (detailStatus === "loading" && cartEntries().length) {
      const status = document.createElement("p");
      status.setAttribute("role", "status");
      status.textContent = "Refreshing current exam details…";
      itemsEl.appendChild(status);
    } else if (detailStatus === "error" && cartEntries().length) {
      const status = document.createElement("div");
      status.setAttribute("role", "status");
      const message = document.createElement("span");
      message.textContent = "Cart details could not be refreshed. Your saved items are still here. ";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "btn btn-outline-light btn-sm";
      retry.dataset.cartRetry = "";
      retry.textContent = "Retry";
      status.append(message, retry);
      itemsEl.appendChild(status);
    }

    cart.forEach((item) => {
      if (item.product === "package") {
        const entries = Array.isArray(item.items) ? item.items : [];
        const complete =
          entries.length === Number(item.size) &&
          entries.every((entry) => detailsFor(entry).available);
        const discountPercent = packagePercent(item);
        const row = document.createElement("div");
        row.className = "cart-line cart-package";
        row.innerHTML = `
          <div>
            <h4>${escapeHTML(item.name)}</h4>
            <p>${complete ? `${discountPercent}% package discount applied` : "Package incomplete — discount removed"}</p>
            ${entries.map((entry) => {
              const details = detailsFor(entry);
              const product = entry.product || "pdf";
              return `
              <div class="cart-package-item">
                <span>${escapeHTML(details.name)} · ${escapeHTML(details.code)} · ${escapeHTML(productLabel(product))}${details.available ? "" : " · Unavailable"}</span>
                <button type="button" class="remove-item" data-package-remove="${escapeHTML(item.id)}" data-package-item="${escapeHTML(entry.id)}">Remove</button>
              </div>`;
            }).join("")}
          </div>
          <div class="cart-line-price">${money(entries.reduce((sum, entry) => sum + itemSubtotal(entry), 0) - (complete ? entries.reduce((sum, entry) => sum + itemSubtotal(entry), 0) * (discountPercent / 100) : 0))}</div>`;
        itemsEl.appendChild(row);
        return;
      }
      const row = document.createElement("div");
      row.className = "cart-line";
      const details = detailsFor(item);
      const product = item.product || "pdf";
      row.innerHTML = `
        <div><h4>${escapeHTML(details.name)}</h4><p>${escapeHTML(details.vendor)}${details.code ? ` · ${escapeHTML(details.code)}` : ""} · ${escapeHTML(productLabel(product))}${details.available ? "" : " · Unavailable"}</p>
          <div class="cart-line-controls">
            ${details.available ? `<button class="qty-btn" data-action="decrease" data-id="${escapeHTML(item.id)}" data-product="${escapeHTML(product)}" aria-label="Decrease quantity">−</button>
            <span class="qty-value">${Number(item.quantity) || 0}</span>
            <button class="qty-btn" data-action="increase" data-id="${escapeHTML(item.id)}" data-product="${escapeHTML(product)}" aria-label="Increase quantity">+</button>` : ""}
            <button class="remove-item" data-action="remove" data-id="${escapeHTML(item.id)}" data-product="${escapeHTML(product)}">Remove</button>
          </div>
        </div><div class="cart-line-price">${details.available ? money(itemSubtotal(item)) : "—"}</div>`;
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
    refreshCartDetails();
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
    refreshCartDetails();
    window.showSiteToast?.("Bulk package added to your cart");
    return true;
  }
  function update(id, action, product) {
    const productType = product || "pdf";
    const item = cart.find(
      (entry) =>
        entry.id === id &&
        (entry.product || "pdf") === productType,
    );
    if (!item) return;
    if (action === "increase") item.quantity += 1;
    if (action === "decrease") item.quantity -= 1;
    if (action === "remove" || item.quantity <= 0)
      cart = cart.filter(
        (entry) =>
          entry.id !== id || (entry.product || "pdf") !== productType,
      );
    save();
    render();
    refreshCartDetails();
  }
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("[data-cart-retry]")) {
      refreshCartDetails();
      return;
    }
    const packageRemove = target?.closest("[data-package-remove]");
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
        refreshCartDetails();
      }
      return;
    }
    const button = target?.closest("[data-action]");
    if (button) {
      update(button.dataset.id, button.dataset.action, button.dataset.product);
    }
  });
  window.CertiCart = { add, addPackage, render, count, subtotal };
  render();
  refreshCartDetails();
})();

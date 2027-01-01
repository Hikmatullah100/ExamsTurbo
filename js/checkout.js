import { supabaseClient } from "./supabase.js";
import { PAYPAL_CLIENT_ID } from "./checkout-config.js";

const STORAGE_KEY = "certivault_cart_v1";
const SUPPORT_EMAIL = "Support@examsturbo.com";
const CONFIRM_ERROR =
  `Your payment could not be confirmed. If money was deducted, please contact ${SUPPORT_EMAIL} with your PayPal receipt.`;

const statusEl = document.getElementById("checkoutStatus");
const errorEl = document.getElementById("checkoutError");
const applyCouponButton = document.getElementById("applyCoupon");
const couponInput = document.getElementById("couponCode");
const couponMessage = document.getElementById("couponMessage");
const itemsEl = document.getElementById("checkoutItems");
const subtotalEl = document.getElementById("checkoutSubtotal");
const discountRow = document.getElementById("checkoutDiscountRow");
const discountEl = document.getElementById("checkoutDiscount");
const totalEl = document.getElementById("checkoutTotal");
const loadingEl = document.getElementById("paypalLoading");
const contentEl = document.getElementById("checkoutContent");
const successEl = document.getElementById("checkoutSuccess");

let cartIds = [];
let cartPackage = null;
let cartStorage = [];
let couponCode = "";
let requestInFlight = false;
let buttonsRendered = false;
let buyerApproved = false;
let createOrderError = "";
let basePreviewData = null;

function setStatus(message) {
  statusEl.textContent = message || "";
}

function setError(message, retry) {
  errorEl.replaceChildren();
  if (message) {
    const text = document.createElement("span");
    text.textContent = message;
    errorEl.appendChild(text);
    if (retry) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-outline-light btn-sm";
      button.textContent = "Retry";
      button.addEventListener("click", retry);
      errorEl.appendChild(button);
    }
  }
  errorEl.hidden = !message;
}

function centsToMoney(cents) {
  return `$${(Number(cents) / 100).toFixed(2)}`;
}

function readCartPayload() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) return { ids: [], package: null };
    cartStorage = stored;

    const idsByKey = new Map();
    let packageData = null;

    for (const item of stored) {
      if (item?.product === "package" && Array.isArray(item.items)) {
        packageData = {
          size: Number(item.size),
          items: item.items
            .filter((entry) =>
              entry &&
              typeof entry.id === "string" &&
              ["pdf", "engine", "bundle"].includes(entry.product),
            )
            .map((entry) => ({
              id: entry.id,
              product: entry.product,
            })),
        };
        continue;
      }
      if (
        item &&
        typeof item.id === "string" &&
        item.id.trim() &&
        ["pdf", "engine", "bundle"].includes(item.product || "pdf")
      ) {
        const product = item.product || "pdf";
        const key = `${item.id}:${product}`;
        const quantity = Number(item.quantity);
        const existing = idsByKey.get(key);
        if (existing) existing.quantity += Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1;
        else idsByKey.set(key, {
          id: item.id,
          product,
          quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1,
        });
      }
    }

    return { ids: [...idsByKey.values()], package: packageData };
  } catch {
    cartStorage = [];
    return { ids: [], package: null };
  }
}

function hasCartItems() {
  return cartIds.length > 0 || !!cartPackage?.items?.length;
}

function productLabel(product) {
  return product === "engine"
    ? "Exam Simulator"
    : product === "bundle"
      ? "PDF + Exam Simulator"
      : "PDF Study Guide";
}

function savedCartItem(item) {
  if (item.source === "package") {
    const packageEntry = cartStorage.find(
      (entry) => entry?.product === "package" && Array.isArray(entry.items),
    );
    return packageEntry?.items.find(
      (entry) => entry.id === item.id && entry.product === item.product,
    );
  }
  return cartStorage.find(
    (entry) =>
      entry?.product !== "package" &&
      entry?.id === item.id &&
      (entry.product || "pdf") === item.product,
  );
}

// Order summary hamesha server ke jawab se banti hai, browser ki price se nahi.
function renderPreview(preview) {
  itemsEl.replaceChildren();

  for (const item of preview.items || []) {
    const row = document.createElement("div");
    row.className = "checkout-item";

    const details = document.createElement("div");
    const name = document.createElement("h3");
    name.textContent = item.name;

    const meta = document.createElement("p");
    meta.textContent = [
      item.code,
      productLabel(item.product),
      Number(item.quantity) > 1 ? `Quantity ${item.quantity}` : "",
    ].filter(Boolean).join(" · ");

    details.append(name, meta);

    const price = document.createElement("strong");
    price.textContent = centsToMoney(
      Number(item.unitPriceCents) * (Number(item.quantity) || 1),
    );

    row.append(details, price);
    itemsEl.appendChild(row);
  }

  if (preview.package?.items?.length) {
    const group = document.createElement("div");
    group.className = "checkout-package";
    const title = document.createElement("h3");
    title.textContent = `${preview.package.size} Exams Files Package`;
    const detail = document.createElement("p");
    detail.textContent = preview.packageApplied
      ? `${preview.package.discountPercent}% package discount applied`
      : "Package incomplete — discount removed";
    group.append(title, detail);
    preview.package.items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "checkout-package-item";
      const label = document.createElement("span");
      label.textContent = `${item.code ? `${item.code} · ` : ""}${item.name} · ${productLabel(item.product)}`;
      const price = document.createElement("strong");
      price.textContent = centsToMoney(
        Number(item.unitPriceCents) * (Number(item.quantity) || 1),
      );
      row.append(label, price);
      group.append(row);
    });
    itemsEl.append(group);
  }

  for (const item of preview.unavailableItems || []) {
    const saved = savedCartItem(item);
    const row = document.createElement("div");
    row.className = "checkout-item";
    const details = document.createElement("div");
    const name = document.createElement("h3");
    name.textContent = saved?.name || "Unavailable exam";
    const meta = document.createElement("p");
    meta.textContent = `${saved?.code ? `${saved.code} · ` : ""}${productLabel(item.product)} · No longer available`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-item";
    remove.textContent = "Remove";
    remove.dataset.unavailableId = item.id;
    remove.dataset.unavailableProduct = item.product;
    remove.dataset.unavailableSource = item.source;
    details.append(name, meta, remove);
    const price = document.createElement("strong");
    price.textContent = "—";
    row.append(details, price);
    itemsEl.appendChild(row);
  }

  subtotalEl.textContent = centsToMoney(preview.subtotalCents);

  const discountCents = Number(preview.discountCents) || 0;
  if (discountRow) discountRow.hidden = discountCents === 0;
  discountEl.textContent = discountCents > 0 ? `-${centsToMoney(discountCents)}` : "$0.00";

  totalEl.textContent = centsToMoney(preview.totalCents);

  if (preview.packageApplied) {
    couponInput.disabled = true;
    applyCouponButton.disabled = true;
    couponMessage.textContent =
      "Package discount cannot be combined with coupon codes.";
  } else {
    couponInput.disabled = false;
    applyCouponButton.disabled = false;
  }

  const paymentButtons = document.querySelector(".checkout-payment-buttons");
  if (paymentButtons) {
    paymentButtons.hidden = !!preview.unavailableItems?.length;
  }
  if (preview.unavailableItems?.length) {
    loadingEl.hidden = false;
    loadingEl.textContent = "Remove unavailable items to continue.";
  }
}

function setRequestInFlight(inFlight) {
  requestInFlight = inFlight;
  applyCouponButton.disabled = inFlight || !!basePreviewData?.packageApplied;

  document.querySelectorAll(".paypal-funding-container").forEach((container) => {
    container.setAttribute("aria-busy", String(inFlight));
  });
}

// Payment pending ho to dobara payment ka rasta band kar do, taake double payment na ho.
function lockCheckoutAfterPending(message) {
  const buttons = document.querySelector(".checkout-payment-buttons");
  const coupon = document.querySelector(".checkout-coupon");
  if (buttons) buttons.hidden = true;
  if (coupon) coupon.hidden = true;
  setError("");
  setStatus(`${message} Please do not pay again. We will check your payment.`);
}

async function callFunction(name, body) {
  const { data, error } = await supabaseClient.functions.invoke(name, { body });

  if (error) {
    let message = "";
    try {
      const responseBody = await error.context?.json();
      message = responseBody?.error || error.message || "";
    } catch {
      message = error.message || "";
    }
    throw new Error(message || "Checkout could not be completed.");
  }

  if (data?.error && data.pending !== true) {
    throw new Error(data.error);
  }

  return data;
}

async function applyCoupon() {
  setError("");
  couponMessage.textContent = "";

  if (!hasCartItems()) {
    couponMessage.textContent = "Your cart is empty.";
    return;
  }

  const enteredCode = couponInput.value.trim();

  // Khali box = coupon hatana. Server ko bulane ki zaroorat nahi.
  if (!enteredCode) {
    couponCode = "";
    if (basePreviewData) renderPreview(basePreviewData);
    return;
  }

  setRequestInFlight(true);

  try {
    const preview = await callFunction("paypal-create-order", {
      items: cartIds,
      package: cartPackage,
      coupon: enteredCode,
      preview: true,
    });

    if (preview.couponApplied) {
      couponCode = enteredCode.toUpperCase();
      couponMessage.textContent = "Coupon applied.";
    } else {
      couponCode = "";
      couponMessage.textContent = preview.packageApplied
        ? "Package discount cannot be combined with coupon codes."
        : "Coupon not valid";
    }

    renderPreview(preview);
  } catch (error) {
    setError("Coupon could not be applied. Please retry.", () => applyCoupon());
  } finally {
    setRequestInFlight(false);
  }
}

function loadPayPalSdk() {
  if (window.paypal) return Promise.resolve(window.paypal);

  if (!PAYPAL_CLIENT_ID) {
    return Promise.reject(new Error("Payment options are not configured yet."));
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src =
      "https://www.paypal.com/sdk/js" +
      `?client-id=${encodeURIComponent(PAYPAL_CLIENT_ID)}` +
      "&currency=USD&intent=capture&components=buttons" +
      "&enable-funding=paylater,card";
    script.onload = () => resolve(window.paypal);
    script.onerror = () => reject(new Error("PayPal could not be loaded."));
    document.head.appendChild(script);
  });
}

async function renderFundingButton(paypal, fundingSource, containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const button = paypal.Buttons({
    fundingSource,
    style: {
      layout: "vertical",
      shape: "rect",
      height: 48,
      label: "pay",
    },
    onClick: (_data, actions) => {
      if (!hasCartItems()) return actions.reject();
      if (requestInFlight) return actions.reject();
      buyerApproved = false;
      createOrderError = "";
      setError("");
      setStatus("");
      return actions.resolve();
    },
    createOrder: async () => {
      setRequestInFlight(true);
      setError("");
      createOrderError = "";

      try {
        const result = await callFunction("paypal-create-order", {
          items: cartIds,
          package: cartPackage,
          coupon: couponCode,
        });

        if (!result?.id) {
          throw new Error("PayPal could not create the order.");
        }

        return result.id;
      } catch (error) {
        createOrderError = error.message || "The payment could not be started.";
        throw error;
      } finally {
        setRequestInFlight(false);
      }
    },
    onApprove: async (approval) => {
      buyerApproved = true;
      setRequestInFlight(true);
      setStatus("Confirming your payment...");
      setError("");

      try {
        const result = await callFunction("paypal-capture-order", {
          orderID: approval.orderID,
        });

        if (result.pending) {
          lockCheckoutAfterPending(result.error || "Your payment is pending review.");
          return;
        }

        if (!result.success) {
          setStatus("");
          setError(CONFIRM_ERROR);
          return;
        }

        localStorage.removeItem(STORAGE_KEY);
        window.CertiCart?.render();

        document.getElementById("successOrderId").textContent = result.orderId;
        contentEl.hidden = true;
        successEl.hidden = false;
        setStatus("Payment confirmed.");
      } catch (error) {
        setStatus("");
        setError(CONFIRM_ERROR);
      } finally {
        setRequestInFlight(false);
      }
    },
    onCancel: () => {
      buyerApproved = false;
      setStatus("Payment was cancelled. You have not been charged.");
    },
    onError: (error) => {
      if (!buyerApproved) {
        const detail = createOrderError || error?.message || "";
        setError(
          detail
            ? `The payment could not be started. ${detail} You have not been charged.`
            : "The payment could not be started. You have not been charged.",
        );
      } else {
        setError(CONFIRM_ERROR);
      }
    },
  });

  if (!button.isEligible()) {
    container.hidden = true;
    return;
  }

  container.hidden = false;
  await button.render(`#${containerId}`);
}

async function initializePayPal() {
  if (buttonsRendered || !hasCartItems()) return;
  if (basePreviewData?.unavailableItems?.length) {
    loadingEl.textContent = "Remove unavailable items to continue.";
    return;
  }

  let paypal;
  try {
    paypal = await loadPayPalSdk();
  } catch (error) {
    loadingEl.textContent = error.message || "PayPal could not be loaded.";
    return;
  }

  loadingEl.hidden = true;

  const buttons = [
    [paypal.FUNDING.PAYPAL, "paypalButtonContainer"],
    [paypal.FUNDING.PAYLATER, "payLaterButtonContainer"],
    [paypal.FUNDING.CARD, "cardButtonContainer"],
  ];

  // Har button alag try/catch me: ek fail ho to baqi phir bhi nazar aayen.
  for (const [fundingSource, containerId] of buttons) {
    try {
      await renderFundingButton(paypal, fundingSource, containerId);
    } catch (error) {
      console.error(`PayPal button failed (${containerId}):`, error);
    }
  }

  buttonsRendered = true;
}

async function loadOrderPreview() {
  if (!hasCartItems()) {
    setStatus("Your cart is empty.");
    itemsEl.replaceChildren();
    subtotalEl.textContent = "$0.00";
    discountRow.hidden = true;
    discountEl.textContent = "$0.00";
    totalEl.textContent = "$0.00";
    loadingEl.textContent = "Your cart is empty.";
    applyCouponButton.disabled = true;
    document.querySelector(".checkout-payment-buttons").hidden = true;
    return;
  }

  setError("");
  loadingEl.hidden = false;
  loadingEl.innerHTML = '<span class="sk sk-button"></span>'.repeat(3);
  setRequestInFlight(true);

  try {
    const preview = await callFunction("paypal-create-order", {
      items: cartIds,
      package: cartPackage,
      preview: true,
    });

    basePreviewData = preview;
    renderPreview(preview);
  } catch (error) {
    setError("Order details could not be loaded. Please retry.", () => loadOrderPreview());
    loadingEl.textContent = "Payment options are unavailable until the order summary loads.";
    return;
  } finally {
    setRequestInFlight(false);
  }

  await initializePayPal();
}

async function removeUnavailableItem(item) {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) throw new Error("The saved cart is invalid.");

    let updated = stored;
    if (item.source === "package") {
      updated = stored
        .map((entry) => {
          if (entry?.product !== "package" || !Array.isArray(entry.items)) return entry;
          return {
            ...entry,
            items: entry.items.filter(
              (packageItem) =>
                packageItem.id !== item.id || packageItem.product !== item.product,
            ),
          };
        })
        .filter((entry) => entry?.product !== "package" || entry.items?.length);
    } else {
      updated = stored.filter(
        (entry) =>
          entry?.product === "package" ||
          entry?.id !== item.id ||
          (entry.product || "pdf") !== item.product,
      );
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    cartStorage = updated;
  } catch (error) {
    console.error("Could not remove unavailable cart item:", error);
    setError("The item could not be removed. Please try again.");
    return;
  }

  const payload = readCartPayload();
  cartIds = payload.ids;
  cartPackage = payload.package;
  couponCode = "";
  couponInput.value = "";
  couponMessage.textContent = "";
  basePreviewData = null;
  const paymentButtons = document.querySelector(".checkout-payment-buttons");
  if (paymentButtons) paymentButtons.hidden = false;
  setStatus("");
  await loadOrderPreview();
}

itemsEl.addEventListener("click", (event) => {
  const button = event.target.closest("[data-unavailable-id]");
  if (!button) return;
  removeUnavailableItem({
    id: button.dataset.unavailableId,
    product: button.dataset.unavailableProduct,
    source: button.dataset.unavailableSource,
  });
});

async function initializeCheckout() {
  const { data } = await supabaseClient.auth.getSession();

  if (!data.session) {
    window.location.replace("login/?next=checkout.html");
    return;
  }

  document.getElementById("checkoutEmail").textContent = data.session.user.email || "";

  const payload = readCartPayload();
  cartIds = payload.ids;
  cartPackage = payload.package;
  applyCouponButton.addEventListener("click", applyCoupon);

  couponInput.addEventListener("input", () => {
    couponCode = "";
    couponMessage.textContent = "";
    if (basePreviewData) renderPreview(basePreviewData);
  });

  await loadOrderPreview();
}

document.getElementById("currentYear").textContent = String(new Date().getFullYear());

initializeCheckout();

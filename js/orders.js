// Orders (admin dashboard): PayPal se aaye orders. Table: orders + order_items.
// Ye module apna HTML #viewOrders ke andar khud banata hai.

const FILTERS = [
  ["paid", "Paid"],
  ["created", "Pending"],
  ["failed", "Failed"],
  ["refunded", "Refunded"],
  ["all", "All"],
];

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
// Amounts are stored in cents.
const money = (cents, cur = "USD") =>
  `${cur === "USD" ? "$" : `${cur} `}${(Number(cents || 0) / 100).toFixed(2)}`;
// The same number the customer sees in "My Profile" and that is in the invoice email.
const orderNumber = (id) => `#${String(id).slice(0, 8).toUpperCase()}`;
const PRODUCTS = { pdf: "PDF", engine: "Exam Simulator", bundle: "PDF + Exam Simulator" };

export function initOrders({ sb }) {
  const root = document.getElementById("viewOrders");
  let filter = "paid";

  root.innerHTML = `
    <div class="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-3">
      <div>
        <h2 class="h4 mb-1">Orders</h2>
        <p class="text-secondary mb-0">Customer orders paid through PayPal.</p>
      </div>
      <button type="button" class="btn btn-outline-light btn-sm" data-o-refresh>Refresh</button>
    </div>
    <div class="d-flex flex-wrap gap-2 mb-3" data-o-filters></div>
    <div class="small text-warning mb-2" data-o-feedback role="status"></div>
    <div data-o-list></div>`;

  const $ = (s) => root.querySelector(s);

  function feedback(message, ok = false) {
    const el = $("[data-o-feedback]");
    el.textContent = message || "";
    el.className = `small mb-2 ${ok ? "text-success" : "text-warning"}`;
  }

  function renderFilters() {
    $("[data-o-filters]").innerHTML = FILTERS.map(
      ([key, label]) =>
        `<button type="button" class="btn btn-sm ${filter === key ? "btn-orange" : "btn-outline-light"}" data-o-filter="${key}">${label}</button>`,
    ).join("");
  }

  const badge = (s) =>
    ({
      paid: `<span class="badge text-bg-success">Paid</span>`,
      created: `<span class="badge text-bg-warning">Pending</span>`,
      failed: `<span class="badge text-bg-danger">Failed</span>`,
      refunded: `<span class="badge text-bg-secondary">Refunded</span>`,
    })[s] || esc(s);

  const detail = (label, value) =>
    value ? `<div class="small text-secondary">${label}: ${esc(value)}</div>` : "";

  function card(o) {
    const number = orderNumber(o.id);
    const email = o.customer?.customer_email || o.payer_email || "";
    const items = (o.order_items || [])
      .map((i) => `<li>${esc(i.exam_name)}${i.exam_code ? ` <span class="text-secondary">(${esc(i.exam_code)})</span>` : ""} · ${esc(PRODUCTS[i.product_type] || i.product_type)} — ${money(i.unit_price_cents, o.currency)}</li>`)
      .join("");
    const mailto = `mailto:${encodeURIComponent(email).replace(/%40/g, "@")}?subject=${encodeURIComponent(`Your ExamsTurbo order ${number}`)}`;
    const unpaid = o.status === "created" || o.status === "failed";
    return `
      <div class="ec-item mb-3" data-o-id="${esc(o.id)}">
        <div class="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-2">
          <div>
            <strong>${esc(number)}</strong>
            <span class="text-secondary small"> · ${esc(new Date(o.paid_at || o.created_at).toLocaleString())}</span>
            <div class="small">${o.customer?.customer_name ? `${esc(o.customer.customer_name)} · ` : ""}${email ? `<a href="${esc(mailto)}">${esc(email)}</a>` : "Customer email not available"}</div>
          </div>
          <div class="text-end">${badge(o.status)}<div class="fw-bold mt-1">${money(o.total_cents, o.currency)}</div></div>
        </div>
        <ul class="small mb-2">${items || "<li>No items</li>"}</ul>
        ${o.discount_cents > 0 ? detail("Discount", `-${money(o.discount_cents, o.currency)}${o.coupon ? ` (${o.coupon})` : ""}`) : ""}
        ${detail("PayPal email", o.payer_email)}
        ${detail("PayPal transaction ID", o.paypal_capture_id)}
        ${detail("PayPal order ID", o.paypal_order_id)}
        <div class="d-flex flex-wrap gap-2 mt-2">
          ${email ? `<a class="btn btn-sm btn-success" href="${esc(mailto)}">Email customer</a>` : ""}
          ${o.status === "paid" ? `<button type="button" class="btn btn-sm btn-outline-warning" data-o-status="refunded">Mark refunded</button>` : ""}
          ${unpaid ? `<button type="button" class="btn btn-sm btn-outline-light" data-o-status="paid">Mark paid</button>
          <button type="button" class="btn btn-sm btn-outline-danger ms-auto" data-o-delete>Delete</button>` : ""}
        </div>
      </div>`;
  }

  async function load() {
    feedback("Loading...", true);
    renderFilters();
    let q = sb.from("orders").select("*, order_items(*)").order("created_at", { ascending: false }).limit(200);
    if (filter !== "all") q = q.eq("status", filter);
    const { data, error } = await q;
    if (error) {
      console.error("Orders load failed:", error);
      return feedback(`Could not load orders: ${error.message}`);
    }
    const orders = data || [];
    let customersMissing = false;
    if (orders.length) {
      // The account email is not stored on the order; see sql/23-admin-orders.sql.
      const customers = await sb.rpc("admin_order_customers", { p_order_ids: orders.map((o) => o.id) });
      customersMissing = Boolean(customers.error);
      if (customers.error) console.error("Order customers load failed:", customers.error);
      const byOrder = new Map((customers.data || []).map((c) => [c.order_id, c]));
      orders.forEach((o) => (o.customer = byOrder.get(o.id)));
    }
    const label = FILTERS.find(([key]) => key === filter)[1].toLowerCase();
    $("[data-o-list]").innerHTML = orders.length
      ? orders.map(card).join("")
      : `<div class="ec-empty">No ${filter === "all" ? "" : `${label} `}orders yet.</div>`;
    feedback(customersMissing ? "Customer account emails could not be loaded." : "");
  }

  async function setStatus(id, status) {
    const question =
      status === "paid"
        ? "Mark this order as paid manually? Do this only if you confirmed the payment in PayPal. Exam Simulator access starts now."
        : "Mark this order as refunded? This does not send money back, so refund it in PayPal first. The customer loses access to this purchase.";
    if (!confirm(question)) return;
    const { error } = await sb.rpc("admin_set_order_status", { p_order_id: id, p_status: status });
    if (error) return feedback(`Could not update: ${error.message}`);
    await load();
    feedback("Order updated.", true);
  }

  async function remove(id) {
    if (!confirm("Delete this order permanently?")) return;
    const { error } = await sb.rpc("admin_delete_order", { p_order_id: id });
    if (error) return feedback(`Could not delete: ${error.message}`);
    await load();
    feedback("Order deleted.", true);
  }

  root.addEventListener("click", (event) => {
    if (event.target.closest("[data-o-refresh]")) return load();
    const f = event.target.closest("[data-o-filter]");
    if (f) {
      filter = f.dataset.oFilter;
      return load();
    }
    const item = event.target.closest("[data-o-id]");
    if (!item) return;
    const id = item.dataset.oId;
    const s = event.target.closest("[data-o-status]");
    if (s) return setStatus(id, s.dataset.oStatus);
    if (event.target.closest("[data-o-delete]")) return remove(id);
  });

  return {
    async open() {
      root.hidden = false;
      await load();
    },
    close() {
      root.hidden = true;
    },
    canLeave: () => true,
  };
}

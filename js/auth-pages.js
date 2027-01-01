import {
  getAuthenticatedUser,
  getAuthErrorMessage,
  sendPasswordReset,
  signIn,
  signOut,
  signUp,
  updatePassword,
} from "./auth-service.js";
import { setRememberSession, supabaseClient } from "./supabase.js";

const page = document.body.dataset.authPage;

// Login ke baad sirf checkout.html ya blog article par wapas bhejte hain, aur kisi page par nahi.
function getNextPath() {
  const next = new URLSearchParams(window.location.search).get("next");
  if (/^blog\/[a-z0-9_%-]+$/i.test(next || "")) return `../${next}`;
  return next === "checkout.html" ? "../checkout.html" : "../dashboard/";
}

function showMessage(element, message, type) {
  if (!element) {
    return;
  }

  element.textContent = message;
  element.hidden = !message;
  element.classList.toggle("is-success", type === "success");
  element.classList.toggle("is-error", type !== "success");
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function setLoading(button, loading, loadingText) {
  if (!button) {
    return;
  }

  if (!button.dataset.defaultText) {
    button.dataset.defaultText = button.textContent.trim();
  }

  button.disabled = loading;
  button.setAttribute("aria-busy", String(loading));
  button.textContent = loading ? loadingText : button.dataset.defaultText;
}

function initPasswordToggles() {
  document.querySelectorAll("[data-password-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) {
        return;
      }

      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      button.setAttribute("aria-pressed", String(!showing));
      button.setAttribute(
        "aria-label",
        showing ? "Show password" : "Hide password",
      );
      button.innerHTML = showing
        ? '<i class="fa-solid fa-eye" aria-hidden="true"></i>'
        : '<i class="fa-solid fa-eye-slash" aria-hidden="true"></i>';
    });
  });
}

function initLogin() {
  const form = document.getElementById("loginForm");
  const message = document.getElementById("formMessage");
  const button = form.querySelector('button[type="submit"]');
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage(message, "", "error");

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email) {
      showMessage(message, "Email address is required.", "error");
      emailInput.focus();
      return;
    }

    if (!isValidEmail(email)) {
      showMessage(message, "Please enter a valid email address.", "error");
      emailInput.focus();
      return;
    }

    if (!password) {
      showMessage(message, "Password is required.", "error");
      passwordInput.focus();
      return;
    }

    setLoading(button, true, "Signing in...");

    try {
      setRememberSession(document.getElementById("rememberMe").checked);
      const { session } = await signIn(email, password);

      if (!session) {
        showMessage(message, "Something went wrong. Please try again.", "error");
        return;
      }

      window.location.replace(getNextPath());
    } catch (error) {
      showMessage(message, getAuthErrorMessage(error, "login"), "error");
    } finally {
      setLoading(button, false);
    }
  });
}

function initRegister() {
  const form = document.getElementById("registerForm");
  const message = document.getElementById("formMessage");
  const button = form.querySelector('button[type="submit"]');
  const nameInput = document.getElementById("fullName");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const confirmInput = document.getElementById("confirmPassword");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage(message, "", "error");

    const fullName = nameInput.value.trim();
    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!fullName) {
      showMessage(message, "Full name is required.", "error");
      nameInput.focus();
      return;
    }

    if (!email) {
      showMessage(message, "Email address is required.", "error");
      emailInput.focus();
      return;
    }

    if (!isValidEmail(email)) {
      showMessage(message, "Please enter a valid email address.", "error");
      emailInput.focus();
      return;
    }

    if (password.length < 8) {
      showMessage(
        message,
        "Choose a password with at least 8 characters.",
        "error",
      );
      passwordInput.focus();
      return;
    }

    if (password !== confirmInput.value) {
      showMessage(message, "Passwords do not match.", "error");
      confirmInput.focus();
      return;
    }

    setLoading(button, true, "Creating account...");

    try {
      const { session } = await signUp(fullName, email, password);

      if (session) {
        window.location.replace(getNextPath());
        return;
      }

      showMessage(
        message,
        "Account created. Check your email to confirm your account before signing in.",
        "success",
      );
      form.reset();
    } catch (error) {
      showMessage(message, getAuthErrorMessage(error, "register"), "error");
    } finally {
      setLoading(button, false);
    }
  });
}

function initForgotPassword() {
  const requestForm = document.getElementById("forgotForm");
  const recoveryForm = document.getElementById("recoveryForm");
  const message = document.getElementById("formMessage");
  const requestButton = requestForm.querySelector('button[type="submit"]');
  const recoveryButton = recoveryForm.querySelector('button[type="submit"]');
  const emailInput = document.getElementById("email");
  const newPasswordInput = document.getElementById("newPassword");
  const confirmPasswordInput = document.getElementById("confirmPassword");
  const title = document.getElementById("authTitle");
  const description = document.getElementById("authDescription");

  const showRecoveryForm = () => {
    requestForm.hidden = true;
    recoveryForm.hidden = false;
    title.textContent = "Choose a new password";
    description.textContent = "Enter and confirm your new password.";
    showMessage(message, "", "error");
    newPasswordInput.focus();
  };

  if (new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery") {
    showRecoveryForm();
  }

  supabaseClient.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") {
      showRecoveryForm();
    }
  });

  requestForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage(message, "", "error");

    const email = emailInput.value.trim();
    if (!email) {
      showMessage(message, "Email address is required.", "error");
      emailInput.focus();
      return;
    }

    if (!isValidEmail(email)) {
      showMessage(message, "Please enter a valid email address.", "error");
      emailInput.focus();
      return;
    }

    setLoading(requestButton, true, "Sending...");

    try {
      await sendPasswordReset(email);
      showMessage(
        message,
        "If an account exists for this address, a password reset email has been sent.",
        "success",
      );
    } catch (error) {
      showMessage(message, getAuthErrorMessage(error, "reset"), "error");
    } finally {
      setLoading(requestButton, false);
    }
  });

  recoveryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage(message, "", "error");

    const password = newPasswordInput.value;
    if (password.length < 8) {
      showMessage(
        message,
        "Choose a password with at least 8 characters.",
        "error",
      );
      newPasswordInput.focus();
      return;
    }

    if (password !== confirmPasswordInput.value) {
      showMessage(message, "Passwords do not match.", "error");
      confirmPasswordInput.focus();
      return;
    }

    setLoading(recoveryButton, true, "Updating password...");

    try {
      await updatePassword(password);
      showMessage(message, "Password updated. Signing you in...", "success");
      window.location.replace("../dashboard/");
    } catch (error) {
      showMessage(message, getAuthErrorMessage(error, "reset"), "error");
      setLoading(recoveryButton, false);
    }
  });
}

function formatAccountDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString();
}

function formatAccountPrice(cents, currency) {
  const code = /^[a-z]{3}$/i.test(currency || "") ? currency.toUpperCase() : "USD";
  const amount = Number(cents);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat(undefined, { style: "currency", currency: code }).format(amount / 100)
    : "—";
}

function addTableRow(body, values) {
  const row = document.createElement("tr");
  values.forEach((value) => {
    const cell = document.createElement("td");
    cell.textContent = value == null || value === "" ? "—" : String(value);
    row.appendChild(cell);
  });
  body.appendChild(row);
}

async function loadDashboardRecords(user) {
  const purchasedMessage = document.getElementById("purchasedMessage");
  const purchasedEmpty = document.getElementById("purchasedEmpty");
  const purchasedWrap = document.getElementById("purchasedTableWrap");
  const purchasedRows = document.getElementById("purchasedRows");
  const purchaseCount = document.getElementById("purchaseCount");

  purchasedMessage.innerHTML =
    '<span class="sk sk-line" style="width:90%"></span><span class="sk sk-line" style="width:75%"></span><span class="sk sk-line" style="width:82%"></span>';
  purchasedEmpty.hidden = true;
  purchasedWrap.hidden = true;
  purchasedRows.replaceChildren();
  purchaseCount.textContent = "0 exams";

  const [ordersResult, accessResult] = await Promise.all([
    supabaseClient
      .from("orders")
      .select("id,user_id,status,currency,total_cents,created_at,paid_at,order_items(id,exam_id,exam_name,exam_code,unit_price_cents,product_type)")
      .eq("user_id", user.id)
      .eq("status", "paid")
      .order("paid_at", { ascending: false, nullsFirst: false })
      .limit(50),
    supabaseClient
      .from("engine_access")
      .select("id,user_id,exam_id,order_ref,starts_at,expires_at")
      .eq("user_id", user.id)
      .order("starts_at", { ascending: false }),
  ]);

  const accessEntries = accessResult.data || [];
  if (ordersResult.error) {
    purchasedMessage.textContent = "Your purchases could not be loaded. Please try again later.";
  } else {
    const orders = ordersResult.data || [];
    const items = orders.flatMap((order) =>
      (order.order_items || []).map((item) => ({ ...item, order })),
    );
    purchaseCount.textContent = `${items.length} ${items.length === 1 ? "exam" : "exams"}`;

    if (!items.length) {
      purchasedMessage.textContent = "";
      purchasedEmpty.hidden = false;
    } else {
      purchasedMessage.textContent = "";
      items.forEach((item) => {
        const order = item.order;
        const productType = {
          pdf: "PDF",
          engine: "Simulator",
          bundle: "Bundle",
        }[item.product_type] || item.product_type || "—";
        const matchingAccess = accessEntries
          .filter((entry) => entry.order_ref === order.id && entry.exam_id === item.exam_id)
          .sort((left, right) => new Date(right.expires_at || 0) - new Date(left.expires_at || 0))[0];
        let expiry = "Not applicable";
        if (item.product_type === "engine" || item.product_type === "bundle") {
          expiry = accessResult.error
            ? "Unable to load"
            : matchingAccess
              ? formatAccountDate(matchingAccess.expires_at)
              : "No simulator access";
        }

        addTableRow(purchasedRows, [
          item.exam_name,
          item.exam_code,
          productType,
          formatAccountDate(order.paid_at || order.created_at),
          formatAccountPrice(item.unit_price_cents, order.currency),
          `#${String(order.id).slice(0, 8).toUpperCase()}`,
          expiry,
        ]);
      });
      purchasedWrap.hidden = false;
    }
  }

  await renderEngineAccess(accessResult);
}

// Every exam this account can open in the Test Engine: bought or granted by an admin.
async function renderEngineAccess({ data, error }) {
  const section = document.getElementById("engineAccessSection");
  const message = document.getElementById("engineAccessMessage");
  const list = document.getElementById("engineAccessList");
  list.replaceChildren();
  message.textContent = "";
  if (error) {
    section.hidden = false;
    message.textContent = "Your Test Engine access could not be loaded. Please try again later.";
    console.error("Dashboard engine access could not be loaded:", error);
    return;
  }

  // Revoked rows end at their start time. Keep the longest access for each exam.
  const latest = new Map();
  (data || []).forEach((entry) => {
    const ends = new Date(entry.expires_at);
    if (!entry.exam_id || ends <= new Date(entry.starts_at)) return;
    const current = latest.get(entry.exam_id);
    if (!current || ends > new Date(current.expires_at)) latest.set(entry.exam_id, entry);
  });
  section.hidden = !latest.size;
  if (!latest.size) return;

  const { data: exams, error: examsError } = await supabaseClient
    .from("exams")
    .select("id,name,exam_code")
    .in("id", [...latest.keys()]);
  if (examsError) console.error("Dashboard exam details could not be loaded:", examsError);
  const examsById = new Map((exams || []).map((exam) => [exam.id, exam]));

  const now = Date.now();
  [...latest.values()]
    .sort((left, right) => new Date(right.expires_at) - new Date(left.expires_at))
    .forEach((entry) => {
      const exam = examsById.get(entry.exam_id);
      const daysLeft = Math.ceil((new Date(entry.expires_at) - now) / 86400000);
      const active = daysLeft > 0;

      const row = document.createElement("div");
      row.className = "account-access-row";
      const details = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = [exam?.exam_code, exam?.name || entry.exam_id].filter(Boolean).join(": ");
      const status = document.createElement("div");
      status.className = "account-status";
      status.textContent = active
        ? `Access until ${formatAccountDate(entry.expires_at)} (${daysLeft} ${daysLeft === 1 ? "day" : "days"} left)`
        : `Access expired on ${formatAccountDate(entry.expires_at)}`;
      details.append(name, status);
      row.append(details);

      if (active) {
        const start = document.createElement("a");
        start.className = "btn btn-orange btn-sm";
        start.href = `/engine/${encodeURIComponent(entry.exam_id)}`;
        start.target = "_blank";
        // "opener" carries a session-only login (Remember me off) into the new tab.
        start.rel = "opener";
        start.textContent = "Start Test Engine";
        row.append(start);
      }
      list.append(row);
    });
}

async function initDashboard() {
  const loadingMessage = document.getElementById("dashboardLoading");
  const content = document.getElementById("dashboardContent");
  const message = document.getElementById("dashboardMessage");
  const retryButton = document.getElementById("retrySession");
  const refreshButton = document.getElementById("refreshDashboard");
  const editProfileButton = document.getElementById("editProfileButton");
  const profileForm = document.getElementById("profileEditForm");
  const profileFeedback = document.getElementById("profileFeedback");
  const passwordForm = document.getElementById("passwordForm");
  const passwordFeedback = document.getElementById("passwordFeedback");
  let currentUser = null;

  const renderProfile = (user) => {
    const fullName = [
      user.user_metadata?.full_name,
      user.user_metadata?.display_name,
      user.email?.split("@")[0],
    ].find((value) => typeof value === "string" && value.trim())?.trim() || "Customer";
    const phone =
      typeof user.user_metadata?.phone === "string"
        ? user.user_metadata.phone
        : "";
    document.getElementById("profileName").textContent = fullName;
    document.getElementById("profileEmail").textContent = user.email || "";
    document.getElementById("profileInitial").textContent = fullName.trim().charAt(0).toUpperCase() || "E";
    document.getElementById("profileFullName").textContent = fullName;
    document.getElementById("profileEmailInfo").textContent = user.email || "";
    document.getElementById("profilePhone").textContent = phone || "Not provided";
    document.getElementById("profileCreated").textContent = formatAccountDate(user.created_at);
    document.getElementById("editFullName").value = fullName;
    document.getElementById("editEmail").value = user.email || "";
    document.getElementById("editPhone").value = phone;
    document.getElementById("emailVerificationStatus").textContent =
      user.email_confirmed_at || user.confirmed_at
        ? "Verified"
        : "Not verified";
  };

  const loadUser = async () => {
    retryButton.hidden = true;
    showMessage(message, "", "error");
    loadingMessage.hidden = false;
    content.hidden = true;

    try {
      const user = await getAuthenticatedUser();
      if (!user) {
        window.location.replace("../login/");
        return;
      }

      currentUser = user;
      renderProfile(user);
      loadingMessage.hidden = true;
      content.hidden = false;
      await loadDashboardRecords(user);
    } catch (error) {
      console.error("Dashboard profile could not be loaded:", error);
      loadingMessage.hidden = true;
      showMessage(
        message,
        "We couldn't verify your session. Check your connection and try again.",
        "error",
      );
      retryButton.hidden = false;
    }
  };

  retryButton.addEventListener("click", loadUser);
  refreshButton.addEventListener("click", async () => {
    setLoading(refreshButton, true, "Refreshing...");
    try {
      await loadUser();
    } finally {
      setLoading(refreshButton, false);
    }
  });
  document.getElementById("logoutButton").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    showMessage(message, "", "error");
    setLoading(button, true, "Signing out...");

    try {
      await signOut();
      window.location.replace("../login/");
    } catch (error) {
      console.error("Dashboard sign out failed:", error);
      showMessage(message, "Sign out failed. Please try again.", "error");
      setLoading(button, false);
    }
  });

  editProfileButton.addEventListener("click", () => {
    showMessage(message, "", "error");
    showMessage(profileFeedback, "", "error");
    profileForm.hidden = false;
    document.getElementById("editFullName").focus();
  });
  document.getElementById("cancelProfileEdit").addEventListener("click", () => {
    profileForm.hidden = true;
    showMessage(profileFeedback, "", "error");
  });
  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage(profileFeedback, "", "error");
    const fullName = document.getElementById("editFullName").value.trim();
    if (!fullName) {
      showMessage(profileFeedback, "Full name is required.", "error");
      document.getElementById("editFullName").focus();
      return;
    }

    const button = document.getElementById("saveProfileButton");
    setLoading(button, true, "Saving...");
    try {
      const phone = document.getElementById("editPhone").value.trim();
      const { data, error } = await supabaseClient.auth.updateUser({
        data: { ...currentUser.user_metadata, full_name: fullName, phone },
      });
      if (error) throw error;
      currentUser = data.user;
      renderProfile(currentUser);
      profileForm.hidden = true;
      showMessage(message, "Profile updated successfully.", "success");
    } catch (error) {
      console.error("Dashboard profile update failed:", error);
      showMessage(profileFeedback, getAuthErrorMessage(error, "profile"), "error");
    } finally {
      setLoading(button, false);
    }
  });

  document.getElementById("changePasswordButton").addEventListener("click", () => {
    showMessage(passwordFeedback, "", "error");
    passwordForm.hidden = false;
    document.getElementById("currentPassword").focus();
  });
  document.getElementById("cancelPasswordChange").addEventListener("click", () => {
    passwordForm.reset();
    passwordForm.hidden = true;
    showMessage(passwordFeedback, "", "error");
  });
  passwordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage(passwordFeedback, "", "error");
    const currentPassword = document.getElementById("currentPassword").value;
    const newPassword = document.getElementById("newPassword").value;
    const confirmPassword = document.getElementById("confirmNewPassword").value;
    if (newPassword.length < 8) {
      showMessage(passwordFeedback, "Choose a password with at least 8 characters.", "error");
      document.getElementById("newPassword").focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      showMessage(passwordFeedback, "Passwords do not match.", "error");
      document.getElementById("confirmNewPassword").focus();
      return;
    }

    const button = document.getElementById("savePasswordButton");
    setLoading(button, true, "Verifying...");
    try {
      const { error: verifyError } = await supabaseClient.auth.signInWithPassword({
        email: currentUser.email,
        password: currentPassword,
      });
      if (verifyError) {
        if (verifyError.code === "invalid_credentials" || verifyError.message?.toLowerCase().includes("invalid login credentials")) {
          throw new Error("Current password is incorrect.");
        }
        throw verifyError;
      }

      setLoading(button, true, "Updating...");
      await updatePassword(newPassword);
      passwordForm.reset();
      passwordForm.hidden = true;
      showMessage(message, "Password updated successfully.", "success");
    } catch (error) {
      console.error("Dashboard password update failed:", error);
      showMessage(
        passwordFeedback,
        error.message === "Current password is incorrect."
          ? error.message
          : getAuthErrorMessage(error, "password"),
        "error",
      );
    } finally {
      setLoading(button, false);
    }
  });

  await loadUser();
}

initPasswordToggles();

if (page === "login") {
  initLogin();
} else if (page === "register") {
  initRegister();
} else if (page === "forgot-password") {
  initForgotPassword();
} else if (page === "dashboard") {
  initDashboard();
}

const footerYear = document.getElementById("currentYear");
if (footerYear) footerYear.textContent = new Date().getFullYear();

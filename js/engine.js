import { supabaseClient as sb } from "./supabase.js";

const EXAM_TIMER_SECONDS = 60 * 60;
const DEMO_LIMIT = 5;
const $ = (id) => document.getElementById(id);

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );

let exams = [];
let vendors = [];
let currentExam = null;
let hasAccess = false;
let questions = [];
let options = [];
let selectedMode = "practice";
let quizQuestions = [];
let quizIndex = 0;
let answers = {};
let checked = {};
let timerId = null;
let remainingSeconds = EXAM_TIMER_SECONDS;
let quizInProgress = false;
let questionsLoading = false;

function setStatus(message) {
  $("engineStatus").textContent = message || "";
}

function updateAttempts() {
  const container = $("engineAttempts");
  if (container) container.innerHTML = renderAttempts();
}

function imageList(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map((item) => String(item));
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter(Boolean).map((item) => String(item));
  } catch {}
  return value.split("|").map((item) => item.trim()).filter(Boolean);
}

async function resolveImage(value) {
  if (!value) return "";
  const raw = String(value).trim();
  if (/^(https?:|blob:|data:)/i.test(raw)) return raw;

  let path = raw.replace(/^\/+/, "");
  path = path.replace(/^storage\/v1\/object\/(?:public\/|sign\/)?/, "");
  if (path.startsWith("engine-images/")) {
    path = path.replace(/^engine-images\/+/, "");
    const { data, error } = await sb.storage
      .from("engine-images")
      .createSignedUrl(path, 3600);
    if (!error && data?.signedUrl) return data.signedUrl;
  }
  path = path.replace(/^question-images\/+/, "");

  if (path.startsWith("demo/") || path.startsWith("questions/")) {
    const { data, error } = await sb.storage
      .from("question-images")
      .createSignedUrl(path, 3600);
    if (!error && data?.signedUrl) return data.signedUrl;
  }

  const { data } = sb.storage.from("question-images").getPublicUrl(path);
  return data.publicUrl;
}

async function imageMarkup(values) {
  const images = imageList(values);
  if (!images.length) return "";
  const links = [];
  for (const value of images) {
    const url = await resolveImage(value);
    if (!url) continue;
    links.push(`<a href="${esc(url)}" target="_blank" rel="noopener"><img src="${esc(url)}" alt="Question image" /></a>`);
  }
  return links.length ? `<div class="engine-images">${links.join("")}</div>` : "";
}

// Clean address /engine/<exam id>, or the older /engine/?exam=<exam id> links.
function requestedExamId() {
  const param = new URLSearchParams(window.location.search);
  const match = window.location.pathname.match(/^\/engine\/([^/]+)\/?$/);
  if (match && match[1] !== "index.html") {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return "";
    }
  }
  return param.get("exam") || param.get("examId") || "";
}

// The demo buttons leave a note for the tab they open, so "demo" is not needed in the address.
// The tab keeps it for reloads.
function openedAsDemo(examId) {
  const key = "examsTurboEngineDemo";
  const param = new URLSearchParams(window.location.search);
  if (param.get("embed") === "1" || param.get("demo") === "1") {
    sessionStorage.setItem(key, examId);
  } else if (localStorage.getItem(key) === examId) {
    sessionStorage.setItem(key, examId);
  } else if (performance.getEntriesByType("navigation")[0]?.type !== "reload") {
    // Opened again in the same tab from another link, for example the dashboard.
    sessionStorage.removeItem(key);
  }
  localStorage.removeItem(key);
  return sessionStorage.getItem(key) === examId;
}

async function loadCatalog() {
  async function fetchAll(makeQuery) {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await makeQuery().range(from, from + 999);
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < 1000) return all;
    }
  }

  const [vendorResult, examResult] = await Promise.all([
    fetchAll(() => sb.from("vendors").select("id,name").order("name").order("id")).then((data) => ({ data })),
    fetchAll(() =>
      sb
        .from("exams")
        .select("id,slug,name,exam_code,vendor_id,cover_image,question_count,simulator_price,bundle_price,engine_enabled")
        .eq("is_published", true)
        .eq("engine_enabled", true)
        .order("name")
        .order("id"),
    ).then((data) => ({ data })),
  ]);
  vendors = vendorResult.data || [];
  exams = (examResult.data || []).filter((exam) => exam.engine_enabled === true);

  const picker = $("engineExamPicker");
  picker.replaceChildren(new Option("Choose an exam", ""));
  exams.forEach((exam) => {
    const label = [exam.exam_code, exam.name].filter(Boolean).join(": ");
    picker.append(new Option(label, exam.id));
  });

  const requested = requestedExamId();
  let requestedExam = null;
  if (requested) {
    const byId = await sb
      .from("exams")
      .select("id,slug,engine_enabled")
      .eq("id", requested)
      .eq("is_published", true)
      .maybeSingle();
    requestedExam = byId.data
      ? byId
      : await sb
          .from("exams")
          .select("id,slug,engine_enabled")
          .eq("slug", requested)
          .eq("is_published", true)
          .maybeSingle();
  }
  if (requested && (!requestedExam || requestedExam.error || requestedExam.data?.engine_enabled !== true)) {
    setStatus("Test Engine is not available for this exam.");
    $("engineSetup").hidden = true;
    $("engineQuiz").hidden = true;
    $("engineResult").hidden = true;
    $("engineExamName").textContent = "Test Engine unavailable";
    $("engineQuestionCount").textContent = "";
  }
  const selected = requested && exams.find((exam) =>
    exam.id === requested || exam.slug === requested)
    ? exams.find((exam) => exam.id === requested || exam.slug === requested).id
    : "";
  if (selected) {
    picker.value = selected;
    $("enginePicker").hidden = true;
    await selectExam(selected);
  } else {
    picker.disabled = false;
  }
}

async function selectExam(examId) {
  currentExam = exams.find((exam) => exam.id === examId) || null;
  updateAttempts();
  if (!currentExam) {
    setStatus("Test Engine is not available for this exam.");
    $("engineSetup").hidden = true;
    $("engineQuiz").hidden = true;
    $("engineResult").hidden = true;
    $("engineExamName").textContent = "Test Engine unavailable";
    $("engineQuestionCount").textContent = "";
    $("enginePicker").hidden = false;
    return;
  }

  const vendor = vendors.find((item) => item.id === currentExam.vendor_id);
  $("engineVendor").textContent = vendor?.name || "ExamsTurbo";
  $("engineExamName").textContent = currentExam.name;
  $("engineExamCode").textContent = currentExam.exam_code || "Exam";
  $("engineQuestionCount").textContent = currentExam.question_count || "Practice questions";
  $("engineCover").src = currentCoverUrl(currentExam.cover_image);
  $("engineCover").alt = `${currentExam.exam_code || currentExam.name} cover`;
  const simulatorPrice = currentExam.simulator_price === null || currentExam.simulator_price === undefined || currentExam.simulator_price === ""
    ? Number(window.TEST_ENGINE_CONFIG?.ENGINE_PRICE || 60)
    : Number(currentExam.simulator_price);
  const bundlePrice = currentExam.bundle_price === null || currentExam.bundle_price === undefined || currentExam.bundle_price === ""
    ? Number(window.TEST_ENGINE_CONFIG?.BUNDLE_PRICE || 65)
    : Number(currentExam.bundle_price);
  $("enginePriceSummary").textContent =
    `Simulator: $${simulatorPrice.toFixed(2)} · Bundle: $${bundlePrice.toFixed(2)} · 3 months`;
  const params = new URLSearchParams(window.location.search);
  const embedded = params.get("embed") === "1";
  $("engineExit").href = embedded
    ? window.location.href
    : `/vendors/?vendor=${encodeURIComponent(currentExam.vendor_id)}#vendors`;
  if (embedded) {
    $("engineExit").addEventListener("click", (event) => {
      event.preventDefault();
      window.parent.postMessage(
        { type: "examsTurboCloseEngine" },
        window.location.origin,
      );
    });
  }

  const forceDemo = openedAsDemo(examId);
  if (!embedded) {
    window.history.replaceState(
      null,
      "",
      `/engine/${encodeURIComponent(examId)}${window.location.hash}`,
    );
  }
  if (forceDemo) {
    hasAccess = false;
  } else {
    try {
      const { data, error } = await sb.rpc("engine_has_access", { p_exam_id: examId });
      if (error) throw error;
      hasAccess = data === true;
    } catch (error) {
      hasAccess = false;
      setStatus(`Access could not be verified: ${error.message}`);
    }
  }

  $("engineAccessStatus").textContent = "";
  if (hasAccess) {
    const { data: sessionData } = await sb.auth.getSession();
    const userId = sessionData?.session?.user?.id;
    if (userId) {
      const { data: accessRows } = await sb
        .from("engine_access")
        .select("expires_at")
        .eq("user_id", userId)
        .eq("exam_id", examId)
        .gt("expires_at", new Date().toISOString())
        .order("expires_at", { ascending: false })
        .limit(1);
      const expiresAt = accessRows?.[0]?.expires_at;
      if (expiresAt) {
        $("engineAccessStatus").textContent =
          `Full access expires ${new Date(expiresAt).toLocaleString()}.`;
      }
    }
  }

  questionsLoading = true;
  try {
    await loadQuestions();
  } finally {
    questionsLoading = false;
  }
}

function currentCoverUrl(value) {
  if (!value) return "/assets/exam-covers/aace-psp.jpeg";
  if (/^https?:/i.test(value) || value.startsWith("/")) return value;
  return `/${value.replace(/^\/+/, "")}`;
}

async function loadQuestions() {
  if (!currentExam) return;
  setStatus("");
  $("engineStatus").innerHTML = '<span class="sk sk-line" style="width:45%"></span>';
  let query = sb
    .from("engine_questions")
    .select("id,type,question_text,explanation,question_images,explanation_images,text_after_images,topic_id,is_demo,is_active,created_at,engine_topics(name)")
    .eq("exam_id", currentExam.id)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .order("id");

  if (!hasAccess) query = query.eq("is_demo", true).limit(DEMO_LIMIT);

  const { data, error } = await query;
  if (error) {
    setStatus(`Questions could not be loaded: ${error.message}`);
    questions = [];
    return;
  }

  questions = data || [];
  if (!hasAccess) questions = questions.slice(0, DEMO_LIMIT);

  const ids = questions.map((question) => question.id);
  options = [];
  if (ids.length) {
    // The database returns at most 1000 rows per request, so load the answers in
    // small groups of questions. One large request would drop the later options.
    const loadGroup = async (groupIds) => {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const { data: optionData, error: optionError } = await sb
          .from("engine_options")
          .select("id,question_id,option_text,is_correct,sort_order")
          .in("question_id", groupIds)
          .order("sort_order")
          .order("id")
          .range(from, from + 999);
        if (optionError) throw optionError;
        rows.push(...(optionData || []));
        if (!optionData || optionData.length < 1000) return rows;
      }
    };
    const groups = [];
    for (let start = 0; start < ids.length; start += 100) {
      groups.push(loadGroup(ids.slice(start, start + 100)));
    }
    try {
      options = (await Promise.all(groups)).flat();
    } catch (optionError) {
      questions = [];
      setStatus(`Answers could not be loaded: ${optionError.message}`);
      return;
    }
  }

  const count = hasAccess ? questions.length : Math.min(questions.length, DEMO_LIMIT);
  $("engineTo").value = String(Math.max(1, count));
  $("engineTo").max = String(Math.max(1, count));
  $("engineStatus").textContent = hasAccess
    ? `${count} questions available.`
    : count
      ? `${count} demo questions available.`
      : "No demo questions added yet";
}

function limitedQuestions() {
  const total = questions.length;
  let from = Number($("engineFrom").value) || 1;
  let to = Number($("engineTo").value) || total;
  from = Math.max(1, from);
  to = Math.min(total, Math.max(from, to));
  return questions.slice(from - 1, to);
}

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[randomIndex]] = [copy[randomIndex], copy[index]];
  }
  return copy;
}

function optionsFor(questionId) {
  return options
    .filter((option) => option.question_id === questionId)
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
}

// Number of answers the question text asks for, e.g. "(Select Three.)" -> 3.
// Returns 0 when the text gives no number.
function requiredSelections(question) {
  const words = { two: 2, three: 3, four: 4, five: 5, six: 6 };
  const text = `${question.question_text || ""} ${question.text_after_images || ""}`;
  const number = "(two|three|four|five|six|[2-6])\\b(?![-.]\\w)";
  const match =
    text.match(new RegExp(`\\b(?:select|choose|pick)\\s+(?:(?:any|the|only|exactly|best)\\s+)*${number}`, "i")) ||
    text.match(new RegExp(`\\bwhich\\s+(?:of\\s+the\\s+following\\s+)?${number}`, "i"));
  if (!match) return 0;
  return words[match[1].toLowerCase()] || Number(match[1]);
}

function stopTimer() {
  if (timerId) window.clearInterval(timerId);
  timerId = null;
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function startTimer() {
  remainingSeconds = Number($("engineTimeLimit").value || 60) * 60;
  $("engineTimer").hidden = false;
  $("engineTimer").querySelector("span").textContent = formatTime(remainingSeconds);
  stopTimer();
  timerId = window.setInterval(() => {
    remainingSeconds -= 1;
    $("engineTimer").querySelector("span").textContent = formatTime(Math.max(0, remainingSeconds));
    if (remainingSeconds <= 0) {
      stopTimer();
      showResults(true);
    }
  }, 1000);
}

function startQuiz() {
  if (!currentExam) return setStatus("Choose an exam first.");
  if (questionsLoading) return;
  if (!questions.length) return setStatus("No demo questions added yet");

  let selected = selectedMode === "exam"
    ? [...questions]
    : limitedQuestions();
  if (!selected.length) return setStatus("No questions match the selected range.");
  if (selectedMode === "exam") selected = shuffle(selected);

  quizQuestions = selected;
  quizIndex = 0;
  answers = {};
  checked = {};
  quizInProgress = true;
  $("engineSetup").hidden = true;
  $("engineResult").hidden = true;
  $("engineQuiz").hidden = false;
  $("engineQuizMode").textContent = selectedMode.toUpperCase();
  $("engineQuizTitle").textContent = selectedMode === "rapid"
    ? "Rapid Review"
    : selectedMode === "practice"
      ? "Practice Question"
      : "Exam Question";
  $("engineTimer").hidden = selectedMode !== "exam";
  if (selectedMode === "exam") startTimer();
  requestFullscreen();
  renderQuestion();
}

async function renderQuestion() {
  const question = quizQuestions[quizIndex];
  if (!question) return showResults(false);

  const progress = ((quizIndex + 1) / quizQuestions.length) * 100;
  $("engineProgress").innerHTML = `<span style="width:${progress}%"></span>`;
  const questionOptions = optionsFor(question.id);
  const topic = question.engine_topics?.name ? esc(question.engine_topics.name) : "Question";
  const selectedAnswers = answers[question.id] || [];

  let optionsHtml = "";
  if (question.type === "self_check") {
    optionsHtml = `<div class="engine-explanation">This is a self-check question. Review the explanation and mark it complete when ready.</div>`;
  } else {
    const multiple = question.type === "multiple";
    const instruction = multiple
      ? (requiredSelections(question) ? `Select ${requiredSelections(question)} answers` : "Select all that apply")
      : "Select one answer";
    optionsHtml = `<div class="engine-option-instruction">${instruction}</div><div class="engine-options-list" role="${multiple ? "group" : "radiogroup"}" aria-label="${instruction}">${questionOptions.map((option, optionIndex) => {
      const selected = selectedAnswers.includes(option.id);
      let state = selected ? " selected" : "";
      if ((selectedMode === "practice" && checked[question.id]) || selectedMode === "rapid" || selectedMode === "exam" && checked[question.id]) {
        if (option.is_correct) state += " correct";
        else if (selected) state += " wrong";
      }
      const locked = (selectedMode === "practice" && checked[question.id]) ||
        (selectedMode === "exam" && checked[question.id]);
      return `<button type="button" class="engine-option${state}" data-option-id="${esc(option.id)}" data-letter="${String.fromCharCode(65 + optionIndex)}" ${locked ? "disabled" : ""} aria-pressed="${selected}">
        <span class="engine-option-letter">${String.fromCharCode(65 + optionIndex)}</span>
        <span>${esc(option.option_text)}</span>
      </button>`;
    }).join("")}</div>`;
  }

  const questionImages = await imageMarkup(question.question_images);
  const explanationImages = await imageMarkup(question.explanation_images);
  const textAfter = question.text_after_images ? `<p>${esc(question.text_after_images)}</p>` : "";
  let explanation = "";
  if (selectedMode === "rapid" || (selectedMode === "practice" && checked[question.id]) || (selectedMode === "exam" && checked[question.id])) {
    if (question.explanation) explanation += `<div>${esc(question.explanation)}</div>`;
    if (explanationImages) explanation += explanationImages;
  }

  $("engineQuestionCard").innerHTML = `
    <div class="engine-question-topic">${topic} · ${quizIndex + 1} of ${quizQuestions.length}</div>
    <div class="engine-question-text">${esc(question.question_text || "(Image question)")}</div>
    ${questionImages}
    ${textAfter}
    ${optionsHtml}
    ${explanation ? `<div class="engine-explanation">${explanation}</div>` : ""}
  `;

  $("engineQuestionCard").addEventListener("keydown", (event) => {
    const index = event.key.toUpperCase().charCodeAt(0) - 65;
    if (index >= 0 && index < questionOptions.length) {
      event.preventDefault();
      $("engineQuestionCard")
        .querySelector(`[data-letter="${event.key.toUpperCase()}"]`)
        ?.click();
    }
  });

  $("engineQuestionCard").querySelectorAll("[data-option-id]").forEach((button) => {
    button.addEventListener("click", () => {
      const optionId = button.dataset.optionId;
      if (question.type === "multiple") {
        const current = answers[question.id] || [];
        const limit = requiredSelections(question);
        if (limit && !current.includes(optionId) && current.length >= limit) {
          setStatus(`You can select only ${limit} answers. Unselect one to change your choice.`);
          return;
        }
        setStatus("");
        answers[question.id] = current.includes(optionId)
          ? current.filter((id) => id !== optionId)
          : [...current, optionId];
      } else {
        answers[question.id] = [optionId];
      }
      renderQuestion();
    });
  });

  renderQuizActions(question);
}

function renderQuizActions(question) {
  const actions = $("engineQuizActions");
  actions.replaceChildren();

  if (selectedMode === "practice") {
    const check = elButton("Check Answer", "btn engine-start");
    check.disabled = Boolean(checked[question.id]);
    check.addEventListener("click", () => {
      if (question.type === "self_check") checked[question.id] = true;
      else if (!answers[question.id]?.length) return setStatus("Choose at least one answer.");
      else checked[question.id] = true;
      setStatus("");
      renderQuestion();
    });
    actions.append(check);
  }

  const previous = elButton("Previous", "btn engine-access");
  previous.disabled = quizIndex === 0;
  previous.addEventListener("click", () => {
    if (quizIndex > 0) {
      setStatus("");
      quizIndex -= 1;
      renderQuestion();
    }
  });
  actions.append(previous);

  const next = elButton(quizIndex === quizQuestions.length - 1 ? "Finish" : "Next", "btn engine-start");
  next.addEventListener("click", () => {
    setStatus("");
    nextQuestion(question);
  });
  actions.append(next);
}

function elButton(text, className) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = text;
  return button;
}

function nextQuestion(question) {
  if (selectedMode === "exam") checked[question.id] = true;
  if (quizIndex >= quizQuestions.length - 1) showResults(false);
  else {
    quizIndex += 1;
    renderQuestion();
  }
}

function isCorrect(question) {
  if (question.type === "self_check") return true;
  const correct = optionsFor(question.id).filter((option) => option.is_correct).map((option) => option.id);
  const selected = answers[question.id] || [];
  if (correct.length !== selected.length) return false;
  return correct.every((id) => selected.includes(id));
}

function showResults(autoSubmitted) {
  stopTimer();
  quizInProgress = false;
  $("engineQuiz").hidden = true;
  $("engineResult").hidden = false;

  let correctCount = 0;
  quizQuestions.forEach((question) => {
    if (isCorrect(question)) correctCount += 1;
  });
  const score = quizQuestions.length ? Math.round((correctCount / quizQuestions.length) * 100) : 0;
  const passing = Math.max(1, Math.min(100, Number($("enginePassing").value) || 70));
  const passed = score >= passing;
  const unansweredCount = quizQuestions.filter(
    (question) =>
      question.type !== "self_check" && !(answers[question.id] || []).length,
  ).length;
  const incorrectCount = quizQuestions.length - correctCount - unansweredCount;

  $("engineResultSummary").innerHTML = `
    <div class="engine-kicker">${autoSubmitted ? "TIME EXPIRED · " : ""}QUIZ RESULT</div>
    <div class="engine-result-score">${score}%</div>
    <div class="engine-result-correct">${correctCount} of ${quizQuestions.length} correct</div>
    <div class="engine-result-status ${passed ? "passed" : "failed"}">
      <i class="fa-solid ${passed ? "fa-circle-check" : "fa-circle-xmark"}" aria-hidden="true"></i>
      ${passed ? "Passed" : "Not passed"}
    </div>
    <div class="engine-result-progress" role="img" aria-label="Score ${score}%. Pass mark ${passing}%">
      <div class="engine-result-progress-track">
        <span class="engine-result-progress-score" style="width:${score}%"></span>
        <span class="engine-result-pass-mark" style="left:${passing}%"></span>
      </div>
      <div class="engine-result-progress-labels">
        <span>0%</span>
        <span>Pass mark ${passing}%</span>
        <span>100%</span>
      </div>
    </div>
    <div class="engine-result-counts">
      <span><strong>${correctCount}</strong> Correct</span>
      <span><strong>${incorrectCount}</strong> Incorrect</span>
      <span><strong>${unansweredCount}</strong> Unanswered</span>
    </div>
  `;

  renderReview();
  saveAttempt(score, passed);
  updateAttempts();
}

function saveAttempt(score, passed) {
  if (!currentExam) return;
  const key = `examsTurboAttempts:${currentExam.id}`;
  let attempts = [];
  try {
    attempts = JSON.parse(localStorage.getItem(key) || "[]");
  } catch {}
  attempts.unshift({
    date: new Date().toISOString(),
    mode: selectedMode,
    score,
    passed,
  });
  localStorage.setItem(key, JSON.stringify(attempts.slice(0, 5)));
}

function renderAttempts() {
  if (!currentExam) return "";
  let attempts = [];
  try {
    attempts = JSON.parse(
      localStorage.getItem(`examsTurboAttempts:${currentExam.id}`) || "[]",
    );
  } catch {}
  if (!attempts.length) return "";
  return `<section class="engine-attempts">
    <h3>Last 5 Attempts</h3>
    ${attempts.slice(0, 5).map((attempt) =>
      `<div><span>${new Date(attempt.date).toLocaleDateString()}</span><strong>${attempt.mode}</strong><span>${attempt.score}% · ${attempt.passed ? "Passed" : "Not passed"}</span></div>`
    ).join("")}
  </section>`;
}

async function renderReview() {
  const container = $("engineReview");
  container.replaceChildren();
  for (let index = 0; index < quizQuestions.length; index++) {
    const question = quizQuestions[index];
    const correct = isCorrect(question);
    const selectedIds = answers[question.id] || [];
    const unanswered = question.type !== "self_check" && !selectedIds.length;
    const questionOptions = optionsFor(question.id);
    const questionImages = await imageMarkup(question.question_images);
    const explanationImages = await imageMarkup(question.explanation_images);
    const status = unanswered ? "Not answered" : correct ? "Correct" : "Incorrect";
    const statusClass = unanswered ? "unanswered" : correct ? "correct" : "incorrect";
    const statusIcon = unanswered ? "fa-minus" : correct ? "fa-check" : "fa-xmark";
    let optionsHtml = "";
    if (question.type === "self_check") {
      optionsHtml = `<div class="engine-review-self-check">Self-check question — review the explanation below.</div>`;
    } else {
      optionsHtml = `<div class="engine-review-options">${questionOptions.map((option, optionIndex) => {
        const selected = selectedIds.includes(option.id);
        const optionCorrect = Boolean(option.is_correct);
        let state = "neutral";
        let label = "";
        let icon = "";
        if (optionCorrect) {
          state = "correct";
          label = "Correct answer";
          icon = "fa-check";
        }
        if (selected && optionCorrect) {
          label = "Your answer - Correct";
        } else if (selected) {
          state = "wrong";
          label = "Your answer";
          icon = "fa-xmark";
        }
        return `<div class="engine-review-option ${state}">
          <span class="engine-review-letter">${String.fromCharCode(65 + optionIndex)}</span>
          <span class="engine-review-option-text">${esc(option.option_text)}</span>
          ${label ? `<span class="engine-review-option-label"><i class="fa-solid ${icon}" aria-hidden="true"></i>${label}</span>` : ""}
        </div>`;
      }).join("")}</div>`;
    }
    const item = elReview("div", "engine-review-item");
    item.innerHTML = `
      <div class="engine-review-head">
        <div>
          <div class="engine-review-number">Question ${index + 1}</div>
          <h3>${esc(question.question_text || "(Image question)")}</h3>
        </div>
        <span class="engine-review-status ${statusClass}">
          <i class="fa-solid ${statusIcon}" aria-hidden="true"></i>${status}
        </span>
      </div>
      ${questionImages}
      ${question.text_after_images ? `<p>${esc(question.text_after_images)}</p>` : ""}
      ${optionsHtml}
      ${question.explanation || explanationImages
        ? `<section class="engine-review-explanation">
            <h4>Explanation</h4>
            ${question.explanation ? `<p>${esc(question.explanation)}</p>` : ""}
            ${explanationImages}
          </section>`
        : ""}
    `;
    container.append(item);
  }
}

function elReview(tag, className) {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

document.querySelectorAll(".engine-mode-card").forEach((button) => {
  button.addEventListener("click", () => {
    selectedMode = button.dataset.mode;
    document.querySelectorAll(".engine-mode-card").forEach((item) => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-checked", String(active));
    });
    const exam = selectedMode === "exam";
    $("engineFromLabel").hidden = exam;
    $("engineToLabel").hidden = exam;
    $("engineTimeLabel").hidden = !exam;
  });
});

function requestFullscreen() {
  const target = document.documentElement;
  if (document.fullscreenElement || !target.requestFullscreen) return;
  target.requestFullscreen().catch(() => {});
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else {
    requestFullscreen();
  }
}

function closeEngineTab() {
  if (quizInProgress && !window.confirm("A quiz is in progress. Close the simulator?")) {
    return;
  }
  window.close();
  window.setTimeout(() => {
    if (!window.closed) {
      const fallback =
        window.ExamRoutes?.localPagePath(currentExam) ||
        window.ExamRoutes?.pagePath(currentExam, vendors) ||
        document.referrer ||
        "/";
      window.location.replace(fallback);
    }
  }, 100);
}

// Browsers allow fullscreen only after a user action, so the first click or
// key press on the page opens it. After that the user can leave it freely.
function openFullscreenByDefault(event) {
  if (event.key === "Escape") return;
  if (event.target.closest?.("a, select, input, #engineExit, #engineFullscreen")) return;
  document.removeEventListener("click", openFullscreenByDefault, true);
  document.removeEventListener("keydown", openFullscreenByDefault, true);
  requestFullscreen();
}
document.addEventListener("click", openFullscreenByDefault, true);
document.addEventListener("keydown", openFullscreenByDefault, true);

$("engineFullscreen").addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", () => {
  // Once fullscreen was opened by any control, do not force it again.
  document.removeEventListener("click", openFullscreenByDefault, true);
  document.removeEventListener("keydown", openFullscreenByDefault, true);
});
$("engineExit").addEventListener("click", closeEngineTab);

$("engineExamPicker").addEventListener("change", () => selectExam($("engineExamPicker").value));
$("engineStart").addEventListener("click", startQuiz);
$("engineRestart").addEventListener("click", () => {
  stopTimer();
  $("engineResult").hidden = true;
  $("engineSetup").hidden = false;
});

window.addEventListener("beforeunload", stopTimer);

loadCatalog()
  .catch((error) => setStatus(`Engine could not load: ${error.message}`))
  .finally(() => {
    // No exam was opened (none requested, or an error): replace the placeholders.
    if ($("engineVendor").querySelector(".sk")) $("engineVendor").textContent = "ExamsTurbo";
    if ($("engineExamName").querySelector(".sk")) $("engineExamName").textContent = "Test Engine";
  });

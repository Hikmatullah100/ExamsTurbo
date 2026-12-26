import { supabaseClient as sb } from "./supabase.js";

const EXAM_TIMER_SECONDS = 90 * 60;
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
let selectedMode = "rapid";
let quizQuestions = [];
let quizIndex = 0;
let answers = {};
let checked = {};
let timerId = null;
let remainingSeconds = EXAM_TIMER_SECONDS;

function setStatus(message) {
  $("engineStatus").textContent = message || "";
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

  const param = new URLSearchParams(window.location.search);
  const requested = param.get("exam") || param.get("examId") || "";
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

  const forceDemo = params.get("embed") === "1" || params.get("demo") === "1";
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

  await loadQuestions();
}

function currentCoverUrl(value) {
  if (!value) return "/assets/exam-covers/aace-psp.jpeg";
  if (/^https?:/i.test(value) || value.startsWith("/")) return value;
  return `/${value.replace(/^\/+/, "")}`;
}

async function loadQuestions() {
  if (!currentExam) return;
  setStatus("Loading questions...");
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
    const { data: optionData, error: optionError } = await sb
      .from("engine_options")
      .select("id,question_id,option_text,is_correct,sort_order")
      .in("question_id", ids)
      .order("sort_order");
    if (optionError) {
      setStatus(`Answers could not be loaded: ${optionError.message}`);
      return;
    }
    options = optionData || [];
  }

  const count = hasAccess ? questions.length : Math.min(questions.length, DEMO_LIMIT);
  $("engineTo").value = String(Math.max(1, count));
  $("engineTo").max = String(Math.max(1, count));
  $("engineStatus").textContent = hasAccess
    ? `${count} questions available.`
    : `${count} demo questions available.`;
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
  remainingSeconds = EXAM_TIMER_SECONDS;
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
  if (!questions.length) return setStatus("No questions are available.");

  let selected = limitedQuestions();
  if (!selected.length) return setStatus("No questions match the selected range.");
  if (selectedMode === "exam") selected = shuffle(selected);

  quizQuestions = selected;
  quizIndex = 0;
  answers = {};
  checked = {};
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
    optionsHtml = `<div class="engine-options-list">${questionOptions.map((option) => {
      const selected = selectedAnswers.includes(option.id);
      let state = selected ? " selected" : "";
      if ((selectedMode === "practice" && checked[question.id]) || selectedMode === "rapid" || selectedMode === "exam" && checked[question.id]) {
        if (option.is_correct) state += " correct";
        else if (selected) state += " wrong";
      }
      const inputType = question.type === "multiple" ? "checkbox" : "radio";
      const locked = (selectedMode === "practice" && checked[question.id]) ||
        (selectedMode === "exam" && checked[question.id]);
      return `<label class="engine-option${state}">
        <input type="${inputType}" name="answer-${question.id}" value="${esc(option.id)}" ${selected ? "checked" : ""} ${locked ? "disabled" : ""} />
        <span>${esc(option.option_text)}</span>
      </label>`;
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

  $("engineQuestionCard").querySelectorAll("input").forEach((input) => {
    input.addEventListener("change", () => {
      if (question.type === "multiple") {
        answers[question.id] = [...$("engineQuestionCard").querySelectorAll("input:checked")].map((item) => item.value);
      } else {
        answers[question.id] = [input.value];
      }
      $("engineQuestionCard").querySelectorAll(".engine-option").forEach((label) => label.classList.remove("selected"));
      $("engineQuestionCard").querySelectorAll("input:checked").forEach((item) =>
        item.closest(".engine-option")?.classList.add("selected"));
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
      quizIndex -= 1;
      renderQuestion();
    }
  });
  actions.append(previous);

  const next = elButton(quizIndex === quizQuestions.length - 1 ? "Finish" : "Next", "btn engine-start");
  next.addEventListener("click", () => nextQuestion(question));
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
  });
});

$("engineExamPicker").addEventListener("change", () => selectExam($("engineExamPicker").value));
$("engineStart").addEventListener("click", startQuiz);
$("engineRestart").addEventListener("click", () => {
  stopTimer();
  $("engineResult").hidden = true;
  $("engineSetup").hidden = false;
});

window.addEventListener("beforeunload", stopTimer);

loadCatalog().catch((error) => setStatus(`Engine could not load: ${error.message}`));

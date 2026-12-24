// Admin: Test Engine ke questions (list, CSV import, demo/active toggle, delete).
// Asal security Supabase RLS se hoti hai; ye sirf admin UI hai.
import { supabaseClient as db } from "./supabase.js";

const DEMO_LIMIT = 5;
const LETTERS = ["a", "b", "c", "d", "e", "f"];
const TYPES = ["single", "multiple", "self_check"];
const COLUMNS = [
  "topic", "type", "question_text", ...LETTERS.map((l) => `option_${l}`),
  "correct", "explanation", "is_demo", "question_images", "text_after_images", "explanation_images",
];

/* ---------- CSV (quotes, commas aur multi-line cells supported) ---------- */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (quoted) throw new Error('A CSV quote (\") is not closed.');
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export function readQuestions(text) {
  const [header, ...body] = parseCsv(text);
  if (!header) throw new Error("CSV is empty.");
  const names = header.map((h) => h.trim().toLowerCase());
  const missing = ["topic", "type", "question_text"].filter((n) => !names.includes(n));
  if (missing.length) throw new Error(`These columns are missing: ${missing.join(", ")}`);

  const items = [];
  const errors = [];
  body.forEach((cells, index) => {
    if (cells.every((c) => !c.trim())) return;
    const get = (name) => (cells[names.indexOf(name)] ?? "").trim();
    const list = (name) => get(name).split("|").map((s) => s.trim()).filter(Boolean);
    const problems = [];

    const type = get("type").toLowerCase();
    const topic = get("topic");
    const question = get("question_text");
    const images = list("question_images");
    const explanationImages = list("explanation_images");
    const demo = get("is_demo").toLowerCase();
    const correct = get("correct").toUpperCase().split("|").map((s) => s.trim()).filter(Boolean);
    const options = LETTERS
      .map((l) => ({ letter: l.toUpperCase(), text: get(`option_${l}`) }))
      .filter((o) => o.text);

    if (!topic) problems.push("topic is empty");
    if (!TYPES.includes(type)) problems.push("invalid type (single, multiple, self_check)");
    if (!question && !images.length) problems.push("question_text or question_images is required");
    if (!["", "yes", "no", "true", "false", "1", "0"].includes(demo)) problems.push("enter yes or no for is_demo");

    if (type === "self_check") {
      if (options.length || correct.length) problems.push("leave options/correct empty for self_check");
      if (!get("explanation") && !explanationImages.length) problems.push("self_check requires an explanation");
    } else if (TYPES.includes(type)) {
      if (options.length < 2) problems.push("at least 2 options are required");
      if (new Set(correct).size !== correct.length) problems.push("correct contains repeated letters");
      if (correct.some((c) => !options.some((o) => o.letter === c))) problems.push("correct refers to an empty or invalid option");
      if (type === "single" && correct.length !== 1) problems.push("single requires exactly 1 correct answer");
      if (type === "multiple" && correct.length < 2) problems.push("multiple requires 2 or more correct answers (for example, A|C)");
    }

    if (problems.length) {
      // Row number = spreadsheet wali row (header row 1 hai)
      errors.push(`Row ${index + 2}: ${problems.join("; ")}`);
      return;
    }

    const record = { type, question_text: question, is_demo: ["yes", "true", "1"].includes(demo), is_active: true };
    if (images.length) record.question_images = images;
    if (explanationImages.length) record.explanation_images = explanationImages;
    if (get("explanation")) record.explanation = get("explanation");
    if (get("text_after_images")) record.text_after_images = get("text_after_images");

    items.push({
      topic,
      record,
      options: options.map((o, i) => ({ option_text: o.text, is_correct: correct.includes(o.letter), sort_order: i })),
    });
  });
  return { items, errors };
}

/* ---------- Data ---------- */
// Supabase ek request mein 1000 rows tak deta hai, is liye pages mein laate hain.
async function fetchAll(makeQuery) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await makeQuery().range(from, from + 999);
    if (error) throw error;
    all.push(...data);
    if (data.length < 1000) return all;
  }
}

const keyOf = (q) => JSON.stringify([q.question_text || "", q.question_images || []]);

/* ---------- UI ---------- */
const el = (tag, className = "", text = "") => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
};

export async function initQuestionsAdmin(root) {
  root.innerHTML = `
    <h2 class="h4 mb-3">Test Engine questions</h2>
    <div class="row g-2 mb-3">
      <div class="col-md-6">
        <label class="form-label" for="aqVendor">Vendor</label>
        <select class="form-select" id="aqVendor"><option value="">Select a vendor</option></select>
      </div>
      <div class="col-md-6">
        <label class="form-label" for="aqExam">Exam</label>
        <select class="form-select" id="aqExam" disabled><option value="">Select an exam</option></select>
      </div>
    </div>
    <div class="card mb-3"><div class="card-body">
      <h3 class="h6">Topics</h3>
      <div class="d-flex flex-wrap gap-2 mb-2">
        <input class="form-control" id="aqTopicName" placeholder="New topic name" style="max-width:280px" disabled>
        <button class="btn btn-sm btn-primary" type="button" id="aqTopicAdd" disabled>Add topic</button>
        <select class="form-select" id="aqTopicSelect" style="max-width:280px" disabled><option value="">Select topic</option></select>
        <button class="btn btn-sm btn-outline-secondary" type="button" id="aqTopicRename" disabled>Rename</button>
        <button class="btn btn-sm btn-outline-danger" type="button" id="aqTopicDelete" disabled>Delete</button>
      </div>
      <div class="small text-warning" id="aqTopicMessage" role="status"></div>
    </div></div>
    <div class="d-flex flex-wrap gap-2 mb-3">
      <button class="btn btn-sm btn-primary" type="button" id="aqAddQuestion" disabled>Add question</button>
      <input class="form-control" type="search" id="aqSearch" placeholder="Search questions or topics" aria-label="Search questions" style="max-width:320px">
    </div>
    <div class="card mb-3" id="aqFormCard" hidden><div class="card-body">
      <h3 class="h6" id="aqFormTitle">Add question</h3>
      <div class="row g-3">
        <div class="col-md-6">
          <label class="form-label" for="aqFormTopic">Topic</label>
          <select class="form-select" id="aqFormTopic"></select>
        </div>
        <div class="col-md-6">
          <label class="form-label" for="aqFormType">Type</label>
          <select class="form-select" id="aqFormType">
            <option value="single">single</option>
            <option value="multiple">multiple</option>
            <option value="self_check">self_check</option>
          </select>
        </div>
        <div class="col-12">
          <label class="form-label" for="aqFormText">Question text</label>
          <textarea class="form-control" id="aqFormText" rows="3"></textarea>
        </div>
        <div class="col-12" id="aqFormOptionsWrap">
          <div class="form-label">Options</div>
          <div id="aqFormOptions" class="row g-2"></div>
        </div>
        <div class="col-12">
          <label class="form-label" for="aqFormExplanation">Explanation</label>
          <textarea class="form-control" id="aqFormExplanation" rows="3"></textarea>
        </div>
        <div class="col-md-6">
          <label class="form-label" for="aqFormTextAfter">Text after images</label>
          <textarea class="form-control" id="aqFormTextAfter" rows="2"></textarea>
        </div>
        <div class="col-md-3 form-check mt-4 ms-2">
          <input class="form-check-input" type="checkbox" id="aqFormDemo">
          <label class="form-check-label" for="aqFormDemo">Demo question</label>
        </div>
        <div class="col-md-3 form-check mt-4">
          <input class="form-check-input" type="checkbox" id="aqFormActive" checked>
          <label class="form-check-label" for="aqFormActive">Active</label>
        </div>
      </div>
      <div class="row g-3 mt-1">
        <div class="col-md-6">
          <label class="form-label" for="aqQuestionImage">Question images</label>
          <input class="form-control" type="file" id="aqQuestionImage" accept="image/jpeg,image/png,image/webp" multiple>
          <div class="d-flex flex-wrap gap-2 mt-2" id="aqQuestionPreviews"></div>
        </div>
        <div class="col-md-6">
          <label class="form-label" for="aqExplanationImage">Explanation images</label>
          <input class="form-control" type="file" id="aqExplanationImage" accept="image/jpeg,image/png,image/webp" multiple>
          <div class="d-flex flex-wrap gap-2 mt-2" id="aqExplanationPreviews"></div>
        </div>
      </div>
      <div class="small text-warning mt-2" id="aqFormMessage" role="status"></div>
      <div class="d-flex gap-2 mt-3">
        <button class="btn btn-primary" type="button" id="aqFormSave">Save question</button>
        <button class="btn btn-outline-secondary" type="button" id="aqFormCancel">Cancel</button>
      </div>
    </div></div>
    <div class="card mb-3"><div class="card-body">
      <label class="form-label" for="aqFile">CSV file (UTF-8)</label>
      <input class="form-control mb-2" type="file" id="aqFile" accept=".csv" disabled>
      <button class="btn btn-sm btn-outline-secondary me-2" type="button" id="aqTemplate">Download template</button>
      <button class="btn btn-sm btn-primary" type="button" id="aqImport" disabled>Import</button>
      <div class="small mt-2" id="aqMessage" role="status" style="white-space:pre-line"></div>
    </div></div>
    <div class="small mb-2" id="aqCount"></div>
    <div id="aqList"></div>`;

  const $ = (id) => root.querySelector(`#${id}`);
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  let questions = [];
  let optionRows = [];
  let topics = [];
  let questionImages = [];
  let explanationImages = [];
  let editingQuestionId = null;
  let pending = [];
  let busy = false;

  const say = (text) => ($("aqMessage").textContent = text);

  function setBusy(value) {
    busy = value;
    $("aqExam").disabled = value;
    $("aqVendor").disabled = value;
    $("aqFile").disabled = value || !$("aqExam").value;
    $("aqImport").disabled = value || !pending.length;
  }

  function renderTopicOptions() {
    const enabled = Boolean($("aqExam").value);
    $("aqTopicSelect").replaceChildren(new Option("Select topic", ""));
    topics.forEach((topic) => $("aqTopicSelect").append(new Option(topic.name, topic.id)));
    $("aqFormTopic").replaceChildren(...topics.map((topic) => new Option(topic.name, topic.id)));
    $("aqTopicName").disabled = !enabled;
    $("aqTopicAdd").disabled = !enabled;
    $("aqTopicSelect").disabled = !enabled || !topics.length;
    $("aqTopicRename").disabled = !enabled || !$("aqTopicSelect").value;
    $("aqTopicDelete").disabled = !enabled || !$("aqTopicSelect").value;
  }

  async function imageUrl(value) {
    if (!value) return "";
    const raw = String(value).trim();
    if (/^(https?:|blob:|data:)/i.test(raw) && !/\/storage\/v1\/object\/(?:public|sign)\//.test(raw)) return raw;
    let path = raw.replace(/^\/+/, "");
    path = path.replace(/^storage\/v1\/object\/(?:public\/|sign\/)?/, "");
    if (path.startsWith("engine-images/")) {
      path = path.replace(/^engine-images\/+/, "");
      const { data, error } = await db.storage.from("engine-images").createSignedUrl(path, 3600);
      if (!error && data?.signedUrl) return data.signedUrl;
    }
    path = path.replace(/^question-images\/+/, "");
    path = path.replace(/^blog-covers\/+/, "");
    const { data, error } = await db.storage.from("question-images").createSignedUrl(path, 3600);
    if (!error && data?.signedUrl) return data.signedUrl;
    return raw;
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

  async function renderPreviews(containerId, urls, kind) {
    const container = $(containerId);
    container.replaceChildren();
    for (let index = 0; index < urls.length; index++) {
      const url = urls[index];
      const resolvedUrl = await imageUrl(url);
      const wrap = el("div", "border rounded p-1");
      wrap.style.width = "120px";
      const link = el("a", "d-block");
      link.href = resolvedUrl;
      link.target = "_blank";
      link.rel = "noopener";
      const image = el("img", "rounded");
      image.src = resolvedUrl;
      image.alt = kind === "question" ? "Question image" : "Explanation image";
      image.style.width = "108px";
      image.style.height = "108px";
      image.style.objectFit = "cover";
      link.append(image);
      const remove = el("button", "btn btn-sm btn-outline-danger w-100 mt-1", "Remove");
      remove.type = "button";
      remove.addEventListener("click", () => {
        if (kind === "question") questionImages.splice(index, 1);
        else explanationImages.splice(index, 1);
        renderPreviews(containerId, kind === "question" ? questionImages : explanationImages, kind);
      });
      wrap.append(link, remove);
      container.append(wrap);
    }
  }

  function renderOptions(values = []) {
    const wrap = $("aqFormOptions");
    wrap.replaceChildren();
    LETTERS.forEach((letter, index) => {
      const value = values[index] || {};
      const col = el("div", "col-md-6");
      col.innerHTML = `
        <div class="input-group">
          <span class="input-group-text">${letter.toUpperCase()}</span>
          <input class="form-control" id="aqOption${letter}" value="${esc(value.option_text || "")}" aria-label="Option ${letter.toUpperCase()}">
          <span class="input-group-text">
            <input class="form-check-input mt-0" type="checkbox" id="aqCorrect${letter}" ${value.is_correct ? "checked" : ""} aria-label="Mark option ${letter.toUpperCase()} correct">
          </span>
        </div>`;
      wrap.append(col);
    });
  }

  function updateFormType() {
    const selfCheck = $("aqFormType").value === "self_check";
    $("aqFormOptionsWrap").hidden = selfCheck;
  }

  function render() {
    const term = $("aqSearch").value.trim().toLowerCase();
    const matches = questions.filter((q) =>
      `${q.question_text || ""} ${q.engine_topics?.name || ""} ${q.explanation || ""}`.toLowerCase().includes(term));
    const demos = questions.filter((q) => q.is_demo).length;
    $("aqCount").textContent = $("aqExam").value
      ? `Total ${questions.length}, demo ${demos}/${DEMO_LIMIT}${matches.length > 100 ? ". Showing the first 100. Use search to filter." : ""}`
      : "";
    $("aqList").replaceChildren(...matches.slice(0, 100).map((q) => {
      const card = el("div", "card mb-2");
      const body = el("div", "card-body py-2");
      const meta = [q.engine_topics?.name, q.type, q.is_demo && "demo", !q.is_active && "inactive"]
        .filter(Boolean).join(", ");
      const actions = el("div", "d-flex gap-2 mt-2");
      for (const [action, label] of [
        ["demo", q.is_demo ? "Remove from demo" : "Make demo"],
        ["active", q.is_active ? "Deactivate" : "Activate"],
        ["edit", "Edit"],
        ["delete", "Delete"],
      ]) {
        const button = el("button", `btn btn-sm btn-outline-${action === "delete" ? "danger" : "secondary"}`, label);
        button.type = "button";
        button.dataset.action = action;
        button.dataset.id = q.id;
        actions.append(button);
      }
      const text = el("div", "", q.question_text || "(image only)");
      body.append(el("div", "small text-secondary", meta), text, actions);
      card.append(body);
      return card;
    }));
  }

  async function loadTopics() {
    const examId = $("aqExam").value;
    topics = [];
    renderTopicOptions();
    if (!examId) return;
    topics = await fetchAll(() =>
      db.from("engine_topics").select("id,name").eq("exam_id", examId).order("name").order("id"));
    renderTopicOptions();
  }

  async function loadQuestions() {
    const examId = $("aqExam").value;
    questions = [];
    optionRows = [];
    render();
    if (!examId) return;
    const data = await fetchAll(() =>
      db.from("engine_questions")
        .select("id,type,question_text,explanation,question_images,explanation_images,text_after_images,topic_id,is_demo,is_active,engine_topics(name)")
        .eq("exam_id", examId)
        .order("created_at", { ascending: false })
        .order("id"));
    if ($("aqExam").value !== examId) return;
    questions = data;
    if (questions.length) {
      optionRows = await fetchAll(() =>
        db.from("engine_options")
          .select("id,question_id,option_text,is_correct,sort_order")
          .in("question_id", questions.map((q) => q.id))
          .order("sort_order"));
    }
    render();
  }

  async function resetExamData() {
    pending = [];
    $("aqFile").value = "";
    $("aqFormCard").hidden = true;
    editingQuestionId = null;
    await Promise.all([loadTopics(), loadQuestions()]);
  }

  function resetFile() {
    pending = [];
    $("aqFile").value = "";
    setBusy(false);
  }

  async function addQuestion(examId, topicId, item) {
    const { data, error } = await db.from("engine_questions")
      .insert({ ...item.record, exam_id: examId, topic_id: topicId })
      .select("id").single();
    if (error) throw error;
    if (!item.options.length) return;
    const { error: optionError } = await db.from("engine_options")
      .insert(item.options.map((o) => ({ ...o, question_id: data.id })));
    if (optionError) {
      await db.from("engine_questions").delete().eq("id", data.id);
      throw optionError;
    }
  }

  async function importPending() {
    const examId = $("aqExam").value;
    if (busy || !examId || !pending.length) return;
    setBusy(true);
    let added = 0;
    let skipped = 0;
    let result = "";
    try {
      await loadQuestions();
      const seen = new Set(questions.map(keyOf));
      const fresh = pending.filter((item) => {
        const key = keyOf(item.record);
        if (seen.has(key)) { skipped++; return false; }
        seen.add(key);
        return true;
      });
      const demos = questions.filter((q) => q.is_demo).length + fresh.filter((i) => i.record.is_demo).length;
      if (demos > DEMO_LIMIT) throw new Error(`This would create ${demos} demos; the limit is ${DEMO_LIMIT}.`);

      const names = [...new Set(fresh.map((i) => i.topic))];
      const topicIds = new Map();
      if (names.length) {
        const { error } = await db.from("engine_topics").upsert(
          names.map((name) => ({ exam_id: examId, name })),
          { onConflict: "exam_id,name", ignoreDuplicates: true });
        if (error) throw error;
        await loadTopics();
        topics.forEach((topic) => topicIds.set(topic.name, topic.id));
      }
      for (const item of fresh) {
        await addQuestion(examId, topicIds.get(item.topic), item);
        added++;
        say(`Importing: ${added}/${fresh.length}`);
      }
      result = `${added} questions added, ${skipped} duplicates skipped.`;
    } catch (error) {
      result = `Import stopped (${added} added): ${error.message}\nPreviously added questions will be skipped if you import again.`;
    }
    resetFile();
    say(result);
    await resetExamData();
  }

  function openForm(question = null) {
    editingQuestionId = question?.id || null;
    $("aqFormCard").hidden = false;
    $("aqFormTitle").textContent = question ? "Edit question" : "Add question";
    $("aqFormTopic").value = question?.topic_id || $("aqTopicSelect").value || "";
    $("aqFormType").value = question?.type || "single";
    $("aqFormText").value = question?.question_text || "";
    $("aqFormExplanation").value = question?.explanation || "";
    $("aqFormTextAfter").value = question?.text_after_images || "";
    $("aqFormDemo").checked = question?.is_demo || false;
    $("aqFormActive").checked = question ? question.is_active : true;
    questionImages = imageList(question?.question_images);
    explanationImages = imageList(question?.explanation_images);
    renderPreviews("aqQuestionPreviews", questionImages, "question");
    renderPreviews("aqExplanationPreviews", explanationImages, "explanation");
    const values = LETTERS.map((letter, index) => {
      const row = (optionRows
        .filter((row) => row.question_id === question?.id)
        .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))[index]);
      return row || {};
    });
    renderOptions(values);
    updateFormType();
    $("aqFormMessage").textContent = "";
  }

  async function uploadImages(files, kind) {
    const examId = $("aqExam").value;
    for (const file of files) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        throw new Error("Only JPG, PNG and WebP images are allowed.");
      }
      if (file.size > 2 * 1024 * 1024) throw new Error("Each image must be 2 MB or smaller.");
      const safeName = file.name.toLowerCase().replace(/[^a-z0-9.\-_]/g, "-");
      const path = `questions/${examId}/${Date.now()}-${safeName}`;
      const { error } = await db.storage.from("question-images").upload(path, file, {
        cacheControl: "3600",
        upsert: false,
      });
      if (error) throw error;
      if (kind === "question") questionImages.push(path);
      else explanationImages.push(path);
    }
  }

  function collectManualQuestion() {
    const type = $("aqFormType").value;
    const topicId = $("aqFormTopic").value;
    const text = $("aqFormText").value.trim();
    const explanation = $("aqFormExplanation").value.trim();
    if (!topicId) throw new Error("Select a topic.");
    if (!text && !questionImages.length) throw new Error("Enter question text or add a question image.");
    if (type === "self_check") {
      if (!explanation && !explanationImages.length) throw new Error("Self-check questions require an explanation or an explanation image.");
      return {
        record: {
          type,
          question_text: text,
          explanation: explanation || null,
          text_after_images: $("aqFormTextAfter").value.trim() || null,
          question_images: questionImages,
          explanation_images: explanationImages,
          is_demo: $("aqFormDemo").checked,
          is_active: $("aqFormActive").checked,
        },
        options: [],
      };
    }

    const options = [];
    const correct = [];
    LETTERS.forEach((letter, index) => {
      const optionText = $(`aqOption${letter}`).value.trim();
      if (!optionText) return;
      options.push({ option_text: optionText, is_correct: $(`aqCorrect${letter}`).checked, sort_order: options.length });
      if ($(`aqCorrect${letter}`).checked) correct.push(index);
    });
    if (options.length < 2) throw new Error("Add at least 2 options.");
    if (type === "single" && correct.length !== 1) throw new Error("Single questions require exactly 1 correct option.");
    if (type === "multiple" && correct.length < 2) throw new Error("Multiple questions require at least 2 correct options.");
    if (correct.length === 0) throw new Error("Select at least 1 correct option.");

    return {
      record: {
        type,
        question_text: text,
        explanation: explanation || null,
        text_after_images: $("aqFormTextAfter").value.trim() || null,
        question_images: questionImages,
        explanation_images: explanationImages,
        is_demo: $("aqFormDemo").checked,
        is_active: $("aqFormActive").checked,
      },
      options,
    };
  }

  async function saveManualQuestion() {
    try {
      const examId = $("aqExam").value;
      if (!examId) throw new Error("Select an exam.");
      const item = collectManualQuestion();
      const topicId = $("aqFormTopic").value;
      if (item.record.is_demo) {
        const existing = questions.filter((q) => q.is_demo).length;
        const original = questions.find((q) => q.id === editingQuestionId);
        const wouldAddDemo = editingQuestionId ? !original?.is_demo : true;
        if (wouldAddDemo && existing >= DEMO_LIMIT) throw new Error(`The demo limit is ${DEMO_LIMIT}. Remove a demo first.`);
      }
      const payload = { ...item.record, exam_id: examId, topic_id: topicId };
      let questionId = editingQuestionId;
      if (editingQuestionId) {
        const { error } = await db.from("engine_questions").update(payload).eq("id", editingQuestionId);
        if (error) throw error;
        const { error: deleteError } = await db.from("engine_options").delete().eq("question_id", editingQuestionId);
        if (deleteError) throw deleteError;
      } else {
        const { data, error } = await db.from("engine_questions").insert(payload).select("id").single();
        if (error) throw error;
        questionId = data.id;
      }
      if (item.options.length) {
        const { error } = await db.from("engine_options")
          .insert(item.options.map((option) => ({ ...option, question_id: questionId })));
        if (error) throw error;
      }
      $("aqFormCard").hidden = true;
      editingQuestionId = null;
      await resetExamData();
      say("Question saved.");
    } catch (error) {
      $("aqFormMessage").textContent = error.message || "The question could not be saved.";
    }
  }

  $("aqVendor").addEventListener("change", async () => {
    const vendorId = $("aqVendor").value;
    $("aqExam").replaceChildren(new Option("Select an exam", ""));
    $("aqExam").disabled = !vendorId;
    $("aqExam").value = "";
    $("aqAddQuestion").disabled = true;
    topics = [];
    questions = [];
    optionRows = [];
    renderTopicOptions();
    render();
    if (!vendorId) return;
    try {
      const exams = await fetchAll(() =>
        db.from("exams").select("id,name,exam_code").eq("vendor_id", vendorId).order("name").order("id"));
      exams.forEach((exam) => $("aqExam").append(new Option([exam.exam_code, exam.name].filter(Boolean).join(": "), exam.id)));
    } catch (error) {
      say(`Exams could not load: ${error.message}`);
    }
  });

  $("aqExam").addEventListener("change", async () => {
    resetFile();
    $("aqAddQuestion").disabled = !$("aqExam").value;
    $("aqFormCard").hidden = true;
    await resetExamData();
  });

  $("aqSearch").addEventListener("input", render);
  $("aqTopicSelect").addEventListener("change", () => {
    $("aqTopicRename").disabled = !$("aqTopicSelect").value;
    $("aqTopicDelete").disabled = !$("aqTopicSelect").value;
  });

  $("aqTopicAdd").addEventListener("click", async () => {
    const name = $("aqTopicName").value.trim();
    if (!name) return $("aqTopicMessage").textContent = "Enter a topic name.";
    const { error } = await db.from("engine_topics").insert({ exam_id: $("aqExam").value, name });
    if (error) return $("aqTopicMessage").textContent = error.message;
    $("aqTopicName").value = "";
    $("aqTopicMessage").textContent = "Topic added.";
    await loadTopics();
  });

  $("aqTopicRename").addEventListener("click", async () => {
    const topicId = $("aqTopicSelect").value;
    if (!topicId) return;
    const name = window.prompt("Enter the new topic name:", $("aqTopicSelect").selectedOptions[0].text);
    if (!name?.trim()) return;
    const { error } = await db.from("engine_topics").update({ name: name.trim() }).eq("id", topicId);
    if (error) return $("aqTopicMessage").textContent = error.message;
    $("aqTopicMessage").textContent = "Topic renamed.";
    await loadTopics();
  });

  $("aqTopicDelete").addEventListener("click", async () => {
    const topicId = $("aqTopicSelect").value;
    if (!topicId) return;
    const { count, error: countError } = await db.from("engine_questions")
      .select("id", { count: "exact", head: true })
      .eq("topic_id", topicId);
    if (countError) return $("aqTopicMessage").textContent = countError.text || countError.message;
    if (count > 0 && !confirm(`This topic has ${count} questions. Delete it anyway?`)) return;
    if (!confirm("Delete this topic?")) return;
    const { error } = await db.from("engine_topics").delete().eq("id", topicId);
    if (error) return $("aqTopicMessage").textContent = error.message;
    $("aqTopicMessage").textContent = "Topic deleted.";
    await loadTopics();
  });

  $("aqAddQuestion").addEventListener("click", () => openForm());
  $("aqFormType").addEventListener("change", updateFormType);
  $("aqFormCancel").addEventListener("click", () => {
    $("aqFormCard").hidden = true;
    editingQuestionId = null;
  });
  $("aqFormSave").addEventListener("click", saveManualQuestion);

  $("aqQuestionImage").addEventListener("change", async () => {
    try {
      await uploadImages($("aqQuestionImage").files, "question");
      renderPreviews("aqQuestionPreviews", questionImages, "question");
      $("aqQuestionImage").value = "";
    } catch (error) {
      $("aqFormMessage").textContent = error.message;
    }
  });
  $("aqExplanationImage").addEventListener("change", async () => {
    try {
      await uploadImages($("aqExplanationImage").files, "explanation");
      renderPreviews("aqExplanationPreviews", explanationImages, "explanation");
      $("aqExplanationImage").value = "";
    } catch (error) {
      $("aqFormMessage").textContent = error.message;
    }
  });

  $("aqFile").addEventListener("change", async () => {
    pending = [];
    const file = $("aqFile").files[0];
    if (file) {
      try {
        const { items, errors } = readQuestions(await file.text());
        if (errors.length) say(`Fix ${errors.length} rows:\n${errors.slice(0, 20).join("\n")}`);
        else {
          pending = items;
          say(`${items.length} questions ready.`);
        }
      } catch (error) {
        say(error.message);
      }
    }
    setBusy(false);
  });

  $("aqTemplate").addEventListener("click", () => {
    const samples = [
      ["Basics", "single", "Which number is 2 + 2?", "2", "3", "4", "5", "", "", "C", "4 is 2 + 2.", "no", "", "", ""],
      ["Basics", "multiple", "Which numbers are even?", "2", "3", "4", "5", "", "", "A|C", "2 and 4 are even.", "no", "", "", ""],
      ["Basics", "self_check", "Explain why 4 is an even number.", "", "", "", "", "", "", "", "An even number is divisible by 2.", "no", "", "", ""],
    ];
    const csv = [COLUMNS, ...samples].map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const link = el("a");
    link.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
    link.download = "questions-template.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  });

  $("aqImport").addEventListener("click", importPending);

  $("aqList").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button || busy) return;
    const q = questions.find((item) => String(item.id) === button.dataset.id);
    const { action } = button.dataset;
    if (action === "edit") return openForm(q);
    if (action === "delete" && !confirm("Delete this question?")) return;
    if (action === "demo" && !q.is_demo && questions.filter((item) => item.is_demo).length >= DEMO_LIMIT) {
      return say(`The demo limit is ${DEMO_LIMIT}. Remove a demo first.`);
    }
    button.disabled = true;
    if (action === "delete") {
      const { error } = await db.from("engine_questions").delete().eq("id", q.id);
      if (error) say(error.message);
    } else {
      const change = action === "demo" ? { is_demo: !q.is_demo } : { is_active: !q.is_active };
      const { error } = await db.from("engine_questions").update(change).eq("id", q.id);
      if (error) say(error.message);
    }
    await resetExamData();
  });

  try {
    const vendors = await fetchAll(() =>
      db.from("vendors").select("id,name").order("name").order("id"));
    $("aqVendor").append(...vendors.map((vendor) =>
      new Option(vendor.name, vendor.id)));
  } catch (error) {
    throw error;
  }
}

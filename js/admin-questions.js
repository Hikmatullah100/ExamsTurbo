// Admin: Test Engine ke questions (list, CSV import, demo/active toggle, delete).
// Asal security Supabase RLS se hoti hai; ye sirf admin UI hai.
import { supabaseClient as db } from "./supabase.js";

const DEMO_LIMIT = 5;
const LETTERS = ["a", "b", "c", "d", "e", "f"];
const PDFJS_VERSION = "4.10.38";
const PDFJS_CDN = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build`;
const optionLetter = (index) => {
  let n = index + 1;
  let label = "";
  while (n > 0) {
    n--;
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26);
  }
  return label;
};
const optionKey = (index) => `option_${optionLetter(index).toLowerCase()}`;
const TYPES = ["single", "multiple", "self_check"];
const COLUMNS = [
  "topic", "type", "question_text", ...Array.from({ length: 8 }, (_, i) => optionKey(i)),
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
    const correct = get("correct").toUpperCase().split(/[|,]/).map((s) => s.trim()).filter(Boolean);
    const optionNames = names
      .filter((name) => /^option_[a-z]+$/.test(name));
    const options = optionNames
      .map((name) => ({ letter: name.replace("option_", "").toUpperCase(), text: get(name) }))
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
          <button type="button" class="btn btn-sm btn-outline-secondary mt-2" id="aqAddOption">Add option</button>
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
    <div class="card mb-3"><div class="card-body">
      <label class="form-label" for="aqPdfFile">PDF question bank</label>
      <input class="form-control mb-2" type="file" id="aqPdfFile" accept="application/pdf,.pdf" disabled>
      <div class="progress mb-2" id="aqPdfProgressWrap" hidden>
        <div class="progress-bar" id="aqPdfProgress" role="progressbar" style="width:0%">0%</div>
      </div>
      <div class="small text-warning" id="aqPdfMessage" role="status" style="white-space:pre-line"></div>
      <button class="btn btn-sm btn-outline-secondary" type="button" id="aqPdfDownload" hidden>Download flagged rows as CSV</button>
      <div class="mt-3" id="aqPdfPreview"></div>
      <button class="btn btn-sm btn-primary mt-2" type="button" id="aqPdfImport" hidden>Import clean questions</button>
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
  let manualOptions = [];
  let pdfCleanItems = [];
  let pdfFlaggedRows = [];
  let editingQuestionId = null;
  let pending = [];
  let busy = false;

  const say = (text) => ($("aqMessage").textContent = text);

  function setBusy(value) {
    busy = value;
    $("aqExam").disabled = value;
    $("aqVendor").disabled = value;
    $("aqFile").disabled = value || !$("aqExam").value;
    $("aqPdfFile").disabled = value || !$("aqExam").value;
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
    manualOptions.forEach((value, index) => {
      const letter = optionLetter(index);
      const col = el("div", "col-md-6");
      col.innerHTML = `
        <div class="input-group">
          <span class="input-group-text">${letter}</span>
          <input class="form-control" id="aqOption${letter}" value="${esc(value.option_text || "")}" aria-label="Option ${letter}">
          <span class="input-group-text">
            <input class="form-check-input mt-0" type="checkbox" id="aqCorrect${letter}" ${value.is_correct ? "checked" : ""} aria-label="Mark option ${letter} correct">
          </span>
          <button class="btn btn-outline-danger" type="button" data-remove-option="${index}" ${manualOptions.length <= 2 ? "disabled" : ""}>Remove</button>
        </div>`;
      const input = col.querySelector("input.form-control");
      input.addEventListener("input", () => { manualOptions[index].option_text = input.value; });
      const check = col.querySelector("input.form-check-input");
      check.addEventListener("change", () => { manualOptions[index].is_correct = check.checked; });
      col.querySelector("[data-remove-option]").addEventListener("click", () => removeManualOption(index));
      wrap.append(col);
    });
  }

  function removeManualOption(index) {
    if (manualOptions.length <= 2) return;
    manualOptions.splice(index, 1);
    renderOptions(manualOptions);
  }

  function addManualOption() {
    manualOptions.push({ option_text: "", is_correct: false });
    renderOptions(manualOptions);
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

  async function loadPdfJs() {
    if (window.pdfjsLib) return window.pdfjsLib;
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `${PDFJS_CDN}/pdf.mjs`;
      script.type = "module";
      script.onload = resolve;
      script.onerror = () => reject(new Error("PDF parser could not load."));
      document.head.appendChild(script);
    });
    throw new Error("The PDF parser module did not initialize.");
  }

  function cleanPdfPageText(text) {
    if (Array.isArray(text)) {
      return text
        .map((line) => String(line).trim())
        .filter(Boolean)
        .join("\n");
    }
    const lines = text
      .replace(/\r/g, "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    return lines
      .filter((line) => !/^(?:page\s*)?\d+\s*(?:of\s*\d+)?$/i.test(line))
      .join("\n");
  }

  function removeRepeatedHeadersFooters(pages) {
    if (pages.length < 2) return pages;
    const counts = new Map();
    pages.forEach((lines) => {
      const candidates = [...lines.slice(0, 2), ...lines.slice(-2)];
      candidates.forEach((line) => counts.set(line, (counts.get(line) || 0) + 1));
    });
    const repeated = new Set([...counts.entries()]
      .filter(([, count]) => count >= Math.ceil(pages.length * 0.6))
      .map(([line]) => line));
    return pages.map((lines) => lines.filter((line) => !repeated.has(line)));
  }

  function parsePdfQuestions(text) {
    const normalized = text
      .replace(/\u00ad/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n");
    const starts = [...normalized.matchAll(/^QUESTION:\s*(\d+)\s*$/gim)].map((match) => ({
      number: Number(match[1]),
      index: match.index,
    }));
    if (!starts.length) {
      return {
        clean: [],
        flagged: [{ number: "Unknown", reason: "No QUESTION: <number> markers found" }],
      };
    }

    const clean = [];
    const flagged = [];
    starts.forEach((start, index) => {
      const end = index + 1 < starts.length ? starts[index + 1].index : normalized.length;
      const block = normalized.slice(start.index, end).replace(/^QUESTION:\s*\d+\s*\n?/i, "").trim();
      const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
      let answerLine = lines.findIndex((line) => /^Answer:\s*/i.test(line));
      let explanationLine = lines.findIndex((line) => /^Explanation:\s*/i.test(line));
      if (answerLine < 0) {
        flagged.push({ number: start.number, reason: "No answer" });
        return;
      }
      if (explanationLine >= 0 && explanationLine < answerLine) {
        explanationLine = -1;
      }
      const optionStart = lines.findIndex((line) => /^[A-Z]\.\s+/.test(line));
      if (optionStart < 0) {
        flagged.push({ number: start.number, reason: "Fewer than 2 options" });
        return;
      }
      const questionLines = lines.slice(0, optionStart);
      const optionLines = lines.slice(optionStart, answerLine);
      const options = [];
      optionLines.forEach((line) => {
        const match = line.match(/^([A-Z])\.\s*(.*)$/);
        if (match) options.push({ letter: match[1], text: match[2].trim(), line: line });
        else if (options.length) options[options.length - 1].text += ` ${line.trim()}`;
      });

      const expected = options.map((option) => option.letter);
      const brokenOrder = expected.length > 1 &&
        expected.some((letter, position) => position > 0 &&
          letter.charCodeAt(0) !== expected[position - 1].charCodeAt(0) + 1);
      if (brokenOrder) {
        flagged.push({ number: start.number, reason: "Broken option order" });
        return;
      }
      if (options.length < 2) {
        flagged.push({ number: start.number, reason: "Fewer than 2 options" });
        return;
      }
      if (options.some((option) => !option.text)) {
        flagged.push({ number: start.number, reason: "Unreadable or empty option" });
        return;
      }

      const questionText = questionLines.join(" ").replace(/\s+/g, " ").trim();
      const answerText = lines[answerLine].replace(/^Answer:\s*/i, "");
      const answers = answerText
        .toUpperCase()
        .split(/[|,\s]+/)
        .map((value) => value.trim())
        .filter(Boolean);
      if (!answers.length) {
        flagged.push({ number: start.number, reason: "No answer" });
        return;
      }
      if (answers.some((answer) => !expected.includes(answer))) {
        flagged.push({ number: start.number, reason: "Answer not in options" });
        return;
      }
      if (/(\bimage\b|\bfigure\b|\.png\b|\.jpe?g\b|\.webp\b)/i.test(`${questionText} ${options.map((option) => option.text).join(" ")}`)) {
        flagged.push({ number: start.number, reason: "Image in question or options" });
        return;
      }
      if (!questionText || /[\uFFFD]/.test(block)) {
        flagged.push({ number: start.number, reason: "Unreadable text" });
        return;
      }

      let explanation = "";
      if (explanationLine >= 0) {
        explanation = lines.slice(explanationLine).join(" ").replace(/^Explanation:\s*/i, "").trim();
      }
      clean.push({
        topic: $("aqTopicSelect").selectedOptions[0]?.text || "Imported",
        record: {
          type: answers.length === 1 ? "single" : "multiple",
          question_text: questionText,
          explanation: explanation || null,
          is_demo: false,
          is_active: true,
        },
        options: options.map((option, index) => ({
          option_text: option.text,
          is_correct: answers.includes(option.letter),
          sort_order: index,
        })),
      });
    });
    return { clean, flagged };
  }

  async function parseSelectedPdf(file) {
    let pdfjsLib;
    try {
      pdfjsLib = await import(`${PDFJS_CDN}/pdf.mjs`);
    } catch {
      throw new Error("PDF parser could not load.");
    }
    pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_CDN}/pdf.worker.mjs`;
    const bytes = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
    const pages = [];
    let readableCharacters = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items.map((item) => item.str).join("\n");
      readableCharacters += text.replace(/\s/g, "").length;
      pages.push(text.split("\n").map((line) => line.trim()).filter(Boolean));
      const percent = Math.round((pageNumber / pdf.numPages) * 100);
      $("aqPdfProgress").style.width = `${percent}%`;
      $("aqPdfProgress").textContent = `${percent}%`;
    }
    if (readableCharacters < 20) {
      throw new Error("This PDF contains no readable text. Scanned PDFs need OCR before import.");
    }
    const cleanedPages = removeRepeatedHeadersFooters(pages);
    const text = cleanedPages.map(cleanPdfPageText).join("\n");
    return parsePdfQuestions(text);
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
    if (question) {
      const rows = optionRows
        .filter((row) => row.question_id === question.id)
        .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
      manualOptions = rows.length
        ? rows.map((row) => ({ option_text: row.option_text, is_correct: row.is_correct }))
        : question.type === "self_check"
          ? []
          : [{ option_text: "", is_correct: false }, { option_text: "", is_correct: false }];
    } else {
      manualOptions = Array.from({ length: 4 }, () => ({ option_text: "", is_correct: false }));
    }
    renderOptions(manualOptions);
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
    manualOptions.forEach((manual, index) => {
      const letter = optionLetter(index);
      const optionText = $(`aqOption${letter}`)?.value.trim() || manual.option_text;
      if (!optionText) return;
      const isCorrect = $(`aqCorrect${letter}`)?.checked ?? manual.is_correct;
      options.push({ option_text: optionText, is_correct: isCorrect, sort_order: options.length });
      if (isCorrect) correct.push(index);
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
  $("aqAddOption").addEventListener("click", addManualOption);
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

  function csvDownload(items, filename) {
    const rows = [COLUMNS, ...items];
    const csv = rows.map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const link = el("a");
    link.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function renderPdfPreview() {
    $("aqPdfPreview").replaceChildren();
    const cleanCount = el("div", "small mb-2", `${pdfCleanItems.length} clean questions ready.`);
    $("aqPdfPreview").append(cleanCount);
    if (pdfFlaggedRows.length) {
      const title = el("div", "fw-bold mt-2", `${pdfFlaggedRows.length} flagged questions`);
      $("aqPdfPreview").append(title);
      const list = el("div", "d-grid gap-1");
      pdfFlaggedRows.forEach((row) => {
        list.append(el("div", "small text-warning", `Question ${row.number}: ${row.reason}`));
      });
      $("aqPdfPreview").append(list);
    }
  }

  $("aqPdfFile").addEventListener("change", async () => {
    pdfCleanItems = [];
    pdfFlaggedRows = [];
    $("aqPdfImport").hidden = true;
    $("aqPdfDownload").hidden = true;
    $("aqPdfPreview").replaceChildren();
    $("aqPdfProgressWrap").hidden = true;
    $("aqPdfMessage").textContent = "";
    const file = $("aqPdfFile").files[0];
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      $("aqPdfMessage").textContent = "Choose a PDF file.";
      return;
    }
    if (!$("aqExam").value) {
      $("aqPdfMessage").textContent = "Select an exam first.";
      return;
    }
    if (!$("aqTopicSelect").value) {
      $("aqPdfMessage").textContent = "Select a topic first.";
      return;
    }
    $("aqPdfProgressWrap").hidden = false;
    try {
      const parsed = await parseSelectedPdf(file);
      pdfCleanItems = parsed.clean;
      pdfFlaggedRows = parsed.flagged;
      pdfCleanItems.forEach((item) => { item.topic = $("aqTopicSelect").selectedOptions[0].text; });
      $("aqPdfProgressWrap").hidden = true;
      renderPdfPreview();
      $("aqPdfImport").hidden = !pdfCleanItems.length;
      $("aqPdfDownload").hidden = !pdfFlaggedRows.length;
    } catch (error) {
      $("aqPdfProgressWrap").hidden = true;
      $("aqPdfMessage").textContent = error.message;
    }
  });

  $("aqPdfDownload").addEventListener("click", () => {
    const rows = pdfFlaggedRows.map((row) => [
      "", "", `Question ${row.number}: ${row.reason}`, "", "", "", "", "", "", "", "", "", "", "no", "", "", "",
    ]);
    csvDownload(rows, "flagged-pdf-questions.csv");
  });

  $("aqPdfImport").addEventListener("click", async () => {
    if (busy || !pdfCleanItems.length) return;
    setBusy(true);
    const examId = $("aqExam").value;
    const topicId = $("aqTopicSelect").value;
    await loadQuestions();
    const seen = new Set(questions.map(keyOf));
    let added = 0;
    let skipped = 0;
    try {
      const fresh = pdfCleanItems.filter((item) => {
        const key = keyOf(item.record);
        if (seen.has(key)) { skipped++; return false; }
        seen.add(key);
        return true;
      });
      for (let index = 0; index < fresh.length; index += 25) {
        for (const item of fresh.slice(index, index + 25)) {
          await addQuestion(examId, topicId, item);
          added++;
        }
        $("aqPdfMessage").textContent =
          `Importing: ${Math.min(index + 25, fresh.length)}/${fresh.length}`;
      }
      $("aqPdfMessage").textContent =
        `${added} PDF questions added, ${skipped} duplicates skipped.`;
      pdfCleanItems = [];
      pdfFlaggedRows = [];
      $("aqPdfImport").hidden = true;
      $("aqPdfPreview").replaceChildren();
      await resetExamData();
    } catch (error) {
      $("aqPdfMessage").textContent =
        `PDF import stopped (${added} added): ${error.message}`;
      await resetExamData();
    } finally {
      setBusy(false);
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
    const single = ["Basics", "single", "Which number is 2 + 2?", "2", "3", "4", "5", "", "", "", "", "C", "4 is 2 + 2.", "no", "", "", ""];
    const multiple = ["Basics", "multiple", "Which letters are in the first six letters and before F?", "A", "B", "C", "D", "E", "F", "G", "H", "C, F", "C and F are selected.", "no", "", "", ""];
    const selfCheck = ["Basics", "self_check", "Explain why 4 is an even number.", ...Array(8).fill(""), "", "An even number is divisible by 2.", "no", "", "", ""];
    const samples = [
      single,
      multiple,
      selfCheck,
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

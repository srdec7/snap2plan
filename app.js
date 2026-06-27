const STORAGE_KEY = "snap2plan.items";
const OLD_STORAGE_KEY = "snap2plan.packets";

const categories = [
  { id: "event", label: "Event", hint: "Shows, meetups, flyers" },
  { id: "travel", label: "Travel", hint: "Flights, hotels, trips" },
  { id: "return", label: "Return", hint: "Refunds, labels, deadlines" },
  { id: "appointment", label: "Appointment", hint: "Doctors, services, visits" },
  { id: "shopping", label: "Shopping", hint: "Orders, coupons, pickups" },
  { id: "task", label: "Task", hint: "Anything to remember" },
];

const samples = {
  event: `ART WALK AFTER DARK
Saturday, June 28, 2026
7:30 PM - 10:00 PM
The Foundry Hall
49 River Street, Brooklyn, NY
Tickets: $24
Doors open at 7:00 PM
Bring photo ID and QR code.`,
  travel: `Delta Confirmation G7KQ92
Flight DL 482
LAX to JFK
Departure: July 12, 2026 8:15 AM
Terminal 3
Hotel check-in: July 12, 2026 3:00 PM
Free cancellation until July 9, 2026 11:59 PM
Bring passport or REAL ID.`,
  return: `Order #884291
Return approved for Linen Jacket
Refund amount: $89.00
Return by July 3, 2026
Drop off at UPS Store
Keep tags attached. Box not required.
QR code required at counter.`,
};

const state = {
  items: loadItems(),
  currentPacket: null,
  selectedCategory: null,
  categoryTouched: false,
  activeLibraryCategory: "all",
  ocrRunId: 0,
  analyzeTimer: null,
  toastTimer: null,
};

const els = {
  imageInput: document.querySelector("#imageInput"),
  dropZone: document.querySelector("#dropZone"),
  previewFrame: document.querySelector("#previewFrame"),
  previewImage: document.querySelector("#previewImage"),
  previewCaption: document.querySelector("#previewCaption"),
  sourceText: document.querySelector("#sourceText"),
  analyzeText: document.querySelector("#analyzeText"),
  resultStatus: document.querySelector("#resultStatus"),
  resultStack: document.querySelector("#resultStack"),
  emptyState: document.querySelector("#emptyState"),
  confidenceBadge: document.querySelector("#confidenceBadge"),
  ocrBadge: document.querySelector("#ocrBadge"),
  categoryPicker: document.querySelector("#categoryPicker"),
  savePacket: document.querySelector("#savePacket"),
  categoryTabs: document.querySelector("#categoryTabs"),
  libraryList: document.querySelector("#libraryList"),
  timelineList: document.querySelector("#timelineList"),
  savedCount: document.querySelector("#savedCount"),
  toast: document.querySelector("#toast"),
};

function loadItems() {
  const current = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  if (current.length) return current;
  const old = JSON.parse(localStorage.getItem(OLD_STORAGE_KEY) || "[]");
  return old.map((item) => ({ ...item, category: normalizeCategory(item.type), savedAt: item.createdAt || new Date().toISOString() }));
}

function normalizeCategory(type) {
  if (type === "deadline") return "return";
  if (categories.some((category) => category.id === type)) return type;
  return "task";
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.items));
}

function init() {
  renderCategoryPicker();
  renderCategoryTabs();
  renderLibrary();
  renderTimeline();
  wireEvents();
}

function wireEvents() {
  document.querySelectorAll(".nav-button").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.target));
  });

  document.querySelector("#loadSample").addEventListener("click", () => useSample("event"));
  
  document.querySelector("#clearAll").addEventListener("click", clearAll);

  els.analyzeText.addEventListener("click", () => analyze({ silent: false, scroll: true }));
  els.sourceText.addEventListener("input", handleTextInput);
  els.savePacket.addEventListener("click", saveCurrentPacket);

  els.imageInput.addEventListener("change", (event) => {
    const [file] = event.target.files;
    if (file) handleImageFile(file);
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    els.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      els.dropZone.classList.add("dragging");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    els.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      els.dropZone.classList.remove("dragging");
    });
  });

  els.dropZone.addEventListener("drop", (event) => {
    const [file] = event.dataTransfer.files;
    if (file && file.type.startsWith("image/")) handleImageFile(file);
  });
}

function switchView(target) {
  document.querySelectorAll(".nav-button").forEach((button) => button.classList.toggle("active", button.dataset.target === target));
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active-view", view.id === target));
  if (target === "library") renderLibrary();
  if (target === "timeline") renderTimeline();
}

function showResultStack() {
  els.emptyState.hidden = true;
  els.emptyState.classList.add("is-hidden");
  els.resultStack.hidden = false;
  els.resultStack.classList.remove("is-hidden");
}

function showEmptyResult() {
  els.resultStack.hidden = true;
  els.resultStack.classList.add("is-hidden");
  els.emptyState.hidden = false;
  els.emptyState.classList.remove("is-hidden");
}
function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
  const random = Math.random().toString(36).slice(2, 10);
  return `snap-${Date.now().toString(36)}-${random}`;
}

function showError(error) {
  console.error(error);
  setResultStatus("Something went wrong while creating the result. Try editing the text or refresh the page.");
  notify("Could not create result");
}

window.addEventListener("error", (event) => showError(event.error || event.message));
window.addEventListener("unhandledrejection", (event) => showError(event.reason));
function handleTextInput() {
  window.clearTimeout(state.analyzeTimer);
  state.categoryTouched = false;
  const text = els.sourceText.value.trim();

  if (!text) {
    resetDraft("Type or paste text here. Step 3 will update automatically.");
    return;
  }

  setResultStatus("Reading your text...");
  state.analyzeTimer = window.setTimeout(() => {
    analyze({ silent: true, scroll: false });
  }, 450);
}

function resetDraft(message) {
  state.currentPacket = null;
  state.selectedCategory = null;
  els.resultStack.hidden = true;
  els.emptyState.hidden = false;
  els.savePacket.disabled = true;
  els.savePacket.textContent = "Create a result first";
  els.confidenceBadge.textContent = "Waiting";
  els.confidenceBadge.classList.add("quiet");
  renderCategoryPicker();
  setResultStatus(message);
}

function setResultStatus(message) {
  if (els.resultStatus) els.resultStatus.textContent = message;
}
function useSample(type) {
  els.sourceText.value = samples[type];
  state.selectedCategory = type === "return" ? "return" : type;
  state.categoryTouched = true;
  analyze();
  renderCategoryPicker();
}

function clearAll() {
  state.items = [];
  state.currentPacket = null;
  state.selectedCategory = null;
  state.categoryTouched = false;
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(OLD_STORAGE_KEY);
  els.resultStack.hidden = true;
  els.emptyState.hidden = false;
  els.savePacket.disabled = true;
  els.savePacket.textContent = "Create a result first";
  setResultStatus("Type or paste text here. Step 3 will update automatically.");
  renderCategoryPicker();
  els.confidenceBadge.textContent = "Waiting";
  els.confidenceBadge.classList.add("quiet");
  renderLibrary();
  renderTimeline();
  notify("All saved items cleared");
}

function renderCategoryPicker() {
  els.categoryPicker.innerHTML = categories.map((category) => `
    <button class="category-button ${state.selectedCategory === category.id ? "active" : ""}" data-category="${category.id}" type="button">
      <strong>${category.label}</strong>
      <span>${category.hint}</span>
    </button>
  `).join("");

  els.categoryPicker.querySelectorAll(".category-button").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedCategory = button.dataset.category;
      state.categoryTouched = true;
      renderCategoryPicker();
      if (state.currentPacket) renderPacket({ ...state.currentPacket, category: state.selectedCategory });
    });
  });
}

function renderCategoryTabs() {
  const tabs = [{ id: "all", label: "All", hint: "Everything" }, ...categories];
  els.categoryTabs.innerHTML = tabs.map((category) => `
    <button class="tab-button ${state.activeLibraryCategory === category.id ? "active" : ""}" data-category="${category.id}" type="button">
      <strong>${category.label}</strong>
    </button>
  `).join("");
  els.categoryTabs.querySelectorAll(".tab-button").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeLibraryCategory = button.dataset.category;
      renderCategoryTabs();
      renderLibrary();
    });
  });
}

function handleImageFile(file) {
  showPreview(file);
  runOcr(file);
}

function showPreview(file) {
  const reader = new FileReader();
  reader.onload = () => {
    els.previewImage.src = reader.result;
    els.previewFrame.classList.remove("empty");
    els.previewCaption.textContent = `${file.name} - ${(file.size / 1024).toFixed(1)} KB`;
  };
  reader.readAsDataURL(file);
}

function getOcrEngine() {
  return window.Tesseract || (window.exports && window.exports.Tesseract) || null;
}

async function prepareImageForOcr(file) {
  return new Promise((resolve) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const maxWidth = 1900;
      const scale = image.width < 1200 ? Math.min(2.2, maxWidth / image.width) : Math.min(1.4, maxWidth / image.width);
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);

      const imageData = context.getImageData(0, 0, width, height);
      const data = imageData.data;
      for (let index = 0; index < data.length; index += 4) {
        const gray = data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
        const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.45 + 128));
        data[index] = boosted;
        data[index + 1] = boosted;
        data[index + 2] = boosted;
      }
      context.putImageData(imageData, 0, 0);
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url);
        resolve(blob || file);
      }, "image/png");
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    image.src = url;
  });
}
async function runOcr(file) {
  const runId = ++state.ocrRunId;
  setOcrStatus("Reading", true);

  const ocrEngine = getOcrEngine();
  if (!ocrEngine) {
    setOcrStatus("OCR unavailable", false);
    notify("Text reader could not load. You can paste text manually.");
    return;
  }

  try {
    const ocrImage = await prepareImageForOcr(file);
    const result = await ocrEngine.recognize(ocrImage, "eng", {
      workerPath: "./vendor/tesseract/worker.min.js",
      langPath: "https://tessdata.projectnaptha.com/4.0.0",
      preserve_interword_spaces: "1",
      logger: (message) => {
        if (runId !== state.ocrRunId) return;
        if (message.status === "recognizing text") {
          const percent = Math.round((message.progress || 0) * 100);
          setOcrStatus(`Reading ${percent}%`, true);
        } else if (message.status) {
          setOcrStatus("Preparing", true);
        }
      },
    });

    if (runId !== state.ocrRunId) return;
    const text = (result.data && result.data.text ? result.data.text : "").trim();
    if (!text) {
      setOcrStatus("No text found", false);
      notify("No readable text found in that screenshot");
      return;
    }

    els.sourceText.value = text;
    setOcrStatus("Text found", false);
    analyze();
  } catch (error) {
    if (runId !== state.ocrRunId) return;
    console.error(error);
    setOcrStatus("Read failed", false);
    notify("Could not read that image. Paste text manually if needed.");
  }
}

function setOcrStatus(label, busy) {
  els.ocrBadge.textContent = label;
  els.ocrBadge.classList.toggle("quiet", !busy);
}

function analyze(options = {}) {
  const { silent = false, scroll = true } = options;
  const text = els.sourceText.value.trim();
  if (!text) {
    notify("Add a screenshot or paste text first");
    return;
  }

  const packet = createPacket(text);
  if (!state.categoryTouched || !state.selectedCategory) state.selectedCategory = packet.category;
  packet.category = state.selectedCategory || packet.category;
  state.currentPacket = packet;
  renderPacket(packet);
  renderCategoryPicker();
  els.savePacket.disabled = false;
  els.savePacket.textContent = `Save to ${categoryLabel(state.selectedCategory)}`;
  setResultStatus(`Result ready below. Suggested category: ${categoryLabel(state.selectedCategory)}.`);
  if (scroll) document.querySelector("#resultSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
  if (!silent) notify("Result ready. Review it, then save.");
}

function createPacket(text) {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const firstDate = findDate(text);
  const deadline = findDeadline(text);
  const amount = findAmount(text);
  const location = findLocation(lines, text);
  const title = inferTitle(lines);
  const category = inferCategory(text);
  const checklist = buildChecklist(category, text, location);
  const confidence = calculateConfidence({ firstDate, deadline, location, amount, title, checklist });

  return {
    id: createId(),
    createdAt: new Date().toISOString(),
    savedAt: null,
    category,
    title,
    date: firstDate ? firstDate.toISOString() : null,
    deadline: deadline ? deadline.toISOString() : null,
    location,
    amount,
    checklist,
    sourceSnippet: lines.slice(0, 6).join(" - "),
    rawText: text,
    confidence,
  };
}

function inferCategory(text) {
  const lowered = text.toLowerCase();
  if (/(return|refund|drop off|ups|fedex|label|qr code required)/.test(lowered)) return "return";
  if (/(flight|hotel|terminal|boarding|check-in|passport|reservation)/.test(lowered)) return "travel";
  if (/(doctor|dentist|clinic|appointment|patient|visit)/.test(lowered)) return "appointment";
  if (/(order|coupon|pickup|delivery|store credit|promo)/.test(lowered)) return "shopping";
  if (/(rsvp|ticket|doors open|concert|event|show|admission|flyer|festival|workshop|meetup)/.test(lowered)) return "event";
  if (findDate(text) && /\b\d{1,2}(?::\d{2})?\s*(am|pm)\b/i.test(text)) return "event";
  return "task";
}

function saveCurrentPacket() {
  if (!state.currentPacket) {
    notify("Analyze something first");
    return;
  }
  const packet = { ...state.currentPacket, category: state.selectedCategory, savedAt: new Date().toISOString() };
  state.items = [packet, ...state.items.filter((item) => item.id !== packet.id)].slice(0, 100);
  persist();
  state.currentPacket = packet;
  renderLibrary();
  renderTimeline();
  notify(`Saved to ${categoryLabel(packet.category)}`);
  switchView("library");
}

function inferTitle(lines) {
  const useful = lines.find((line) => !/(date|time|address|confirmation|order|return by|departure|refund amount)/i.test(line));
  return tidyTitle(useful || lines[0] || "Untitled screenshot");
}

function tidyTitle(value) {
  return value.replace(/\s{2,}/g, " ").slice(0, 72);
}

function findDate(text) {
  const patterns = [
    /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)?(?:day)?[,]?\s*(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?[,]?\s*(\d{4})?/i,
    /\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/,
    /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    if (pattern === patterns[0]) {
      const year = Number(match[3] || new Date().getFullYear());
      return withDetectedTime(new Date(`${match[1]} ${match[2]}, ${year}`), text);
    }
    if (pattern === patterns[1]) {
      const year = normalizeYear(match[3]);
      return withDetectedTime(new Date(year, Number(match[1]) - 1, Number(match[2])), text);
    }
    return withDetectedTime(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])), text);
  }
  return null;
}

function findDeadline(text) {
  const deadlinePattern = /\b(?:return by|free cancellation until|cancel by|deadline|rsvp by|due by)\s*:?\s*(.*?)(?:\n|$)/i;
  const match = text.match(deadlinePattern);
  return match ? findDate(match[1]) : null;
}

function withDetectedTime(date, text) {
  if (Number.isNaN(date.getTime())) return null;
  const match = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/i);
  if (!match) return date;
  let hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  const meridian = match[3].toUpperCase();
  if (meridian === "PM" && hour < 12) hour += 12;
  if (meridian === "AM" && hour === 12) hour = 0;
  date.setHours(hour, minute, 0, 0);
  return date;
}

function normalizeYear(year) {
  const value = Number(year);
  return value < 100 ? 2000 + value : value;
}

function findAmount(text) {
  const match = text.match(/\$\s?\d+(?:\.\d{2})?/);
  return match ? match[0].replace(/\s/g, "") : null;
}

function findLocation(lines, text = "") {
  const cleanedLines = lines.map(cleanAddressLine).filter(Boolean);
  const inlineAddress = extractInlineAddress(text);
  if (inlineAddress) return inlineAddress;

  for (let index = 0; index < cleanedLines.length; index += 1) {
    const line = cleanedLines[index];
    if (!isAddressStart(line)) continue;

    const parts = [stripAddressPrefix(line)];
    for (let offset = 1; offset <= 3 && index + offset < cleanedLines.length; offset += 1) {
      const candidate = cleanedLines[index + offset];
      if (isAddressStopLine(candidate)) break;
      if (isAddressContinuation(candidate) || isCityStateLine(candidate)) parts.push(candidate);
      if (isCityStateLine(candidate)) break;
    }

    const address = normalizeAddress(parts.join(" "));
    if (hasStreetToken(address) || isCityStateLine(address)) return address;
  }

  const singleLineAddress = cleanedLines.find((line) => /\b\d{1,6}\s+[A-Za-z0-9 .,'#-]+(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Place|Pl|Highway|Hwy|Parkway|Pkwy|Terrace|Ter|Circle|Cir)\b/i.test(line));
  if (singleLineAddress) return normalizeAddress(singleLineAddress);

  return cleanedLines.find((line) => /(hall|center|centre|theater|theatre|terminal|airport|store|hotel|studio|club|arena|museum|clinic|care|medical)/i.test(line)) || null;
}

function extractInlineAddress(text) {
  const normalizedText = cleanAddressLine(text.replace(/\n+/g, " "));
  const matches = [...normalizedText.matchAll(/\b(?:at|@)\s+(\d{1,6}\s+.*?)(?=\s+(?:Reply|Confirm|Cancel|Stop|Text|Call)\b|$)/gi)];
  for (const match of matches) {
    const address = normalizeAddress(match[1]);
    if (hasStreetToken(address) && (isCityStateLine(address) || /\b(?:Ste|Suite|Apt|Apartment|Unit|#)\s*[\w-]+/i.test(address))) return address;
  }
  return null;
}

function cleanAddressLine(line) {
  return line
    .replace(/[^\S\r\n]+/g, " ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim();
}

function stripAddressPrefix(line) {
  const match = line.match(/\b(?:at|@)\s+(\d{1,6}\b.*)$/i);
  return match ? match[1] : line;
}

function isAddressStart(line) {
  return /^\d{1,6}\s+/.test(stripAddressPrefix(line));
}

function isAddressContinuation(line) {
  return hasStreetToken(line) || /\b(?:Ste|Suite|Apt|Apartment|Unit|#)\s*[\w-]+/i.test(line);
}

function isCityStateLine(line) {
  return /\b[A-Za-z .'-]+,\s*[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?\.?\b/.test(line);
}

function isAddressStopLine(line) {
  return /^(?:Reply:?|Confirm|Cancel|Stop|Text|Call)\b|^\d+\s*-/i.test(line);
}

function hasStreetToken(line) {
  return /\b(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Place|Pl|Highway|Hwy|Parkway|Pkwy|Terrace|Ter|Circle|Cir)\b/i.test(line);
}

function normalizeAddress(value) {
  return value
    .replace(/\bReply:?.*$/i, "")
    .replace(/\s+/g, " ")
    .replace(/\s+,/g, ",")
    .replace(/\s+\./g, ".")
    .replace(/[.;:,]+$/g, "")
    .trim();
}
function buildChecklist(category, text, location) {
  const lowered = text.toLowerCase();
  const items = [];
  if (category === "event") items.push("Add it to calendar", "Save ticket or QR code", "Check arrival time before leaving");
  if (category === "travel") items.push("Confirm departure and check-in times", "Save confirmation code", "Prepare ID or passport");
  if (category === "return") items.push("Set a reminder before the deadline", "Keep proof or QR code ready", "Confirm drop-off method");
  if (category === "appointment") items.push("Add appointment to calendar", "Prepare required documents", "Check address before leaving");
  if (category === "shopping") items.push("Save order or pickup details", "Check payment or coupon terms", "Set reminder if there is a deadline");
  if (category === "task") items.push("Create reminder", "Review the original screenshot");
  if (/photo id|id\b/.test(lowered)) items.push("Bring photo ID");
  if (/box/.test(lowered)) items.push("Check whether original box is needed");
  if (/tag/.test(lowered)) items.push("Keep tags attached");
  if (/qr/.test(lowered)) items.push("Save QR code");
  if (location) items.push("Open location in maps before departure");
  return [...new Set(items)].slice(0, 7);
}

function calculateConfidence(packet) {
  let score = 38;
  if (packet.firstDate) score += 18;
  if (packet.deadline) score += 14;
  if (packet.location) score += 10;
  if (packet.amount) score += 6;
  if (packet.title) score += 8;
  if (packet.checklist.length > 2) score += 6;
  return Math.min(score, 96);
}

function renderPacket(packet) {
  els.emptyState.hidden = true;
  els.resultStack.hidden = false;
  els.confidenceBadge.textContent = `${packet.confidence}% sure`;
  els.confidenceBadge.classList.toggle("quiet", packet.confidence < 70);
  els.resultStack.innerHTML = cardMarkup(packet, { mode: "preview" });
  attachCardActions(els.resultStack, packet);
}

function renderLibrary() {
  const filtered = state.activeLibraryCategory === "all" ? state.items : state.items.filter((item) => item.category === state.activeLibraryCategory);
  els.savedCount.textContent = `${state.items.length} ${state.items.length === 1 ? "item" : "items"}`;
  if (!filtered.length) {
    els.libraryList.innerHTML = `<div class="empty-result"><strong>Nothing saved here yet</strong><span>Add a screenshot, choose a category, then save it.</span></div>`;
    return;
  }
  els.libraryList.innerHTML = filtered.map((item) => cardMarkup(item, { mode: "saved" })).join("");
  attachAllCardActions(els.libraryList);
}

function renderTimeline() {
  const dated = [...state.items].sort((a, b) => new Date(a.deadline || a.date || a.savedAt || a.createdAt) - new Date(b.deadline || b.date || b.savedAt || b.createdAt));
  if (!dated.length) {
    els.timelineList.innerHTML = `<div class="empty-result"><strong>No timeline yet</strong><span>Saved items with dates or deadlines will appear here.</span></div>`;
    return;
  }
  els.timelineList.innerHTML = dated.map((item) => timelineMarkup(item)).join("");
  attachAllCardActions(els.timelineList);
}

function cardMarkup(packet, options = {}) {
  const category = packet.category || "task";
  const showForm = options.mode === "saved";
  const editable = options.mode === "preview";
  const titleMarkup = editable
    ? `<button class="editable-title" data-action="edit-field" data-field="title" type="button" aria-label="Edit title">${escapeHtml(packet.title)}</button>`
    : escapeHtml(packet.title);
  return `
    <article class="${showForm ? "saved-card" : "result-card"}" data-id="${packet.id}">
      <div class="card-main">
        <div class="card-top">
          <div class="title-cell" data-edit-shell><h3>${titleMarkup}</h3></div>
          <span class="type-badge ${category}">${categoryLabel(category)}</span>
        </div>
        <div class="info-grid">
          ${infoBoxMarkup("date", "Date", formatDate(packet.date), editable)}
          ${infoBoxMarkup("deadline", "Deadline", formatDate(packet.deadline), editable)}
          ${infoBoxMarkup("location", "Place", packet.location || "Not found", editable)}
          ${infoBoxMarkup("amount", "Value", packet.amount || "Not found", editable)}
        </div>
      </div>
      ${showForm ? formMarkup(packet) : ""}
      <p class="source-note">${escapeHtml(packet.sourceSnippet)}</p>
      <div class="checklist">
        ${packet.checklist.map((item) => `<label><input type="checkbox" /> <span>${escapeHtml(item)}</span></label>`).join("")}
      </div>
      <div class="card-actions">
        <button class="small-button" data-action="calendar" data-id="${packet.id}" type="button">Add to Calendar</button>
        <button class="small-button" data-action="copy" data-id="${packet.id}" type="button">Copy details</button>
      </div>
    </article>
  `;
}

function infoBoxMarkup(field, label, value, editable) {
  const safeValue = escapeHtml(value);
  const valueMarkup = editable
    ? `<button class="editable-value" data-action="edit-field" data-field="${field}" type="button" aria-label="Edit ${label}">${safeValue}</button>`
    : `<strong>${safeValue}</strong>`;
  return `<div class="info-box" data-edit-shell><span>${label}</span>${valueMarkup}</div>`;
}

function formMarkup(packet) {
  const category = packet.category || "task";
  const fieldNames = {
    event: ["Event name", "When", "Where", "Ticket / value"],
    travel: ["Trip item", "Departure / check-in", "Place", "Cost / value"],
    return: ["Return item", "Return deadline", "Drop-off", "Refund"],
    appointment: ["Appointment", "When", "Where", "Cost"],
    shopping: ["Order", "Pickup / due date", "Store", "Amount"],
    task: ["Task", "When", "Context", "Value"],
  }[category];
  const values = [packet.title, formatDate(packet.deadline || packet.date), packet.location || "Not found", packet.amount || "Not found"];
  return `<div class="form-grid">${fieldNames.map((field, index) => `
    <div class="form-field"><span>${field}</span><strong>${escapeHtml(values[index])}</strong></div>
  `).join("")}</div>`;
}

function timelineMarkup(item) {
  const date = new Date(item.deadline || item.date || item.savedAt || item.createdAt);
  const month = Number.isNaN(date.getTime()) ? "--" : new Intl.DateTimeFormat("en", { month: "short" }).format(date);
  const day = Number.isNaN(date.getTime()) ? "--" : new Intl.DateTimeFormat("en", { day: "numeric" }).format(date);
  return `
    <article class="timeline-card" data-id="${item.id}">
      <div class="timeline-date"><span>${month}</span><strong>${day}</strong></div>
      <div class="timeline-body">
        <div class="card-top">
          <h3>${escapeHtml(item.title)}</h3>
          <span class="type-badge ${item.category}">${categoryLabel(item.category)}</span>
        </div>
        <p>${formatDate(item.deadline || item.date)} - ${escapeHtml(item.location || "No place found")}</p>
        <div class="card-actions">
          <button class="small-button" data-action="calendar" data-id="${item.id}" type="button">Add to Calendar</button>
          <button class="small-button" data-action="copy" data-id="${item.id}" type="button">Copy details</button>
        </div>
      </div>
    </article>
  `;
}

function attachAllCardActions(root) {
  root.querySelectorAll("[data-action]").forEach((button) => {
    const item = state.items.find((packet) => packet.id === button.dataset.id);
    if (!item) return;
    button.addEventListener("click", () => handleCardAction(button.dataset.action, item, button));
  });
}

function attachCardActions(root, packet) {
  root.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => handleCardAction(button.dataset.action, packet, button));
  });
}

async function handleCardAction(action, packet, trigger) {
  if (action === "edit-field") {
    beginFieldEdit(trigger, packet);
    return;
  }
  if (action === "calendar") window.open(googleCalendarUrl(packet), "_blank", "noopener,noreferrer");
  if (action === "copy") {
    await navigator.clipboard.writeText(packetToBrief(packet));
    notify("Details copied");
  }
}

function beginFieldEdit(trigger, packet) {
  if (!trigger) return;
  const field = trigger.dataset.field;
  const shell = trigger.closest("[data-edit-shell]");
  if (!field || !shell || shell.querySelector(".inline-editor")) return;

  const input = document.createElement("input");
  input.className = "inline-editor-input";
  input.type = field === "date" || field === "deadline" ? "datetime-local" : "text";
  input.value = editableFieldValue(packet, field);

  const form = document.createElement("form");
  form.className = "inline-editor";
  form.innerHTML = `
    <div class="inline-editor-actions">
      <button class="editor-save" type="submit">Save</button>
      <button class="editor-cancel" type="button">Cancel</button>
    </div>
  `;
  form.prepend(input);

  trigger.hidden = true;
  shell.appendChild(form);
  input.focus();
  input.select();

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!applyPacketEdit(packet, field, input.value)) return;
    state.currentPacket = packet;
    renderPacket(packet);
    renderCategoryPicker();
    els.savePacket.textContent = `Save to ${categoryLabel(state.selectedCategory)}`;
    notify("Updated");
  });

  form.querySelector(".editor-cancel").addEventListener("click", () => {
    form.remove();
    trigger.hidden = false;
  });
}

function editableFieldValue(packet, field) {
  if (field === "date" || field === "deadline") return toDateTimeLocalValue(packet[field]);
  if (field === "location") return packet.location || "";
  if (field === "amount") return packet.amount || "";
  return packet.title || "";
}

function applyPacketEdit(packet, field, value) {
  const nextValue = value.trim();
  if (field === "date" || field === "deadline") {
    if (!nextValue) {
      packet[field] = null;
    } else {
      const parsed = new Date(nextValue);
      if (Number.isNaN(parsed.getTime())) {
        notify("Enter a valid date");
        return false;
      }
      packet[field] = parsed.toISOString();
    }
  } else if (field === "title") {
    packet.title = tidyTitle(nextValue || "Untitled screenshot");
  } else if (field === "location") {
    packet.location = nextValue || null;
  } else if (field === "amount") {
    packet.amount = nextValue || null;
  }

  packet.confidence = calculateConfidence({
    firstDate: packet.date ? new Date(packet.date) : null,
    deadline: packet.deadline ? new Date(packet.deadline) : null,
    location: packet.location,
    amount: packet.amount,
    title: packet.title,
    checklist: packet.checklist,
  });
  return true;
}

function toDateTimeLocalValue(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 16);
}
function categoryLabel(id) {
  return (categories.find((category) => category.id === id) || categories[categories.length - 1]).label;
}

function formatDate(value) {
  if (!value) return "Not found";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function googleCalendarUrl(packet) {
  const date = packet.date ? new Date(packet.date) : new Date(packet.deadline || Date.now());
  const end = new Date(date.getTime() + 60 * 60 * 1000);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: packet.title,
    dates: `${toCalendarStamp(date)}/${toCalendarStamp(end)}`,
    details: packetToBrief(packet),
    location: packet.location || "",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function packetToBrief(packet) {
  return [
    packet.title,
    `Category: ${categoryLabel(packet.category)}`,
    `Date: ${formatDate(packet.date)}`,
    `Deadline: ${formatDate(packet.deadline)}`,
    `Place: ${packet.location || "Not found"}`,
    packet.amount ? `Value: ${packet.amount}` : null,
    "To do:",
    ...packet.checklist.map((item) => `- ${item}`),
  ].filter(Boolean).join("\n");
}

function toCalendarStamp(date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[char]);
}

function notify(message) {
  if (state.toastTimer) window.clearTimeout(state.toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add("show");
  state.toastTimer = window.setTimeout(() => {
    els.toast.classList.remove("show");
    state.toastTimer = null;
  }, 1400);
}

init();




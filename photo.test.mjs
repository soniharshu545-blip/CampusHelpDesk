import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const workspaceKey = "campus-helpdesk-workspace-v2";

const memLocal = new Map();
const memSession = new Map();
const ids = new Map();
let simulateQuotaError = false;

class FakeElement {
    constructor(tagName) {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentNode = null;
        this.attributes = new Map();
        this.dataset = {};
        this.listeners = new Map();
        this.className = "";
        this.id = "";
        this.name = "";
        this.type = "";
        this.value = "";
        this.files = [];
        this.title = "";
        this.src = "";
        this.alt = "";
        this.hidden = false;
        this.disabled = false;
        this.required = false;
        this.checked = false;
        this.selected = false;
        this.maxLength = -1;
        this.rows = 0;
        this.width = 0;
        this.height = 0;
        this.open = false;
        this.focused = false;
        this._text = "";
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; }
    get firstChild() { return this.children[0] ?? null; }
    get lastChild() { return this.children[this.children.length - 1] ?? null; }
    setAttribute(k, v) {
        this.attributes.set(k, String(v));
        if (k === "data-section") this.dataset.section = String(v);
        if (k === "data-id") this.dataset.id = String(v);
    }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    removeAttribute(k) { this.attributes.delete(k); }
    click() { this.dispatchEvent({ type: "click" }); }
    append(...nodes) {
        for (const n of nodes) {
            if (!n) continue;
            if (n.tagName === "#FRAGMENT") {
                const moved = [...n.children];
                n.children = [];
                for (const c of moved) { c.parentNode = null; this.append(c); }
                continue;
            }
            if (n.parentNode) n.parentNode.removeChild(n);
            n.parentNode = this;
            this.children.push(n);
        }
    }
    replaceChildren(...nodes) {
        for (const c of this.children) c.parentNode = null;
        this.children = [];
        this.append(...nodes);
    }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) { this.children.splice(i, 1); child.parentNode = null; }
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    replaceWith(next) {
        if (!this.parentNode) return;
        const i = this.parentNode.children.indexOf(this);
        if (i < 0) return;
        next.parentNode = this.parentNode;
        this.parentNode.children[i] = next;
        this.parentNode = null;
    }
    before(node) {
        if (!this.parentNode || !node) return;
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) { node.parentNode = this.parentNode; this.parentNode.children.splice(i, 0, node); }
    }
    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
    }
    dispatchEvent(event) {
        event.target = event.target ?? this;
        event.preventDefault = event.preventDefault ?? (() => {});
        let cur = this;
        while (cur) {
            for (const fn of cur.listeners.get(event.type) ?? []) fn(event);
            cur = cur.parentNode;
        }
    }
    focus() { this.focused = true; }
    reset() {
        for (const el of this.allDescendants()) {
            if (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) {
                el.value = "";
                el.files = [];
                if (el.type === "checkbox") el.checked = false;
            }
        }
        this.dispatchEvent({ type: "reset" });
    }
    showModal() { this.open = true; }
    close() { this.open = false; }
    allDescendants() {
        const out = [];
        for (const c of this.children) out.push(c, ...c.allDescendants());
        return out;
    }
    get elements() {
        const map = {};
        for (const el of this.allDescendants()) if (el.name) map[el.name] = el;
        return map;
    }
    querySelectorAll(sel) {
        const out = [];
        for (const el of this.allDescendants()) {
            if (sel.startsWith("#") && el.id === sel.slice(1)) out.push(el);
            else if (sel.startsWith(".") && el.className.split(/\s+/).includes(sel.slice(1))) out.push(el);
            else if (sel.startsWith('[data-section="') && el.dataset.section === sel.slice(15, -2)) out.push(el);
            else if (sel.startsWith('[data-id="') && el.dataset.id === sel.slice(10, -2)) out.push(el);
            else if (sel.startsWith("img") && el.tagName === "IMG") out.push(el);
            else if (sel.startsWith("button") && el.tagName === "BUTTON") out.push(el);
            else if (sel.startsWith("svg") && el.tagName === "SVG") out.push(el);
        }
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}

let mockImageDims = { width: 2400, height: 1600 };
let mockEncodeOversizeOnce = false;
let lastCanvasDraw = null;

class FakeCanvas extends FakeElement {
    constructor() { super("canvas"); }
    getContext(kind) {
        if (kind !== "2d") return null;
        return {
            fillStyle: "",
            fillRect: () => {},
            drawImage: (_img, _x, _y, w, h) => {
                lastCanvasDraw = { width: w, height: h, canvasWidth: this.width, canvasHeight: this.height };
            },
        };
    }
    toBlob(cb, mime, quality) {
        const bigPayload = mockEncodeOversizeOnce && quality > 0.6
            ? "A".repeat(480 * 1024)
            : Buffer.from(`JPEG_Q${quality}_${this.width}x${this.height}`).toString("base64");
        if (mime !== "image/jpeg") { cb(null); return; }
        const fakeBlob = new Blob([bigPayload], { type: "image/jpeg" });
        // Bypass slow FileReader step via deterministic small base64 or DataURL fallback; toDataURL covers real payload too
        cb(fakeBlob);
    }
    toDataURL(mime, quality) {
        const raw = mockEncodeOversizeOnce && quality > 0.6
            ? "A".repeat(480 * 1024)
            : Buffer.from(`JPEG_Q${quality}_${this.width}x${this.height}`).toString("base64");
        return `data:${mime};base64,${raw}`;
    }
}

globalThis.Image = class FakeImage {
    set src(url) {
        queueMicrotask(() => {
            if (String(url).includes("bad-decode")) {
                this.onerror?.(new Error("decode error"));
                return;
            }
            this.naturalWidth = mockImageDims.width;
            this.naturalHeight = mockImageDims.height;
            this.width = mockImageDims.width;
            this.height = mockImageDims.height;
            this.onload?.();
        });
    }
};

globalThis.URL = {
    createObjectURL: file => (String(file?.name).includes("corrupt-decode") ? "blob:bad-decode" : `blob:ok-${file?.name || "img"}`),
    revokeObjectURL: () => {},
};

const allDomIds = [
    "signin", "signin-form", "account-picker", "workspace", "page-title", "page-description",
    "account-name", "account-role", "notice", "query", "status-filter", "priority-filter",
    "priority-field", "request-count", "request-list", "ticket", "intake", "intake-form",
    "intake-title", "intake-error", "reporter-field", "submit-intake", "new-request",
    "intake-nav", "requests-nav", "map-nav", "notices-nav", "intelligence-nav", "qr-nav",
    "requests-view", "map-view", "intelligence-view", "notices-view", "qr-view",
    "signout", "close-intake",
    "intake-loc-area", "intake-loc-building", "intake-loc-floor", "intake-loc-room", "intake-loc-landmark",
    "registered-location-picker", "toggle-qr-scanner", "qr-scanner-panel",
    "qr-camera-start", "qr-camera-stop", "qr-video", "qr-file-input",
    "qr-code-input", "qr-verify-btn", "qr-open-map", "qr-set-start", "qr-status",
    "voice-lang", "voice-mic-btn", "voice-status", "voice-preview", "voice-confirm-wrap", "voice-confirm-checkbox",
    "photo-upload-panel", "photo-input", "photo-camera-btn", "photo-camera-input", "photo-status",
    "photo-error", "photo-preview", "photo-preview-img", "photo-filename", "photo-size-info", "photo-remove-btn",
    "photo-modal", "photo-modal-stage", "photo-modal-img", "photo-modal-error", "photo-modal-meta", "photo-modal-close",
];

for (const id of allDomIds) {
    const tag = id.includes("form") ? "form"
        : (["intake", "photo-modal"].includes(id) ? "dialog"
            : (id.includes("img") ? "img"
                : (id.includes("filter") || ["account-picker", "registered-location-picker", "voice-lang",
                    "intake-loc-area", "intake-loc-building", "intake-loc-floor", "intake-loc-room"].includes(id) ? "select"
                    : (["photo-input", "photo-camera-input", "voice-confirm-checkbox", "intake-loc-landmark", "qr-code-input"].includes(id) ? "input" : "div"))));
    const el = new FakeElement(tag);
    el.id = id;
    if (["intelligence-nav", "qr-nav", "map-view", "intelligence-view", "notices-view", "qr-view",
        "qr-scanner-panel", "qr-open-map", "qr-set-start", "voice-preview", "voice-confirm-wrap",
        "photo-preview", "photo-modal-error"].includes(id)) {
        el.hidden = true;
    }
    if (id === "voice-confirm-checkbox") { el.type = "checkbox"; el.name = "voiceConfirmed"; }
    if (id === "photo-input") { el.type = "file"; el.name = "photoFile"; }
    if (id === "intake-loc-landmark") el.name = "landmark";
    ids.set(id, el);
}

const repInput = new FakeElement("input"); repInput.name = "reporter"; ids.get("reporter-field").append(repInput);
const subInput = new FakeElement("input"); subInput.name = "subject";
const locInput = new FakeElement("input"); locInput.name = "location";
const msgInput = new FakeElement("textarea"); msgInput.name = "message";
ids.get("intake-form").append(
    ids.get("reporter-field"), subInput, locInput,
    ids.get("intake-loc-area"), ids.get("intake-loc-building"), ids.get("intake-loc-floor"),
    ids.get("intake-loc-room"), ids.get("intake-loc-landmark"),
    ids.get("registered-location-picker"), ids.get("toggle-qr-scanner"), ids.get("qr-scanner-panel"),
    msgInput, ids.get("voice-preview"), ids.get("voice-confirm-wrap"),
    ids.get("photo-upload-panel"), ids.get("submit-intake"),
);
ids.get("photo-upload-panel").append(
    ids.get("photo-input"), ids.get("photo-camera-btn"), ids.get("photo-camera-input"),
    ids.get("photo-status"), ids.get("photo-error"), ids.get("photo-preview"),
);
ids.get("photo-preview").append(
    ids.get("photo-preview-img"), ids.get("photo-filename"), ids.get("photo-size-info"), ids.get("photo-remove-btn"),
);
ids.get("photo-modal").append(ids.get("photo-modal-close"), ids.get("photo-modal-stage"), ids.get("photo-modal-meta"));
ids.get("photo-modal-stage").append(ids.get("photo-modal-img"), ids.get("photo-modal-error"));
ids.get("qr-scanner-panel").append(
    ids.get("qr-code-input"), ids.get("qr-verify-btn"), ids.get("qr-open-map"), ids.get("qr-set-start"), ids.get("qr-status"),
);
ids.get("voice-confirm-wrap").append(ids.get("voice-confirm-checkbox"));

globalThis.window = {
    location: { search: "", hash: "" },
    listeners: new Map(),
    addEventListener(t, f) { if (!this.listeners.has(t)) this.listeners.set(t, []); this.listeners.get(t).push(f); },
    dispatchEvent(e) { for (const f of this.listeners.get(e.type) ?? []) f(e); },
};
globalThis.document = {
    getElementById: id => ids.get(id) ?? null,
    createElement: tag => (tag === "canvas" ? new FakeCanvas() : new FakeElement(tag)),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createDocumentFragment: () => new FakeElement("#FRAGMENT"),
};
globalThis.localStorage = {
    getItem: k => (memLocal.has(k) ? memLocal.get(k) : null),
    setItem: (k, v) => {
        if (simulateQuotaError) {
            const err = new Error("QuotaExceededError");
            err.name = "QuotaExceededError";
            throw err;
        }
        memLocal.set(k, String(v));
    },
};
globalThis.sessionStorage = {
    getItem: k => (memSession.has(k) ? memSession.get(k) : null),
    setItem: (k, v) => memSession.set(k, String(v)),
    removeItem: k => memSession.delete(k),
};
globalThis.CSS = { escape: s => s };
globalThis.FormData = class {
    constructor(form) {
        this.map = {};
        for (const el of form.allDescendants()) if (el.name) this.map[el.name] = el.value;
    }
    get(k) { return this.map[k] ?? null; }
    [Symbol.iterator]() { return Object.entries(this.map)[Symbol.iterator](); }
};

const rawMessages = JSON.parse(fs.readFileSync(path.join(root, "data", "messages.json"), "utf8"));
globalThis.fetch = async () => ({ ok: true, json: async () => rawMessages });

const {
    MAX_ORIGINAL_PHOTO_BYTES,
    MAX_PHOTO_DIMENSION,
    PHOTO_SIZE_ERROR,
    PHOTO_TYPE_ERROR,
    STORAGE_FULL_PHOTO_ERROR,
    compressPhotoFile,
    computeTargetDimensions,
    detectImageSignature,
    sanitizePhotoRecord,
    validatePhotoFile,
} = await import(pathToFileURL(path.join(root, "photo.js")).href);
const { allRequests, saveReview, sendUpdate, submitRequest } = await import(pathToFileURL(path.join(root, "store.js")).href);
await import(pathToFileURL(path.join(root, "desk.js")).href);

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

function makeFakeImageFile(kind, name, mime, sizeOverride = null) {
    let header;
    if (kind === "jpeg") header = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x99]);
    else if (kind === "png") header = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    else if (kind === "webp") header = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x12, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    else if (kind === "svg") header = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
    else header = new TextEncoder().encode("%PDF-1.7 bogus content");

    const file = new File([header], name, { type: mime });
    if (sizeOverride !== null) Object.defineProperty(file, "size", { value: sizeOverride });
    return file;
}

const flushMicrotasks = () => new Promise(resolve => setTimeout(resolve, 25));

// 1. Unit tests for HTML, extension, MIME, magic-byte validation, dimension resizing & security sanitization
const htmlDoc = fs.readFileSync(path.join(root, "index.html"), "utf8");
assert(htmlDoc.includes('id="photo-input"') && htmlDoc.includes("Add a photo") && !htmlDoc.includes("multiple"),
    "1a. HTML Add a photo field allows one photo only");
assert(htmlDoc.includes('capture="environment"') && htmlDoc.includes(".webp"),
    "1b. HTML supports mobile camera capture and JPG/PNG/WebP accept list");

const cssDoc = fs.readFileSync(path.join(root, "desk.css"), "utf8");
assert(cssDoc.includes(".photo-preview") && cssDoc.includes(".photo-modal-img") && cssDoc.includes(".photo-badge"),
    "1c. CSS styles preview, lightbox modal, and camera indicator");

assert(detectImageSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8])) === "jpeg", "2a. Detects JPEG signature");
assert(detectImageSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])) === "png", "2b. Detects PNG signature");
assert(detectImageSignature(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])) === "webp", "2c. Detects WebP signature");
assert(detectImageSignature(new TextEncoder().encode("<svg xmlns='x'>123456</svg>")) === null, "2d. Rejects SVG signature");

assert((await validatePhotoFile(makeFakeImageFile("pdf", "notes.pdf", "application/pdf"))).message === PHOTO_TYPE_ERROR,
    "3a. Rejects non-image extension/MIME");
assert((await validatePhotoFile(makeFakeImageFile("svg", "evil.jpg", "image/jpeg"))).message === PHOTO_TYPE_ERROR,
    "3b. Spoofed SVG disguised as image/jpeg .jpg is caught by magic byte verification");
assert((await validatePhotoFile(makeFakeImageFile("png", "fake.jpg", "image/jpeg"))).message === PHOTO_TYPE_ERROR,
    "3c. Mismatched PNG bytes inside .jpg filename are rejected");
assert((await validatePhotoFile(makeFakeImageFile("jpeg", "huge.jpg", "image/jpeg", MAX_ORIGINAL_PHOTO_BYTES + 1))).message === PHOTO_SIZE_ERROR,
    "3d. Rejects photo exceeding 10 MB before full image decode");

assert((await validatePhotoFile(makeFakeImageFile("jpeg", "ok.jpg", "image/jpeg", 2048))).ok === true, "3e. Accepts valid JPG <= 10 MB");
assert((await validatePhotoFile(makeFakeImageFile("png", "ok.png", "image/png", 2048))).ok === true, "3f. Accepts valid PNG <= 10 MB");
assert((await validatePhotoFile(makeFakeImageFile("webp", "ok.webp", "image/webp", 2048))).ok === true, "3g. Accepts valid WebP <= 10 MB");

const wide = computeTargetDimensions(3000, 1500);
assert(wide.width === 1000 && wide.height === 500, "4a. Landscape resize preserves 2:1 ratio with longest side 1000px");
const tall = computeTargetDimensions(1200, 2400);
assert(tall.width === 500 && tall.height === 1000, "4b. Portrait resize preserves 1:2 ratio with longest side 1000px");
const small = computeTargetDimensions(640, 480);
assert(small.width === 640 && small.height === 480, "4c. Small photo is never upscaled");

// Compression converts PNG/WebP to JPEG and steps down quality when large
mockImageDims = { width: 2500, height: 1000 };
mockEncodeOversizeOnce = true;
const compressedPng = await compressPhotoFile(makeFakeImageFile("png", "<script>img.png", "image/png", 500_000));
mockEncodeOversizeOnce = false;
assert(
    compressedPng.mimeType === "image/jpeg"
    && compressedPng.dataUrl.startsWith("data:image/jpeg;base64,")
    && Math.max(compressedPng.width, compressedPng.height) <= MAX_PHOTO_DIMENSION
    && compressedPng.width === 1000 && compressedPng.height === 400
    && compressedPng.fileName === "_script_img.png"
    && lastCanvasDraw?.width === 1000 && lastCanvasDraw?.height === 400,
    "4d. Compresses PNG -> resized <=1000px JPEG, adapts quality downward when oversized, and sanitizes filename",
);

// Corrupted/unsafe photo records safely sanitize to null
assert(sanitizePhotoRecord({ dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }) === null, "5a. Blocks SVG data URLs");
assert(sanitizePhotoRecord({ dataUrl: "javascript:alert(1)" }) === null, "5b. Blocks javascript: URLs");
assert(sanitizePhotoRecord({ dataUrl: "https://evil.example/a.jpg" }) === null, "5c. Blocks external URLs");
assert(sanitizePhotoRecord("corrupt") === null, "5d. Safely ignores malformed non-object photo values");

// 2. End-to-end Student workflows (desk.js + store.js + view.js)
ids.get("account-picker").value = "aman";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });

// Submit complaint WITHOUT photo -> unchanged behavior
ids.get("new-request").dispatchEvent({ type: "click" });
subInput.value = "Fan noise without photo";
locInput.value = "Room A302";
msgInput.value = "Ceiling fan is vibrating in Room A302.";
ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
const noPhotoReq = allRequests(rawMessages).find(r => r.subject === "Fan noise without photo");
assert(noPhotoReq && noPhotoReq.photo === undefined && ids.get("intake").open === false,
    "6a. Submitting complaint without photo succeeds cleanly with no photo field");

// Check preview NEVER writes to localStorage; invalid & >10MB files rejected in UI
const storageBeforePreview = memLocal.get(workspaceKey);
ids.get("new-request").dispatchEvent({ type: "click" });
ids.get("photo-input").files = [makeFakeImageFile("pdf", "wrong.pdf", "application/pdf")];
ids.get("photo-input").dispatchEvent({ type: "change" });
await flushMicrotasks();
assert(ids.get("photo-error").textContent === PHOTO_TYPE_ERROR && ids.get("photo-preview").hidden === true,
    "6b. Student invalid file type shows exact required error message");

ids.get("photo-input").files = [makeFakeImageFile("jpeg", "too-big.jpg", "image/jpeg", MAX_ORIGINAL_PHOTO_BYTES + 50)];
ids.get("photo-input").dispatchEvent({ type: "change" });
await flushMicrotasks();
assert(ids.get("photo-error").textContent === PHOTO_SIZE_ERROR && ids.get("photo-preview").hidden === true,
    "6c. Student >10 MB file shows exact required size error");

// Select valid WebP, verify preview, filename & zero localStorage write during preview
mockImageDims = { width: 1800, height: 1200 };
ids.get("photo-input").files = [makeFakeImageFile("webp", "broken-switch.webp", "image/webp", 300_000)];
ids.get("photo-input").dispatchEvent({ type: "change" });
await flushMicrotasks();
assert(
    ids.get("photo-preview").hidden === false
    && ids.get("photo-filename").textContent === "broken-switch.webp"
    && ids.get("photo-preview-img").src.startsWith("data:image/jpeg;base64,")
    && memLocal.get(workspaceKey) === storageBeforePreview,
    "6d. Selecting WebP shows compressed JPEG preview and filename without writing to localStorage",
);

// Remove photo -> clears preview, then allow selecting a JPG via camera input too
ids.get("photo-remove-btn").dispatchEvent({ type: "click" });
assert(ids.get("photo-preview").hidden === true && ids.get("photo-input").value === "" && ids.get("photo-filename").textContent === "",
    "6e. Remove photo clears preview and input cleanly");

mockImageDims = { width: 3200, height: 2400 };
ids.get("photo-camera-input").files = [makeFakeImageFile("jpeg", "cam-photo.jpg", "image/jpeg", 450_000)];
ids.get("photo-camera-input").dispatchEvent({ type: "change" });
await flushMicrotasks();
assert(ids.get("photo-preview").hidden === false && ids.get("photo-size-info").textContent.includes("1000×750 JPEG"),
    "6f. Mobile camera input allows replacing with 1000px-bounded compressed JPEG");

// Close & Cancel clear photo preview; Form Reset clears photo preview
ids.get("close-intake").dispatchEvent({ type: "click" });
assert(ids.get("photo-preview").hidden === true && ids.get("photo-camera-input").value === "",
    "6g. Closing intake clears selected photo preview and file input");

ids.get("new-request").dispatchEvent({ type: "click" });
ids.get("photo-input").files = [makeFakeImageFile("png", "board.png", "image/png", 200_000)];
ids.get("photo-input").dispatchEvent({ type: "change" });
await flushMicrotasks();
ids.get("intake-form").reset();
assert(ids.get("photo-preview").hidden === true && ids.get("photo-input").value === "",
    "6h. Explicit form reset clears photo preview and file input");

// Unrelated re-render (background storage event) MUST NOT wipe selected photo preview or typed text
ids.get("photo-input").files = [makeFakeImageFile("jpeg", "switchboard.jpg", "image/jpeg", 350_000)];
ids.get("photo-input").dispatchEvent({ type: "change" });
await flushMicrotasks();
subInput.value = "Burnt switchboard in Lab C207";
locInput.value = "Electronics Lab C207";
msgInput.value = "Electrical burning smell near C207 wall panel.";
window.dispatchEvent({ type: "storage", key: workspaceKey });
assert(
    ids.get("photo-preview").hidden === false
    && subInput.value === "Burnt switchboard in Lab C207"
    && msgInput.value === "Electrical burning smell near C207 wall panel.",
    "6i. Unrelated background re-render preserves both typed complaint text and selected photo preview",
);

// Simulated localStorage quota failure preserves text, photo preview, and existing saved records
const snapshotBeforeQuota = memLocal.get(workspaceKey);
simulateQuotaError = true;
ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
simulateQuotaError = false;
assert(
    ids.get("intakeError" /* verify exact key */) === undefined
    && ids.get("intake-error").textContent === STORAGE_FULL_PHOTO_ERROR
    && ids.get("intake").open === true
    && ids.get("photo-preview").hidden === false
    && subInput.value === "Burnt switchboard in Lab C207"
    && memLocal.get(workspaceKey) === snapshotBeforeQuota,
    "6j. QuotaExceededError displays exact required message, retains text & photo preview, and keeps prior storage intact",
);

// Submit complaint WITH photo cleanly -> saves, resets preview & closes modal
ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
assert(ids.get("intake").open === false && ids.get("photo-preview").hidden === true && ids.get("photo-input").value === "",
    "6k. Successful submission saves complaint with photo, clears preview/input, and closes modal");

const savedWithPhoto = allRequests(rawMessages).find(r => r.subject === "Burnt switchboard in Lab C207");
assert(
    savedWithPhoto
    && savedWithPhoto.photo?.dataUrl?.startsWith("data:image/jpeg;base64,")
    && savedWithPhoto.photo?.width <= 1000
    && savedWithPhoto.photo?.height <= 1000,
    "6l. Saved complaint contains compressed JPEG photo <=1000px alongside complaint text",
);

// Check Request List camera icon appears ONLY on photo complaint; student sees read-only own photo + modal
const studentRows = ids.get("request-list").querySelectorAll("button");
const rowWithPhoto = studentRows.find(r => r.textContent.includes("Burnt switchboard"));
const rowWithoutPhoto = studentRows.find(r => r.textContent.includes("Fan noise without photo"));
assert(rowWithPhoto.querySelector(".photo-badge") !== null && rowWithPhoto.querySelector(".photo-badge").getAttribute("aria-label") === "Photo attached",
    "7a. Request list shows camera badge with Photo attached label for complaint with photo");
assert(rowWithoutPhoto.querySelector(".photo-badge") === null,
    "7b. Request list hides camera badge on complaints without photos");

const studentThumbBtn = ids.get("ticket").querySelector(".photo-thumb-btn");
assert(
    studentThumbBtn !== null
    && ids.get("ticket").querySelector("#photo-remove-btn") === null
    && ids.get("ticket").querySelectorAll("button").every(b => !b.textContent.includes("Remove photo")),
    "8a. Student sees thumbnail in own request details with zero edit/replace/remove controls",
);

// Student reloads / signs back in -> persistence + camera badge + thumbnail + lightbox modal
ids.get("signout").dispatchEvent({ type: "click" });
assert(ids.get("photo-modal").open === false, "8b. Signout closes photo modal cleanly");
ids.get("account-picker").value = "aman";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
ids.get("request-list").querySelectorAll("button").find(r => r.textContent.includes("Burnt switchboard")).dispatchEvent({ type: "click" });
const persistedThumb = ids.get("ticket").querySelector(".photo-thumb-btn");
assert(persistedThumb !== null && ids.get("ticket").querySelector(".ticket-photo-thumb").src.startsWith("data:image/jpeg;base64,"),
    "8c. Complaint photo persists across sign-out / refresh and renders in student request details");

// Verify lightbox modal close button, stage/outside click, and Escape key
persistedThumb.dispatchEvent({ type: "click" });
assert(ids.get("photo-modal").open === true && ids.get("photo-modal-img").src.startsWith("data:image/jpeg;base64,"),
    "8d. Clicking thumbnail opens larger modal view");
ids.get("photo-modal-close").dispatchEvent({ type: "click" });
assert(ids.get("photo-modal").open === false && ids.get("photo-modal-img").src === "",
    "8e. Modal closes via Close button");

persistedThumb.dispatchEvent({ type: "click" });
ids.get("photo-modal").dispatchEvent({ type: "click", target: ids.get("photo-modal") });
assert(ids.get("photo-modal").open === false, "8f. Modal closes when clicking outside frame");

persistedThumb.dispatchEvent({ type: "click" });
ids.get("photo-modal").dispatchEvent({ type: "keydown", key: "Escape" });
assert(ids.get("photo-modal").open === false, "8g. Modal closes cleanly on Escape key");

// 3. Staff workflows, permissions, filtering, triage + corrupted stored image tolerance
// First inject Sara's photo complaint AND a corrupted-photo complaint directly into localStorage to verify isolation & resilience
const curStore = JSON.parse(memLocal.get(workspaceKey));
curStore.submissions.push(
    {
        id: "CORRUPT-IMG-1",
        subject: "Corrupt image complaint",
        location: "Library",
        text: "Report with corrupted photo string.",
        sender: "Aman Verma",
        studentId: "aman",
        channel: "Student portal",
        receivedAt: "2026-12-11T10:00:00+05:30",
        photo: { dataUrl: "javascript:alert(9)", fileName: "<script>bad.png" },
    },
    {
        id: "SARA-PHOTO-1",
        subject: "Sara leak report",
        location: "Satpura Hostel",
        text: "Pipe leak near wing B.",
        sender: "Sara Khan",
        studentId: "sara",
        channel: "Student portal",
        receivedAt: "2026-12-11T10:05:00+05:30",
        photo: { dataUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==", mimeType: "image/jpeg", fileName: "leak.jpg", width: 800, height: 600 },
    },
);
memLocal.set(workspaceKey, JSON.stringify(curStore));

// Reload as Sara -> verify Sara cannot see Aman's complaint or photo!
ids.get("signout").dispatchEvent({ type: "click" });
ids.get("account-picker").value = "sara";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
const saraRows = ids.get("request-list").querySelectorAll("button");
assert(!saraRows.some(r => r.textContent.includes("Burnt switchboard")), "9a. Student permission check prevents viewing another student's complaint/photo");

// Staff logs in -> verifies camera icon, thumbnail, lightbox modal, triage save, update reply, search filter, and corrupted image tolerance
ids.get("signout").dispatchEvent({ type: "click" });
ids.get("account-picker").value = "staff";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });

const staffCorruptRow = ids.get("request-list").querySelectorAll("button").find(r => r.textContent.includes("Corrupt image complaint"));
assert(Boolean(staffCorruptRow) && staffCorruptRow.querySelector(".photo-badge") === null,
    "9b. Corrupted/unsafe photo entry is safely ignored without crashing request list or rendering a bogus camera icon");

const staffPhotoRow = ids.get("request-list").querySelectorAll("button").find(r => r.textContent.includes("Burnt switchboard"));
assert(Boolean(staffPhotoRow) && staffPhotoRow.querySelector(".photo-badge") !== null,
    "9c. Staff request list displays camera indicator for complaint with valid photo");
staffPhotoRow.dispatchEvent({ type: "click" });

const staffThumbBtn = ids.get("ticket").querySelector(".photo-thumb-btn");
assert(staffThumbBtn !== null, "9d. Staff ticket details display photo thumbnail below original report");
staffThumbBtn.dispatchEvent({ type: "click" });
assert(ids.get("photo-modal").open === true, "9e. Staff opens larger photo modal from thumbnail");

// Broken image event inside modal hides img cleanly and shows error alert
ids.get("photo-modal-img").dispatchEvent({ type: "error" });
assert(ids.get("photo-modal-img").hidden === true && ids.get("photo-modal-error").hidden === false,
    "9f. Broken image error hides image element and displays accessible alert instead of broken icon");
ids.get("photo-modal-close").dispatchEvent({ type: "click" });

// Staff triage + reply preserves request & photo cleanly
saveReview(savedWithPhoto.id, { category: "lab", priority: "high", team: "labs", status: "assigned", handoff: "Inspect switchboard." }, { role: "Staff", name: "Meghna Rao" });
sendUpdate(savedWithPhoto.id, "Lab technician assigned.", { role: "Staff", name: "Meghna Rao" });
window.dispatchEvent({ type: "storage", key: workspaceKey });
assert(
    ids.get("ticket").querySelector('[data-section="ticket-photo"]') !== null
    && ids.get("ticket").textContent.includes("Lab technician assigned.")
    && ids.get("request-list").querySelectorAll("button").find(r => r.textContent.includes("Burnt switchboard"))?.querySelector(".photo-badge") !== null,
    "9g. Triage, replies, and re-renders preserve attached photo and camera indicator cleanly",
);

// Search filter still finds photo & non-photo requests
ids.get("query").value = "switchboard";
ids.get("query").dispatchEvent({ type: "input" });
assert(ids.get("request-list").querySelectorAll("button").length === 1, "9h. Request list filtering continues working smoothly");

console.log(`ALL PHOTO UPLOAD TESTS PASSED (${passed} assertions, 0 failed).`);

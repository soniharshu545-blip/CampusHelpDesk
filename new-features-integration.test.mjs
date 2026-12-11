import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const memLocal = new Map();
const memSession = new Map();
const ids = new Map();

class FakeEl {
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
        this.open = false;
        this.focused = false;
        this._text = "";
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; }
    setAttribute(k, v) {
        this.attributes.set(k, String(v));
        if (k === "data-section") this.dataset.section = String(v);
        if (k === "data-id") this.dataset.id = String(v);
        if (k === "data-location-code") this.dataset.locationCode = String(v);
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
            else if (sel === "button" && el.tagName === "BUTTON") out.push(el);
            else if (sel === "form" && el.tagName === "FORM") out.push(el);
            else if (sel === "input[type='radio']" && el.tagName === "INPUT" && el.type === "radio") out.push(el);
        }
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}

const domIds = [
    "signin", "signin-form", "account-picker", "workspace", "page-title", "page-description",
    "account-name", "account-role", "notice", "query", "status-filter", "priority-filter",
    "priority-field", "request-count", "request-list", "ticket", "intake", "intake-form",
    "intake-title", "intake-error", "reporter-field", "submit-intake", "new-request",
    "intake-nav", "requests-nav", "map-nav", "notices-nav",
    "voting-nav", "workorders-nav", "lostfound-nav", "queue-nav", "helpexchange-nav",
    "intelligence-nav", "qr-nav",
    "requests-view", "map-view", "intelligence-view", "notices-view",
    "voting-view", "workorders-view", "lostfound-view", "queue-view", "helpexchange-view", "qr-view",
    "signout", "close-intake", "theme-toggle", "signin-theme-toggle",
    "intake-loc-area", "intake-loc-building", "intake-loc-floor", "intake-loc-room", "intake-loc-landmark",
    "registered-location-picker", "toggle-qr-scanner", "qr-scanner-panel",
    "qr-camera-start", "qr-camera-stop", "qr-video", "qr-file-input",
    "qr-code-input", "qr-verify-btn", "qr-open-map", "qr-set-start", "qr-status",
    "voice-lang", "voice-mic-btn", "voice-status", "voice-preview", "voice-confirm-wrap", "voice-confirm-checkbox",
    "photo-upload-panel", "photo-input", "photo-camera-btn", "photo-camera-input", "photo-status",
    "photo-error", "photo-preview", "photo-preview-img", "photo-filename", "photo-size-info", "photo-remove-btn",
    "photo-modal", "photo-modal-stage", "photo-modal-img", "photo-modal-error", "photo-modal-meta", "photo-modal-close",
];

for (const id of domIds) {
    const tag = id.includes("form") ? "form"
        : (["intake", "photo-modal"].includes(id) ? "dialog"
            : (id.includes("img") ? "img"
                : (id.includes("filter") || ["account-picker", "registered-location-picker", "voice-lang",
                    "intake-loc-area", "intake-loc-building", "intake-loc-floor", "intake-loc-room"].includes(id) ? "select"
                    : (["photo-input", "photo-camera-input", "voice-confirm-checkbox", "intake-loc-landmark", "qr-code-input"].includes(id) ? "input" : "div"))));
    const el = new FakeEl(tag);
    el.id = id;
    if (id.endsWith("-view") && id !== "requests-view") el.hidden = true;
    ids.set(id, el);
}

const repInput = new FakeEl("input"); repInput.name = "reporter"; ids.get("reporter-field").append(repInput);
const subInput = new FakeEl("input"); subInput.name = "subject";
const locInput = new FakeEl("input"); locInput.name = "location";
const msgInput = new FakeEl("textarea"); msgInput.name = "message";
ids.get("intake-form").append(
    ids.get("reporter-field"), subInput, locInput,
    ids.get("intake-loc-area"), ids.get("intake-loc-building"), ids.get("intake-loc-floor"),
    ids.get("intake-loc-room"), ids.get("intake-loc-landmark"),
    ids.get("registered-location-picker"), ids.get("toggle-qr-scanner"), ids.get("qr-scanner-panel"),
    msgInput, ids.get("voice-preview"), ids.get("voice-confirm-wrap"), ids.get("photo-upload-panel"), ids.get("submit-intake"),
);
ids.get("photo-modal").append(ids.get("photo-modal-close"), ids.get("photo-modal-stage"), ids.get("photo-modal-meta"));
ids.get("photo-modal-stage").append(ids.get("photo-modal-img"), ids.get("photo-modal-error"));

const docRoot = new FakeEl("html");
globalThis.window = {
    location: { search: "", hash: "" },
    listeners: new Map(),
    addEventListener(t, f) { if (!this.listeners.has(t)) this.listeners.set(t, []); this.listeners.get(t).push(f); },
    dispatchEvent(e) { for (const f of this.listeners.get(e.type) ?? []) f(e); },
};
globalThis.document = {
    documentElement: docRoot,
    getElementById: id => ids.get(id) ?? null,
    createElement: tag => new FakeEl(tag),
    createElementNS: (_ns, tag) => new FakeEl(tag),
    createDocumentFragment: () => new FakeEl("#FRAGMENT"),
};
globalThis.localStorage = {
    getItem: k => (memLocal.has(k) ? memLocal.get(k) : null),
    setItem: (k, v) => memLocal.set(k, String(v)),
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

const { createWorkOrder } = await import(pathToFileURL(path.join(root, "work-orders.js")).href);
const { saveRepairProof } = await import(pathToFileURL(path.join(root, "repair-proof.js")).href);
const { allRequests } = await import(pathToFileURL(path.join(root, "store.js")).href);
await import(pathToFileURL(path.join(root, "desk.js")).href);

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

const staffActor = { id: "staff", name: "Meghna Rao", role: "Staff" };

// 1. Static security & CSS responsiveness audit across ALL new feature modules
const newModules = [
    "storage-utils.js", "voting.js", "voting-view.js", "work-orders.js", "work-orders-view.js",
    "repair-proof.js", "lost-found.js", "lost-found-view.js", "staff-queue.js", "queue-view.js",
    "help-exchange.js", "help-exchange-view.js",
];
for (const file of newModules) {
    const src = fs.readFileSync(path.join(root, file), "utf8");
    assert(!/innerHTML\s*=/.test(src), `Security: ${file} uses zero innerHTML assignments`);
    assert(!/from\s+["']node:/.test(src), `Browser ESM: ${file} uses zero Node built-ins`);
}
const css = fs.readFileSync(path.join(root, "desk.css"), "utf8");
assert(css.includes(".proof-pair-grid") && css.includes("@media (max-width: 650px)"),
    "Responsive CSS collapses side-by-side repair proof photos cleanly on mobile");

// 2. End-to-End Student -> Staff -> Student Workflow across all 6 integrated views in desk.js
ids.get("account-picker").value = "aman";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });

// Student navigates across every new section cleanly
for (const [navId, viewId] of [
    ["voting-nav", "voting-view"],
    ["workorders-nav", "workorders-view"],
    ["lostfound-nav", "lostfound-view"],
    ["queue-nav", "queue-view"],
    ["helpexchange-nav", "helpexchange-view"],
]) {
    ids.get(navId).dispatchEvent({ type: "click" });
    assert(ids.get(viewId).hidden === false && ids.get("requests-view").hidden === true,
        `Navigation switches cleanly to ${viewId}`);
}

// Help Exchange CTA opens Official Intake without auto-submitting
const reportEmergencyBtn = ids.get("helpexchange-view").querySelectorAll("button").find(b => b.textContent.includes("Report urgent issue"));
assert(Boolean(reportEmergencyBtn), "Help Exchange renders non-emergency escalation button");
reportEmergencyBtn.dispatchEvent({ type: "click" });
assert(ids.get("intake").open === true, "Help Exchange urgent escalation button opens Helpdesk intake dialog");

// Student submits a complaint cleanly
subInput.value = "Broken study lamp socket";
locInput.value = "Neelkanth Hostel Room 217";
msgInput.value = "Wall socket loose in Room 217.";
ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
const amanCmp = allRequests(rawMessages).find(r => r.subject === "Broken study lamp socket");
assert(Boolean(amanCmp), "Complaint submitted successfully inside integrated workspace");

// Staff logs in -> creates Work Order + attaches Before & After proof -> opens complaint location on Map!
ids.get("signout").dispatchEvent({ type: "click" });
for (const viewId of ["voting-view", "workorders-view", "lostfound-view", "queue-view", "helpexchange-view"]) {
    assert(ids.get(viewId).hidden === true && ids.get(viewId).children.length === 0,
        `Signout clears ${viewId} cleanly`);
}

ids.get("account-picker").value = "staff";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
const woId = createWorkOrder({
    complaintId: amanCmp.id,
    title: "Tighten socket plate in Room 217",
    assignee: "Electrician Desk",
    team: "facilities",
    priority: "medium",
    deadline: "2026-12-12",
}, staffActor, { complaint: amanCmp });

saveRepairProof({
    workOrderId: woId,
    complaintId: amanCmp.id,
    beforePhoto: { dataUrl: "data:image/jpeg;base64,QUFB", fileName: "before.jpg", width: 400, height: 300 },
    afterPhoto: { dataUrl: "data:image/jpeg;base64,QkJC", fileName: "after.jpg", width: 400, height: 300 },
    workSummary: "Replaced faceplate and verified safe voltage.",
}, staffActor);

// Staff opens Work Orders view and jumps to Campus Map directly from the Work Order!
ids.get("workorders-nav").dispatchEvent({ type: "click" });
assert(ids.get("workorders-view").textContent.includes(woId) && ids.get("workorders-view").textContent.includes("Replaced faceplate"),
    "Integrated Work Orders view displays linked proof summary cleanly");

const woMapBtn = ids.get("workorders-view").querySelectorAll("button").find(b => b.textContent.includes("Open location on Map"));
assert(Boolean(woMapBtn), "Work order renders Campus Map navigation button");
woMapBtn.dispatchEvent({ type: "click" });
assert(ids.get("map-view").hidden === false && ids.get("map-view").textContent.includes("Neelkanth Hostel Room 217"),
    "Opening Work Order location launches Campus Map Intelligence on Room 217 cleanly");

// Student signs back in -> inspects own complaint details -> sees Work Order + Before/After proof + Milestone + Lightbox + Verification Feedback!
ids.get("signout").dispatchEvent({ type: "click" });
ids.get("account-picker").value = "aman";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
ids.get("request-list").querySelectorAll("button").find(b => b.textContent.includes("Broken study lamp socket")).dispatchEvent({ type: "click" });

const ticketEl = ids.get("ticket");
assert(
    ticketEl.querySelector('[data-section="ticket-workorders"]') !== null
    && ticketEl.querySelector('[data-section="ticket-repair-proof"]') !== null
    && ticketEl.querySelector('[data-section="journey"]').textContent.includes("Repair proof")
    && ticketEl.querySelectorAll(".proof-thumb").length === 2,
    "Student request details integrate linked Work Order, Complaint Journey milestones, and side-by-side Repair Proof",
);

// Enlarge proof photo in #photo-modal
ticketEl.querySelectorAll(".proof-thumb").forEach(() => {});
const enlargeBtn = ticketEl.querySelector('[data-section="ticket-repair-proof"]').querySelector(".photo-thumb-btn");
enlargeBtn.dispatchEvent({ type: "click" });
assert(ids.get("photo-modal").open === true && ids.get("photo-modal-img").src === "data:image/jpeg;base64,QUFB",
    "Clicking repair proof thumbnail opens enlarged lightbox photo modal");
ids.get("photo-modal-close").dispatchEvent({ type: "click" });
assert(ids.get("photo-modal").open === false, "Repair proof photo modal closes cleanly");

// Student Desk Queue -> Map integration
ids.get("queue-nav").dispatchEvent({ type: "click" });
const queueMapBtn = ids.get("queue-view").querySelectorAll("button").find(b => b.textContent.includes("Open desk on Campus Map"));
assert(Boolean(queueMapBtn), "Staff Queue renders desk Campus Map navigation link");
queueMapBtn.dispatchEvent({ type: "click" });
assert(ids.get("map-view").hidden === false && ids.get("map-view").textContent.includes("Common Room"),
    "Staff Queue links directly to registered office desk pin on Campus Map");

console.log(`ALL SIX-FEATURE END-TO-END INTEGRATION TESTS PASSED (${passed} assertions, 0 failed).`);

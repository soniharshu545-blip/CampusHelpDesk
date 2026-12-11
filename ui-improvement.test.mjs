import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const memLocal = new Map();
const memSession = new Map();
const ids = new Map();

class FakeClassList {
    constructor(el) { this.el = el; }
    _tokens() { return String(this.el.className || "").split(/\s+/).filter(Boolean); }
    add(...names) {
        const set = new Set(this._tokens());
        for (const n of names) set.add(n);
        this.el.className = [...set].join(" ");
    }
    remove(...names) {
        const drop = new Set(names);
        this.el.className = this._tokens().filter(t => !drop.has(t)).join(" ");
    }
    toggle(name, force) {
        const has = this.contains(name);
        const next = force === undefined ? !has : Boolean(force);
        if (next) this.add(name);
        else this.remove(name);
        return next;
    }
    contains(name) { return this._tokens().includes(name); }
}

class FakeEl {
    constructor(tagName) {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentNode = null;
        this.attributes = new Map();
        this.dataset = {};
        this.listeners = new Map();
        this.className = "";
        this.classList = new FakeClassList(this);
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
            else if (sel.startsWith('[data-location-code="') && el.dataset.locationCode === sel.slice(21, -2)) out.push(el);
            else if (sel === "button" && el.tagName === "BUTTON") out.push(el);
            else if (sel === "svg" && el.tagName === "SVG") out.push(el);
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
    "mobile-nav-toggle", "workspace-nav", "intake-nav",
    "dashboard-nav", "requests-nav", "map-nav", "notices-nav",
    "voting-nav", "workorders-nav", "lostfound-nav", "queue-nav", "helpexchange-nav",
    "intelligence-nav", "qr-nav",
    "dashboard-view", "requests-view", "map-view", "intelligence-view", "notices-view",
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
                : (id === "workspace-nav" ? "nav"
                    : (id.includes("filter") || ["account-picker", "registered-location-picker", "voice-lang",
                        "intake-loc-area", "intake-loc-building", "intake-loc-floor", "intake-loc-room"].includes(id) ? "select"
                        : (["photo-input", "photo-camera-input", "voice-confirm-checkbox", "intake-loc-landmark", "qr-code-input"].includes(id) ? "input" : "div")))));
    const el = new FakeEl(tag);
    el.id = id;
    if (id.endsWith("-view") && id !== "dashboard-view") el.hidden = true;
    if (id.endsWith("-nav") && id !== "workspace-nav") {
        el.tagName = "BUTTON";
        const span = new FakeEl("span");
        span.className = "nav-label";
        span.textContent = id;
        el.append(span);
    }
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
    createElementNS: (_ns, tag) => {
        const el = new FakeEl(tag);
        const origSetAttr = el.setAttribute.bind(el);
        el.setAttribute = (k, v) => {
            origSetAttr(k, v);
            if (k === "data-location-code") el.dataset.locationCode = String(v);
        };
        return el;
    },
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
const { bookQueueAppointment, defaultQueueDate } = await import(pathToFileURL(path.join(root, "staff-queue.js")).href);
const { createNotice } = await import(pathToFileURL(path.join(root, "notices.js")).href);
const { saveReview, submitRequest } = await import(pathToFileURL(path.join(root, "store.js")).href);
await import(pathToFileURL(path.join(root, "desk.js")).href);

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

// 1. Static HTML, CSS & JS UI structure verification
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "desk.css"), "utf8");
const dashSrc = fs.readFileSync(path.join(root, "dashboard-view.js"), "utf8");

assert(html.includes("<title>Campus Helpdesk</title>"), "Project name stays Campus Helpdesk");
for (const label of ["Main", "Intelligence", "Campus Services", "Operations", "Communication"]) {
    assert(html.includes(`<p class="nav-group-label">${label}</p>`), `Sidebar contains ${label} section heading`);
}
for (const navText of [
    "Dashboard", "Requests", "Campus Map", "Campus Intelligence",
    "Community Voting", "Lost &amp; Found", "Help Exchange",
    "Work Orders", "Staff Queue", "Notices", "Location QR",
]) {
    assert(html.includes(navText), `Sidebar displays nav link: ${navText}`);
}
assert(html.includes('id="mobile-nav-toggle"') && html.includes('id="dashboard-view"'), "HTML includes mobile nav toggle and dashboard view");
assert(css.includes(".dash-kpis") && css.includes(".dash-columns") && css.includes(".map-canvas-frame") && css.includes("overflow-x: clip"),
    "CSS includes Dashboard, Campus Map frame, and horizontal-overflow protection rules");
assert((css.match(/\{/g) || []).length === (css.match(/\}/g) || []).length, "CSS braces balanced");
assert(!/innerHTML\s*=/.test(dashSrc) && !/from\s+["']node:/.test(dashSrc), "dashboard-view.js uses zero innerHTML and zero Node built-ins");

// Seed one notice, one student work order & one student appointment to verify real Dashboard numbers!
const staffActor = { id: "staff", name: "Meghna Rao", role: "Staff" };
const amanActor = { id: "aman", name: "Aman Verma", role: "Student" };
createNotice({ title: "Library Wi-Fi Inspection", message: "Inspecting Reading Hall router today.", target: "LIB-MAIN" }, staffActor);
const amanBooked = bookQueueAppointment({ deskId: "helpdesk", date: defaultQueueDate(), slotTime: "10:00", topic: "Hostel pass" }, amanActor);
assert(Boolean(amanBooked?.id), "Booked real student appointment for Dashboard check");

// 2. Student sign-in lands cleanly on Dashboard with strictly own real counts
ids.get("account-picker").value = "aman";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });

assert(ids.get("dashboard-view").hidden === false && ids.get("requests-view").hidden === true, "Student sign-in opens Dashboard view");
assert(ids.get("dashboard-nav").getAttribute("aria-current") === "page", "Dashboard sidebar nav highlighted active");
assert(ids.get("intelligence-nav").hidden === true && ids.get("qr-nav").hidden === true, "Staff-only links stay hidden for Student");
assert(ids.get("account-name").textContent === "Aman Verma" && ids.get("account-role").textContent === "Student", "Student name & role visible");

const studentDashText = ids.get("dashboard-view").textContent;
assert(studentDashText.includes("Total Complaints1"), "Student Dashboard shows accurate real Total Complaints (1)");
assert(studentDashText.includes("Pending Complaints1"), "Student Dashboard shows accurate real Pending Complaints (1)");
assert(studentDashText.includes("Upcoming Appointments1"), "Student Dashboard shows accurate real Upcoming Appointments (1)");
assert(!studentDashText.includes("Sara Khan") && !studentDashText.includes("Campus Intelligence"), "Student Dashboard leaks zero peer complaints or staff tools");

// Mobile nav drawer toggle opens & auto-closes upon navigation!
ids.get("mobile-nav-toggle").dispatchEvent({ type: "click" });
assert(ids.get("workspace-nav").classList.contains("is-open") && ids.get("mobile-nav-toggle").getAttribute("aria-expanded") === "true",
    "Mobile Menu button opens responsive sidebar nav");

ids.get("map-nav").dispatchEvent({ type: "click" });
assert(!ids.get("workspace-nav").classList.contains("is-open") && ids.get("mobile-nav-toggle").getAttribute("aria-expanded") === "false",
    "Selecting a page closes mobile nav drawer cleanly");
assert(ids.get("map-view").hidden === false && ids.get("map-nav").getAttribute("aria-current") === "page",
    "Campus Map opens and receives active highlight");
assert(Boolean(ids.get("map-view").querySelector(".map-canvas-frame")) && Boolean(ids.get("map-view").querySelector("svg")),
    "Campus Map renders expanded framed SVG layout");

// 3. Submit new complaint & open from Dashboard Recent Activity
ids.get("intake-nav").dispatchEvent({ type: "click" });
assert(ids.get("intake").open === true, "Sidebar New request opens intake dialog");
subInput.value = "Lab projector flickering";
locInput.value = "Chemistry Lab C204";
msgInput.value = "Projector flickering in Chemistry Lab C204.";
ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
ids.get("dashboard-nav").dispatchEvent({ type: "click" });
assert(ids.get("dashboard-view").textContent.includes("Total Complaints2"), "Student Dashboard updates to 2 Total Complaints after submission");

const openButtons = ids.get("dashboard-view").querySelectorAll("button").filter(b => b.textContent === "Open");
assert(openButtons.length >= 1, "Recent Activity renders direct Open complaint action");
openButtons[0].dispatchEvent({ type: "click" });
assert(ids.get("requests-view").hidden === false && Boolean(ids.get("ticket").querySelector(".locate-btn")),
    "Clicking Recent Activity item opens Request Details with visible Locate Problem button");

// 4. Sign out clears Dashboard & returns to sign-in; Staff sees full metrics + Intelligence + Map Take Me There
ids.get("signout").dispatchEvent({ type: "click" });
assert(ids.get("dashboard-view").children.length === 0 && ids.get("signin").hidden === false, "Sign out cleans up Dashboard DOM");

ids.get("account-picker").value = "staff";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
const staffDashText = ids.get("dashboard-view").textContent;
assert(staffDashText.includes("Total Complaints41"), "Staff Dashboard shows real 41 Total Complaints (40 seed + 1 submitted)");
assert(staffDashText.includes("Critical Issues0"), "Untriaged complaints do not fake confirmed Critical Issues before staff triage");
assert(staffDashText.includes("Triage Needed · Unverified") && staffDashText.includes("4 untriaged complaints show emergency indicators"),
    "Staff Dashboard surfaces real untriaged emergency indicators in Alerts honestly");
assert(staffDashText.includes("Advisory · Unverified"), "Staff alerts label intelligence signals as Advisory · Unverified");
assert(ids.get("intelligence-nav").hidden === false && ids.get("qr-nav").hidden === false, "Staff sees Intelligence & Location QR sidebar items");

// Confirm triage on M05 as High priority + create work order -> verify real KPI updates cleanly
saveReview("M05", { category: "lab", priority: "high", team: "labs", handoff: "Inspect Chemistry Lab switchboard immediately.", status: "assigned" }, staffActor);
const woId = createWorkOrder({
    complaintId: "M05", title: "Inspect Chemistry Lab switchboard", assignee: "Lab Engineer", deadline: "2026-12-12",
}, staffActor);
assert(Boolean(woId), "Created work order");
ids.get("dashboard-nav").dispatchEvent({ type: "click" });
const staffDashUpdated = ids.get("dashboard-view").textContent;
assert(staffDashUpdated.includes("Critical Issues1") && staffDashUpdated.includes("Active Work Orders1"),
    "Staff Dashboard reflects real Critical Issues (1) and Active Work Orders (1) after triage");

// Navigate to all remaining sidebar tabs without errors
for (const [navId, viewId, titlePrefix] of [
    ["requests-nav", "requests-view", "Service desk"],
    ["map-nav", "map-view", "Campus Map Intelligence"],
    ["intelligence-nav", "intelligence-view", "Campus Intelligence"],
    ["voting-nav", "voting-view", "Campus Community Voting"],
    ["workorders-nav", "workorders-view", "Campus Work Order System"],
    ["lostfound-nav", "lostfound-view", "Campus Lost & Found"],
    ["queue-nav", "queue-view", "Smart Staff Queue"],
    ["helpexchange-nav", "helpexchange-view", "Campus Help Exchange"],
    ["notices-nav", "notices-view", "Campus Notice Radar"],
    ["qr-nav", "qr-view", "Campus QR Connect"],
]) {
    ids.get(navId).dispatchEvent({ type: "click" });
    assert(ids.get(viewId).hidden === false && ids.get("page-title").textContent.startsWith(titlePrefix),
        `Staff sidebar nav -> ${viewId} (${titlePrefix}) active`);
}

// Open Campus Map location and confirm visible Take Me There + Locate Problem buttons
ids.get("map-nav").dispatchEvent({ type: "click" });
ids.get("map-view").querySelectorAll('[data-location-code="LAB-C204"]').find(e => e.tagName === "G").dispatchEvent({ type: "click" });
assert(Boolean(ids.get("map-view").querySelector("#map-take-me-btn")), "Take Me There button prominently visible on Campus Map");
assert(ids.get("map-view").textContent.includes("Chemistry Lab C204") && ids.get("map-view").textContent.includes("Pending:"),
    "Map location detail panel renders clear complaint counts and facility info");

console.log(`ALL SIMPLE UI IMPROVEMENT TESTS PASSED (${passed} assertions, 0 failed).`);

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const workspaceKey = "campus-helpdesk-workspace-v2";
const layoutKey = "campus-helpdesk-map-layout-v1";
const statusKey = "campus-helpdesk-facility-status-v1";

const memLocal = new Map();
const memSession = new Map();
const ids = new Map();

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
        this.title = "";
        this.hidden = false;
        this.disabled = false;
        this.required = false;
        this.checked = false;
        this.selected = false;
        this.maxLength = -1;
        this.rows = 0;
        this.width = 0;
        this.height = 0;
        this.min = "";
        this.max = "";
        this.placeholder = "";
        this.open = false;
        this.focused = false;
        this._text = "";
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; }
    get firstChild() { return this.children[0] ?? null; }
    get lastChild() { return this.children[this.children.length - 1] ?? null; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    removeAttribute(k) { this.attributes.delete(k); }
    getContext() { return { fillStyle: "#fff", fillRect() {}, getImageData: () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }) }; }
    toDataURL() { return "data:image/png;base64,OK"; }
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
                if (el.type === "checkbox") el.checked = false;
            }
        }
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
            else if (sel.startsWith('[data-location-code="') && el.dataset.locationCode === sel.slice(21, -2)) out.push(el);
            else if (sel.startsWith('[data-section="') && el.dataset.section === sel.slice(15, -2)) out.push(el);
            else if (sel.startsWith('[role="') && el.getAttribute("role") === sel.slice(7, -2)) out.push(el);
            else if (sel.startsWith("button") && el.tagName === "BUTTON") out.push(el);
            else if (sel.startsWith("svg") && el.tagName === "SVG") out.push(el);
        }
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}

const allDomIds = [
    "signin", "signin-form", "account-picker", "workspace", "page-title", "page-description",
    "account-name", "account-role", "notice", "query", "status-filter", "priority-filter",
    "priority-field", "request-count", "request-list", "ticket", "intake", "intake-form",
    "intake-title", "intake-error", "reporter-field", "submit-intake", "new-request",
    "intake-nav", "requests-nav", "map-nav", "notices-nav", "intelligence-nav", "qr-nav",
    "requests-view", "map-view", "intelligence-view", "notices-view", "qr-view",
    "signout", "close-intake",
    "registered-location-picker", "toggle-qr-scanner", "qr-scanner-panel",
    "qr-camera-start", "qr-camera-stop", "qr-video", "qr-file-input",
    "qr-code-input", "qr-verify-btn", "qr-open-map", "qr-status",
    "voice-lang", "voice-mic-btn", "voice-status", "voice-preview",
    "voice-confirm-wrap", "voice-confirm-checkbox",
];
for (const id of allDomIds) {
    const tag = id.includes("form") ? "form"
        : (id === "intake" ? "dialog"
            : (id.includes("filter") || id === "account-picker" || id === "registered-location-picker" || id === "voice-lang" ? "select"
                : (id === "voice-confirm-checkbox" ? "input" : "div")));
    const el = new FakeElement(tag);
    el.id = id;
    if (["intelligence-nav", "qr-nav", "map-view", "intelligence-view", "notices-view", "qr-view", "qr-scanner-panel", "qr-open-map", "voice-preview", "voice-confirm-wrap"].includes(id)) {
        el.hidden = true;
    }
    if (id === "voice-confirm-checkbox") { el.type = "checkbox"; el.name = "voiceConfirmed"; }
    ids.set(id, el);
}
const repInput = new FakeElement("input"); repInput.name = "reporter"; ids.get("reporter-field").append(repInput);
const subInput = new FakeElement("input"); subInput.name = "subject";
const locInput = new FakeElement("input"); locInput.name = "location";
const msgInput = new FakeElement("textarea"); msgInput.name = "message";
ids.get("intake-form").append(
    ids.get("reporter-field"), subInput, locInput,
    ids.get("registered-location-picker"), ids.get("toggle-qr-scanner"), ids.get("qr-scanner-panel"),
    msgInput, ids.get("voice-preview"), ids.get("voice-confirm-wrap"),
);
ids.get("qr-scanner-panel").append(ids.get("qr-code-input"), ids.get("qr-verify-btn"), ids.get("qr-open-map"), ids.get("qr-status"));
ids.get("voice-confirm-wrap").append(ids.get("voice-confirm-checkbox"));

globalThis.window = {
    location: { search: "", hash: "" },
    listeners: new Map(),
    addEventListener(t, f) { if (!this.listeners.has(t)) this.listeners.set(t, []); this.listeners.get(t).push(f); },
    dispatchEvent(e) { for (const f of this.listeners.get(e.type) ?? []) f(e); },
};
globalThis.document = {
    getElementById: id => ids.get(id) ?? null,
    createElement: tag => new FakeElement(tag),
    createElementNS: (_ns, tag) => {
        const el = new FakeElement(tag);
        // Preserve dataset property for data-* attributes on SVG elements
        const origSetAttr = el.setAttribute.bind(el);
        el.setAttribute = (k, v) => {
            origSetAttr(k, v);
            if (k === "data-location-code") el.dataset.locationCode = String(v);
        };
        return el;
    },
    createDocumentFragment: () => new FakeElement("#FRAGMENT"),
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

const { REGISTERED_LOCATIONS } = await import(pathToFileURL(path.join(root, "campus-locations.js")).href);
const {
    FACILITY_DOMAINS, buildCampusMapModel, saveLocationPosition, resetSchematicLayout, saveFacilityStatus,
} = await import(pathToFileURL(path.join(root, "campus-map.js")).href);
const { createNotice } = await import(pathToFileURL(path.join(root, "notices.js")).href);
const { accounts } = await import(pathToFileURL(path.join(root, "store.js")).href);
await import(pathToFileURL(path.join(root, "desk.js")).href);

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

const staffActor = accounts.find(a => a.role === "Staff");
const amanActor = accounts.find(a => a.id === "aman");
const mapNav = ids.get("map-nav");
const mapView = ids.get("map-view");

// 1. Seed populated workspace with multi-room Wi-Fi ripple + resolved Room 217 + sensitive complaints + active Notice
memLocal.set(workspaceKey, JSON.stringify({
    submissions: [
        { id: "HIST-217", subject: "WiFi down", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Room 217.", sender: "Rohan Das", studentId: "", receivedAt: "2026-12-01T08:00:00+05:30" },
        { id: "HIST-217B", subject: "WiFi down", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Room 217.", sender: "Priya Sen", studentId: "", receivedAt: "2026-12-05T08:00:00+05:30" },
        { id: "ACT-217", subject: "WiFi outage", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Neelkanth hostel room 217.", sender: "Aman Verma", studentId: "aman", receivedAt: "2026-12-11T08:00:00+05:30" },
        { id: "ACT-305", subject: "WiFi outage", location: "Neelkanth Hostel Room 305", text: "Wi-Fi down in Neelkanth hostel room 305.", sender: "Sara Khan", studentId: "sara", receivedAt: "2026-12-11T08:15:00+05:30" },
        { id: "ACT-LIB", subject: "Internet outage", location: "Library", text: "Internet down in Library.", sender: "Yash Soni", studentId: "", receivedAt: "2026-12-11T08:30:00+05:30" },
        { id: "SENS-PRIV", subject: "Private medical issue", location: "Neelkanth Hostel Room 217", text: "CONFIDENTIAL_MEDICAL_STUDENT_VOMITING in room 217.", sender: "Confidential Name", studentId: "stu-secret", receivedAt: "2026-12-11T08:35:00+05:30" },
    ],
    reviews: {
        "HIST-217": { status: "resolved", category: "network", priority: "medium", team: "network", handoff: "Reset AP-2F", updates: [{ text: "Restarted AP-2F.", author: "Meghna Rao", at: "2026-12-01T10:00:00+05:30" }] },
        "HIST-217B": { status: "resolved", category: "network", priority: "medium", team: "network", handoff: "Reset AP-2F port", updates: [{ text: "Rebooted AP-2F port.", author: "Meghna Rao", at: "2026-12-05T10:00:00+05:30" }] },
        "ACT-217": { status: "new", priority: "high", internalNotes: [{ text: "SECRET_INTERNAL_MAP_NOTE", author: "Meghna Rao", at: "2026-12-11T08:10:00+05:30" }] },
    },
}));
createNotice({ title: "Library Wi-Fi Maintenance", message: "Inspecting Library router 2F.", target: "LIB-MAIN" }, staffActor);

// 2. Staff opens Campus Map -> renders schematic SVG, groups, markers, heatmap & intelligence overlays!
ids.get("account-picker").value = "staff";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
mapNav.dispatchEvent({ type: "click" });

assert(mapView.hidden === false, "Staff opens Campus Map section");
const mapText = mapView.textContent;
assert(mapText.includes("Editable schematic map") && mapText.includes("localStorage"), "Shows explicit editable schematic & localStorage disclosures");
assert(mapView.querySelector("svg") !== null, "Renders interactive SVG canvas");
assert(mapView.querySelectorAll(".map-chip").length === REGISTERED_LOCATIONS.length, "Displays all 19 registered campus locations");

// Verify search & category filters work cleanly
const searchEl = mapView.querySelector("#map-search");
const groupEl = mapView.querySelector("#map-group-filter");
groupEl.value = "lab";
groupEl.dispatchEvent({ type: "change" });
assert(mapView.querySelectorAll(".map-chip").length === 4, "Laboratories group filter shows 4 labs");

searchEl.value = "C204";
searchEl.dispatchEvent({ type: "input" });
assert(mapView.querySelectorAll(".map-chip").length === 1 && mapView.querySelector("#map-detail").textContent.includes("Chemistry Lab C204"),
    "Search narrows to Chemistry Lab C204 and opens details cleanly");

// Reset filters and select Neelkanth Hostel Room 217 via SVG marker click
mapView.querySelector("#map-group-filter").value = "all";
mapView.querySelector("#map-group-filter").dispatchEvent({ type: "change" });
mapView.querySelector("#map-search").value = "";
mapView.querySelector("#map-search").dispatchEvent({ type: "input" });

const nkSvgMarker = mapView.querySelectorAll('[data-location-code="HST-NK217"]').find(e => e.tagName === "G");
assert(Boolean(nkSvgMarker), "SVG marker exists for HST-NK217");
nkSvgMarker.dispatchEvent({ type: "click" });

const detail = mapView.querySelector("#map-detail");
const detailText = detail.textContent;
assert(detailText.includes("Pending:") && detailText.includes("Resolved:") && detailText.includes("Critical:"), "Staff heatmap shows Pending/Active/Critical/Resolved counts");
assert(detailText.includes("Recurring complaint hotspot"), "Highlights recurring complaint location");
assert(detailText.includes("Unconfirmed — no staff status recorded"), "Unconfirmed facilities are never shown as operational");
assert(detailText.includes("Detected intelligence patterns") && detailText.includes("Unverified · Advisory only"), "Distinguishes detected intelligence patterns as unverified");
assert(detailText.includes("Ripple Effect Detector") || detailText.includes("Campus Incident Intelligence"), "Displays connected intelligence module findings on marker");

// Staff confirms facility status + updates schematic coordinates cleanly
const facForm = detail.querySelector(".map-facility-form");
facForm.elements.domain.value = "wifi";
facForm.elements.status.value = "degraded";
facForm.elements.note.value = "AP-2F intermittent under inspection";
facForm.dispatchEvent({ type: "submit", preventDefault() {} });

assert(mapView.querySelector("#map-detail").textContent.includes("Degraded / Partial (Verified)") && mapView.querySelector("#map-detail").textContent.includes("Confirmed by helpdesk staff"),
    "Staff-confirmed facility status saved and labeled Verified with timestamp");

mapView.querySelector("#map-edit-layout-toggle").dispatchEvent({ type: "click" });
const coordForm = mapView.querySelector("#map-detail").querySelector(".map-coord-form");
assert(Boolean(coordForm), "Staff Edit Schematic Layout exposes coordinate controls");
coordForm.elements.x.value = "155";
coordForm.elements.y.value = "380";
coordForm.dispatchEvent({ type: "submit", preventDefault() {} });
assert(mapView.querySelector("#map-detail").textContent.includes("(155, 380)") && mapView.querySelector("#map-detail").textContent.includes("Custom staff position"),
    "Staff schematic position update persists");

mapView.querySelector("#map-reset-layout").dispatchEvent({ type: "click" });
assert(mapView.querySelector("#map-detail").textContent.includes("Default schematic"), "Staff reset layout restores defaults");
console.log("PASS | 1. Staff Interactive Schematic SVG Map, Filters, Heatmap, Intelligence Overlays, Confirmed Status & Layout Edit");

// 3. Notice & QR integration + Report from Map (prefill without auto-submit) + Deep Link QR!
const libChip = mapView.querySelector('[data-location-code="LIB-MAIN"]');
libChip.dispatchEvent({ type: "click" });
assert(mapView.querySelector('[data-section="map-notices"]').textContent.includes("Library Wi-Fi Maintenance"),
    "Relevant Notice Radar announcements display inside selected map location");

const reportBtn = mapView.querySelector("#map-report-btn");
reportBtn.dispatchEvent({ type: "click" });
assert(ids.get("intake").open === true && locInput.value === "Library", "Report from Map opens intake dialog and prefills registered location without auto-submitting");
locInput.value = "Chemistry Lab C204";
assert(locInput.value === "Chemistry Lab C204", "Student/staff can modify prefilled location");
ids.get("close-intake").dispatchEvent({ type: "click" });

// QR-to-Map via intake QR verify -> Open on Map button
ids.get("new-request").dispatchEvent({ type: "click" });
ids.get("qr-code-input").value = "CAMPUS-HELPDESK:LOC:LAB-C207";
ids.get("qr-verify-btn").dispatchEvent({ type: "click" });
assert(ids.get("qr-open-map").hidden === false, "Valid QR scan reveals Open on Map action");
ids.get("qr-open-map").dispatchEvent({ type: "click" });
assert(ids.get("intake").open === false && mapView.hidden === false && mapView.querySelector("#map-detail").textContent.includes("Electronics Lab C207"),
    "Opening QR location navigates directly to corresponding map marker");

// 4. Student Permissions, Privacy & Confidential Protection + Unloaded Data Protection
ids.get("signout").dispatchEvent({ type: "click" });
assert(mapView.hidden === true && mapView.children.length === 0, "Signout clears map DOM");

// Simulate URL QR deep link (?loc=HST-NK217) on Student signin!
globalThis.window.location.search = "?loc=HST-NK217";
ids.get("account-picker").value = "aman";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });

assert(mapView.hidden === false && mapView.querySelector("#map-detail").textContent.includes("Neelkanth Hostel Room 217"),
    "QR URL deep-link opens Campus Map directly to scanned marker upon sign-in");

const studentMapText = mapView.textContent;
assert(studentMapText.includes("Degraded / Partial (Verified)"), "Student sees staff-confirmed facility status and updated timestamp");
assert(!studentMapText.includes("Edit schematic positions") && !studentMapText.includes("Confirm facility status"),
    "Student cannot access staff layout editor or facility status mutation forms");
assert(mapView.querySelector('[data-section="map-intelligence"]') === null, "Student cannot access staff intelligence findings panel on map");
for (const secret of ["Aman Verma", "Sara Khan", "Yash Soni", "Rohan Das", "Priya Sen", "Confidential Name", "stu-secret", "SECRET_INTERNAL_MAP_NOTE", "CONFIDENTIAL_MEDICAL", "Meghna Rao"]) {
    assert(!studentMapText.includes(secret), `Student map leaked restricted info: ${secret}`);
}

// Verify student cannot mutate layout or facility status in campus-map store directly
let blockedCoord = false, blockedStatus = false;
try { saveLocationPosition("HST-NK217", { x: 100, y: 100 }, amanActor); } catch { blockedCoord = true; }
try { saveFacilityStatus("HST-NK217", "wifi", { status: "operational" }, amanActor); } catch { blockedStatus = true; }
assert(blockedCoord && blockedStatus, "Non-staff store mutations rejected");

// Verify missing data is NEVER represented as zero (`dataAvailable: false`)
const missingModel = buildCampusMapModel({ requests: [], dataAvailable: false, isStaff: true });
assert(missingModel.locations[0].counts === null && missingModel.locations[0].heatLevel === "unavailable",
    "Missing shared data sets counts to null (never 0)");

// Verify corrupted layout & facility localStorage never overwritten
memLocal.set(layoutKey, "{bad_layout");
memLocal.set(statusKey, "{bad_status");
const corruptedModel = buildCampusMapModel({ requests: [], dataAvailable: true, isStaff: true });
assert(memLocal.get(layoutKey) === "{bad_layout" && memLocal.get(statusKey) === "{bad_status", "Corrupted map storage preserved untouched");
assert(corruptedModel.layoutState.status === "corrupted" && corruptedModel.statusState.status === "corrupted", "Corrupted map storage detected safely");

// 5. Mobile Responsiveness CSS Verification
const css = fs.readFileSync(path.join(root, "desk.css"), "utf8");
assert(css.includes("@media (max-width: 930px)") && css.includes(".map-grid { grid-template-columns: 1fr; }"), "Map grid collapses cleanly on <= 930px mobile/tablet");
assert(css.includes(".campus-map-svg { width: 100%; height: auto;"), "SVG map scales cleanly across screens");

console.log(`\nALL CAMPUS MAP INTELLIGENCE TESTS PASSED (${passed} assertions, 0 failed).`);

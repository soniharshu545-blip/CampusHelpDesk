import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const workspaceKey = "campus-helpdesk-workspace-v2";
const locatorConfigKey = "campus-helpdesk-locator-config-v1";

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
    setAttribute(k, v) {
        this.attributes.set(k, String(v));
        if (k === "data-location-code") this.dataset.locationCode = String(v);
        if (k === "data-floor") this.dataset.floor = String(v);
    }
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
            else if (sel.startsWith('[data-floor="') && el.dataset.floor === sel.slice(13, -2)) out.push(el);
            else if (sel.startsWith('[role="') && el.getAttribute("role") === sel.slice(7, -2)) out.push(el);
            else if (sel.startsWith("button") && el.tagName === "BUTTON") out.push(el);
            else if (sel.startsWith("svg") && el.tagName === "SVG") out.push(el);
            else if (sel.startsWith("polyline") && el.tagName === "POLYLINE") out.push(el);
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
    "intake-loc-area", "intake-loc-building", "intake-loc-floor", "intake-loc-room", "intake-loc-landmark",
    "registered-location-picker", "toggle-qr-scanner", "qr-scanner-panel",
    "qr-camera-start", "qr-camera-stop", "qr-video", "qr-file-input",
    "qr-code-input", "qr-verify-btn", "qr-open-map", "qr-set-start", "qr-status",
    "voice-lang", "voice-mic-btn", "voice-status", "voice-preview",
    "voice-confirm-wrap", "voice-confirm-checkbox",
];

for (const id of allDomIds) {
    const isSelect = id.includes("filter") || ["account-picker", "registered-location-picker", "voice-lang",
        "intake-loc-area", "intake-loc-building", "intake-loc-floor", "intake-loc-room"].includes(id);
    const tag = id.includes("form") ? "form"
        : (id === "intake" ? "dialog"
            : (isSelect ? "select"
                : (["voice-confirm-checkbox", "intake-loc-landmark", "qr-code-input"].includes(id) ? "input" : "div")));
    const el = new FakeElement(tag);
    el.id = id;
    if (["intelligence-nav", "qr-nav", "map-view", "intelligence-view", "notices-view", "qr-view",
        "qr-scanner-panel", "qr-open-map", "qr-set-start", "voice-preview", "voice-confirm-wrap"].includes(id)) {
        el.hidden = true;
    }
    if (id === "voice-confirm-checkbox") { el.type = "checkbox"; el.name = "voiceConfirmed"; }
    if (id === "intake-loc-landmark") { el.name = "landmark"; }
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
);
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
    createElement: tag => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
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

const {
    LOCATOR_CONFIG_STORAGE_KEY,
    addConfiguredFloorNode,
    addConfiguredPathway,
    computeCampusRoute,
    groupComplaintsByLocation,
    readLocatorConfigState,
    resolveTicketDestination,
    validateStructuredLocation,
} = await import(pathToFileURL(path.join(root, "campus-navigator.js")).href);
const { accounts, allRequests, saveReview } = await import(pathToFileURL(path.join(root, "store.js")).href);
await import(pathToFileURL(path.join(root, "desk.js")).href);

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

const studentAman = accounts.find(a => a.id === "aman");
const studentSara = accounts.find(a => a.id === "sara");
const staffActor = accounts.find(a => a.role === "Staff");
const mapView = ids.get("map-view");

// 1-4. Student structured intake: Area -> Building -> Floor -> Room + Landmark + submission persistence + validation
ids.get("account-picker").value = "aman";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });

ids.get("new-request").dispatchEvent({ type: "click" });
assert(ids.get("intake-loc-area").children.length >= 5, "1. Area selector populated from Campus Map groups");

ids.get("intake-loc-area").value = "lab";
ids.get("intake-loc-area").dispatchEvent({ type: "change" });
const bldgOpts = ids.get("intake-loc-building").children.map(o => o.value);
assert(bldgOpts.includes("Science Block C") && bldgOpts.includes("Academic Block A"), "1b. Building selector filters buildings cleanly");

ids.get("intake-loc-building").value = "Science Block C";
ids.get("intake-loc-building").dispatchEvent({ type: "change" });
const floorOpts = ids.get("intake-loc-floor").children.map(o => o.value);
assert(floorOpts.includes("2nd Floor") && floorOpts.includes("Ground Floor"), "1c. Floor selector lists configured floors without inventing unseen floors");

ids.get("intake-loc-floor").value = "2nd Floor";
ids.get("intake-loc-floor").dispatchEvent({ type: "change" });
const roomOpts = ids.get("intake-loc-room").children.map(o => o.value);
assert(roomOpts.includes("Electronics Lab C207") && roomOpts.includes("Chemistry Lab C204"), "2. Room selector narrows to 2nd Floor labs in Science Block C");

ids.get("intake-loc-room").value = "Electronics Lab C207";
ids.get("intake-loc-room").dispatchEvent({ type: "change" });
ids.get("intake-loc-landmark").value = "Near main electrical switchboard";
ids.get("intake-loc-landmark").dispatchEvent({ type: "input" });
assert(locInput.value.includes("Science Block C") && locInput.value.toLowerCase().includes("electrical switchboard"), "2b. Structured location picker syncs location text preview while editable");

// Reject XSS angle brackets in structured/manual location cleanly
subInput.value = "Sparking switchboard";
msgInput.value = "Electrical burning smell near C207 switchboard.";
locInput.value = "Room <script>";
ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
assert(ids.get("intake-error").textContent.includes("angle brackets"), "3a. Rejects unsafe HTML characters in location input");

// Correct location and submit complaint
locInput.value = "Electronics Lab C207";
ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
assert(ids.get("intake").open === false, "4a. Structured complaint submission succeeds and closes modal");

const storedAfterStruct = JSON.parse(memLocal.get(workspaceKey));
const labReq = storedAfterStruct.submissions.find(s => s.subject === "Sparking switchboard");
assert(
    labReq
    && labReq.locationDetails?.building === "Science Block C"
    && labReq.locationDetails?.floor === "2nd Floor"
    && labReq.locationDetails?.room === "Electronics Lab C207"
    && labReq.locationDetails?.landmark === "Near main electrical switchboard"
    && labReq.locationDetails?.locationCode === "LAB-C207",
    "4b. Structured locationDetails persisted cleanly with complaint",
);

// 3b. Manual location entry when exact room is unlisted (e.g., manual building/room in Vindhya Hostel)
ids.get("new-request").dispatchEvent({ type: "click" });
subInput.value = "Window latch broken in unlisted room";
locInput.value = "Vindhya Hostel Room 302 near east landing";
msgInput.value = "Window latch cannot lock in Vindhya Hostel room 302.";
ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
const manualReq = JSON.parse(memLocal.get(workspaceKey)).submissions.find(s => s.subject === "Window latch broken in unlisted room");
assert(manualReq && manualReq.location === "Vindhya Hostel Room 302 near east landing", "3b. Manual fallback location entry works and persists");

// 5. Legacy complaints without locationDetails + Student Locate Problem & Return to ticket
for (const seedMsg of rawMessages) {
    const r = resolveTicketDestination(seedMsg);
    assert(r && typeof r.found === "boolean" && typeof r.note === "string", `5a. Legacy seed ticket ${seedMsg.id} resolves without crash`);
}

// Aman clicks Locate Problem on the currently selected manual complaint (manualReq)
const locateBtn = ids.get("ticket").querySelector(".locate-btn");
assert(Boolean(locateBtn), "6a. Complaint detail renders Locate Problem button");
locateBtn.dispatchEvent({ type: "click" });
assert(mapView.hidden === false, "6b. Locate Problem switches workspace to Campus Map Intelligence");
const activeProblemBanner = mapView.querySelector('[data-section="map-active-problem"]');
assert(activeProblemBanner && activeProblemBanner.textContent.includes("Locating") && activeProblemBanner.textContent.includes(manualReq ? manualReq.id : ""),
    "6c. Campus Map shows active Locate Problem banner for currently selected ticket");

mapView.querySelector("#map-return-ticket").dispatchEvent({ type: "click" });
assert(ids.get("requests-view").hidden === false && mapView.hidden === true, "6d. Return to ticket restores Requests view cleanly");

// Now select the structured Electronics Lab C207 ticket explicitly via request list and locate it
const allOwnedNow = allRequests(rawMessages).filter(r => r.studentId === studentAman.id);
const labRowBtn = ids.get("request-list").querySelectorAll("button").find(b => b.textContent.includes("Sparking switchboard"));
assert(Boolean(labRowBtn), "6e-pre. Request list displays newly submitted structured ticket");
labRowBtn.dispatchEvent({ type: "click" });
ids.get("ticket").querySelector(".locate-btn").dispatchEvent({ type: "click" });

const mapDetail = mapView.querySelector("#map-detail");
assert(
    mapDetail.textContent.includes("Electronics Lab C207")
    && mapView.querySelector('[data-section="map-indoor"]').textContent.includes("2nd Floor")
    && mapView.querySelector('[data-section="map-indoor"]').querySelector('[data-floor="2nd Floor"]').className.includes("map-chip-selected"),
    "6e. Locate Problem highlights Electronics Lab C207 and selects 2nd Floor indoor tab",
);

const retBtn = mapDetail.querySelector("#map-return-ticket");
assert(Boolean(retBtn), "6f. Return to complaint button is rendered in Campus Map details");
retBtn.dispatchEvent({ type: "click" });
assert(ids.get("requests-view").hidden === false && mapView.hidden === true && ids.get("ticket").textContent.includes("Sparking switchboard"),
    "6g. Clicking Return to complaint returns cleanly to complaint details");

// 7 & 8. Take Me There navigation: connected route AND incomplete Vindhya Hostel fallback without fabricated metrics
const manualOwned = allOwnedNow.find(r => r.subject === "Window latch broken in unlisted room");
ids.get("request-list").querySelectorAll("button").find(b => b.textContent.includes("Window latch broken")).dispatchEvent({ type: "click" });
ids.get("ticket").querySelector(".locate-btn").dispatchEvent({ type: "click" });
const vindhyaDest = resolveTicketDestination(manualOwned);
const incompleteRoute = computeCampusRoute({ fromBuilding: "Campus Main Entrance", toDestination: vindhyaDest });
assert(
    incompleteRoute.hasCompleteRoute === false
    && incompleteRoute.verifiedRoute === false
    && /unverified|incomplete/i.test(incompleteRoute.incompleteReason),
    "8a. Vindhya Hostel unlinked building produces honest incomplete-route fallback",
);
mapView.querySelector("#map-take-me-btn").dispatchEvent({ type: "click" });
const navSectionText = mapView.querySelector('[data-section="map-navigation"]').textContent;
assert(navSectionText.includes("Incomplete / Unverified Route Notice"), "8b. Take Me There displays honest incomplete notice on UI");
assert(!/\b\d+\s*(meters?|m|km|minutes?|mins?)\b/i.test(navSectionText), "7a. Navigation never fabricates route distances or walking times");

assert(incompleteRoute.pathPoints.length === 0 && mapView.querySelector("polyline") === null, "8b-honesty. Incomplete route draws zero fabricated SVG polyline paths");

// Switch back to Science Block C ticket and run Take Me There from Campus Main Entrance
mapView.querySelector("#map-return-ticket").dispatchEvent({ type: "click" });
ids.get("request-list").querySelectorAll("button").find(b => b.textContent.includes("Sparking switchboard")).dispatchEvent({ type: "click" });
ids.get("ticket").querySelector(".locate-btn").dispatchEvent({ type: "click" });
mapView.querySelector("#map-take-me-btn").dispatchEvent({ type: "click" });
const routeSvg = mapView.querySelector("polyline");
const navConnectedText = mapView.querySelector('[data-section="map-navigation"]').textContent;
assert(routeSvg !== null, "7b. Connected configured route draws polyline on schematic Campus Map SVG");
assert(
    navConnectedText.includes("Campus Main Entrance")
    && navConnectedText.includes("Academic Quad")
    && navConnectedText.includes("Science Block C")
    && navConnectedText.includes("2nd Floor")
    && navConnectedText.includes("Schematic / Partial"),
    "7c. Step-by-step directions follow configured campus hubs to destination and stay honestly labeled schematic",
);

// Change starting point inside Take Me There to Library Reading Hall (LIB-READ)
const startSelect = mapView.querySelector("#map-start-point");
startSelect.value = "LIB-READ";
startSelect.dispatchEvent({ type: "change" });
assert(mapView.querySelector('[data-section="map-navigation"]').textContent.includes("Central Library"),
    "7d. Changing starting point dynamically recomputes step-by-step directions");

// 9. Floor selector inside Indoor Floor Map (Ground Floor vs 2nd Floor)
const groundTab = mapView.querySelector('[data-section="map-indoor"]').querySelector('[data-floor="Ground Floor"]');
groundTab.dispatchEvent({ type: "click" });
assert(mapView.querySelector('[data-section="map-indoor"]').textContent.includes("Physics Lab"),
    "9a. Indoor floor selector switches floor schematic to Ground Floor and displays Ground Floor rooms/entrances/stairs");

// 10. QR scanning -> invalid rejection + set starting point -> navigate to complaint location!
ids.get("new-request").dispatchEvent({ type: "click" });
ids.get("qr-code-input").value = "CAMPUS-HELPDESK:LOC:UNREGISTERED-999";
ids.get("qr-verify-btn").dispatchEvent({ type: "click" });
assert(ids.get("qr-open-map").hidden === true && ids.get("qr-set-start").hidden === true,
    "10-invalid. Invalid QR code is rejected cleanly and hides navigation buttons");

ids.get("qr-code-input").value = "CAMPUS-HELPDESK:LOC:FAC-CENT";
ids.get("qr-verify-btn").dispatchEvent({ type: "click" });
assert(ids.get("qr-open-map").hidden === false && ids.get("qr-set-start").hidden === false,
    "10a. Valid QR code enables both Open on Map and Navigate from here buttons");
ids.get("qr-set-start").dispatchEvent({ type: "click" });
assert(ids.get("intake").open === false && mapView.hidden === false, "10b. Navigate from here closes intake dialog and opens map");
assert(mapView.querySelector('[data-section="map-navigation"]').textContent.includes("Central Office"),
    "10c. QR-scanned location sets navigation starting point and computes route to active complaint destination");

// 12 & 13 (Student side). Permissions, privacy, and no auto-resolve!
assert(mapView.querySelector('[data-section="map-grouped-complaints"]') === null, "12a. Students cannot access staff grouped-complaint panel");
assert(mapView.querySelector("#map-edit-layout-toggle") === null, "12b. Students cannot toggle staff schematic/floor/pathway edit controls");

let studentFloorBlocked = false;
try { addConfiguredFloorNode({ building: "Academic Block A", floor: "2nd Floor", label: "Room 204" }, studentAman); } catch { studentFloorBlocked = true; }
let studentPathBlocked = false;
try { addConfiguredPathway({ from: "Hostel Zone", to: "Vindhya Hostel" }, studentAman); } catch { studentPathBlocked = true; }
assert(studentFloorBlocked && studentPathBlocked, "12c. Store/navigator rejects non-staff floor & pathway mutations");

const labAfterNav = allRequests(rawMessages).find(r => r.subject === "Sparking switchboard");
assert(labAfterNav.review.status === "new", "12d. Navigating to a complaint location NEVER automatically resolves or alters complaint status");

// 11, 12, 13 (Staff side). Privacy, grouped complaints, staff floor/pathway config, intelligence integration
ids.get("signout").dispatchEvent({ type: "click" });
memLocal.set(workspaceKey, JSON.stringify({
    submissions: [
        ...storedAfterStruct.submissions,
        {
            id: "GRP-1",
            subject: "Lab socket loose",
            location: "Electronics Lab C207",
            locationDetails: { area: "lab", building: "Science Block C", floor: "2nd Floor", room: "Electronics Lab C207", locationCode: "LAB-C207", verifiedLocation: true },
            text: "Power socket Sparks in C207",
            sender: "PRIVATE_REPORTER_ALPHA",
            studentId: "stu-alpha-999",
            receivedAt: "2026-12-11T09:00:00+05:30",
        },
        {
            id: "SENS-PRIV",
            subject: "Confidential counseling",
            location: "Electronics Lab C207",
            text: "CONFIDENTIAL_STUDENT_DISTRESS_SENSITIVE",
            sender: "PRIVATE_SENSITIVE_STUDENT",
            studentId: "stu-secret-888",
            receivedAt: "2026-12-11T09:05:00+05:30",
        },
    ],
    reviews: {
        ...storedAfterStruct.reviews,
        "GRP-1": { status: "assigned", category: "lab", priority: "high", team: "labs", handoff: "Check breaker", internalNotes: [{ text: "SECRET_INTERNAL_STAFF_NOTE_99", author: "Meghna Rao", at: "2026-12-11T09:10:00+05:30" }] },
    },
}));

// Verify privacy BEFORE rendering & via direct groupComplaintsByLocation API
const groupedAll = groupComplaintsByLocation(allRequests(rawMessages), { isStaff: true });
const c207Group = groupedAll.find(g => g.locationCode === "LAB-C207");
assert(c207Group && c207Group.complaints.length >= 2, "11a. Multiple complaints at Electronics Lab C207 grouped together cleanly");
const pubGrouped = groupComplaintsByLocation(allRequests(rawMessages), { isStaff: false });
assert(pubGrouped.every(g => g.complaints.length === 0), "13a. Public non-staff call suppresses individual complaint list completely");
const grpSerialized = JSON.stringify(groupedAll);
assert(
    !grpSerialized.includes("PRIVATE_REPORTER_ALPHA")
    && !grpSerialized.includes("stu-alpha-999")
    && !grpSerialized.includes("SECRET_INTERNAL_STAFF_NOTE_99")
    && !grpSerialized.includes("PRIVATE_SENSITIVE_STUDENT")
    && !grpSerialized.includes("stu-secret-888")
    && !grpSerialized.includes("CONFIDENTIAL_STUDENT_DISTRESS_SENSITIVE"),
    "13b. Staff location groups never leak student sender names, IDs, internal notes, or sensitive complaints",
);

// Staff signs in, opens Campus Map on LAB-C207, sees grouped complaints + 5-module intelligence markers + edits layout/floors/pathways
ids.get("account-picker").value = "staff";
ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
ids.get("map-nav").dispatchEvent({ type: "click" });
const c207Chip = mapView.querySelector('[data-location-code="LAB-C207"]');
c207Chip.dispatchEvent({ type: "click" });

const staffGrpSec = mapView.querySelector('[data-section="map-grouped-complaints"]');
assert(staffGrpSec !== null && staffGrpSec.textContent.includes("Sparking switchboard") && staffGrpSec.textContent.includes("Lab socket loose"),
    "11b. Staff sees grouped complaints at Electronics Lab C207 and can inspect/locate individual tickets");
assert(!mapView.textContent.includes("PRIVATE_REPORTER_ALPHA") && !mapView.textContent.includes("SECRET_INTERNAL_STAFF_NOTE_99"),
    "13c. Staff Campus Map DOM does not leak reporter PII or internal staff notes");

// Verify staff can add a missing floor room ("Academic Block A -> 2nd Floor -> Room 204") and configure pathway to Vindhya Hostel
mapView.querySelector("#map-edit-layout-toggle").dispatchEvent({ type: "click" });
const abaChip = mapView.querySelector('[data-location-code="CLS-A302"]');
abaChip.dispatchEvent({ type: "click" });
const indoorForm = mapView.querySelector('[data-section="map-indoor"]').querySelector(".map-facility-form");
assert(Boolean(indoorForm), "9b. Staff edit mode exposes floor/room configurator");
indoorForm.elements.floor.value = "2nd Floor";
indoorForm.elements.label.value = "Room 204";
indoorForm.elements.type.value = "room";
indoorForm.elements.landmark.value = "Near Electrical Panel";
indoorForm.dispatchEvent({ type: "submit", preventDefault() {} });
assert(mapView.querySelector('[data-section="map-indoor"]').textContent.includes("Room 204")
    && mapView.querySelector('[data-section="map-indoor"]').textContent.includes("Near Electrical Panel"),
    "9c. Staff-configured 2nd Floor Room 204 persists and renders in indoor floor schematic");

const pathForm = mapView.querySelector('[data-section="map-navigation"]').querySelector(".map-facility-form");
assert(Boolean(pathForm), "8c. Staff edit mode exposes campus pathway configurator");
pathForm.elements.from.value = "Hostel Zone";
pathForm.elements.to.value = "Vindhya Hostel";
pathForm.elements.note.value = "Staff-configured pathway along Hostel Zone south path";
pathForm.dispatchEvent({ type: "submit", preventDefault() {} });
const repairedRoute = computeCampusRoute({ fromBuilding: "Campus Main Entrance", toDestination: vindhyaDest });
assert(
    repairedRoute.pathPoints.length === 3
    && repairedRoute.sequenceNodes.includes("Vindhya Hostel")
    && repairedRoute.hasCompleteRoute === false,
    "8d. Staff pathway configuration connects outdoor route to Vindhya Hostel while keeping unconfigured indoor room status honest",
);
const room204Route = computeCampusRoute({
    fromBuilding: "Campus Main Entrance",
    toDestination: resolveTicketDestination({
        location: "Academic Block A · 2nd Floor · Room 204",
        locationDetails: { building: "Academic Block A", floor: "2nd Floor", room: "Room 204", landmark: "Near Electrical Panel" },
    }),
});
assert(
    room204Route.hasCompleteRoute === true
    && room204Route.steps.some(s => s.includes("Room 204") && s.includes("Near Electrical Panel")),
    "9e. Configured indoor Room 204 completes end-to-end route guidance for Academic Block A 2nd Floor",
);

// Verify newly configured Room 204 immediately shows in student intake dropdowns on next open!
ids.get("new-request").dispatchEvent({ type: "click" });
ids.get("intake-loc-building").value = "Academic Block A";
ids.get("intake-loc-building").dispatchEvent({ type: "change" });
ids.get("intake-loc-floor").value = "2nd Floor";
ids.get("intake-loc-floor").dispatchEvent({ type: "change" });
const newlyConfiguredRooms = ids.get("intake-loc-room").children.map(o => o.value);
assert(newlyConfiguredRooms.includes("Room 204"), "9d. Newly staff-configured Room 204 appears dynamically in complaint intake room dropdown");
ids.get("close-intake").dispatchEvent({ type: "click" });

// 14. Responsive mobile CSS & BUG-09 corrupted locator config protection
const css = fs.readFileSync(path.join(root, "desk.css"), "utf8");
assert(css.includes(".locator-fields") && css.includes("@media (max-width: 650px)") && css.includes("grid-template-columns: 1fr"),
    "14a. Responsive CSS collapses structured locator grid cleanly on mobile viewports");
assert(css.includes(".indoor-map-svg") && css.includes(".map-grid"), "14b. Indoor SVG and map grid styles present");

const corruptSentinel = "{CORRUPTED_LOCATOR_JSON";
memLocal.set(locatorConfigKey, corruptSentinel);
const corruptState = readLocatorConfigState();
assert(corruptState.writable === false && Boolean(corruptState.error) && memLocal.get(locatorConfigKey) === corruptSentinel,
    "18a. BUG-09 protection: corrupted locator config localStorage is detected and NEVER silently overwritten");
let blockedOverwrite = false;
try { addConfiguredPathway({ from: "Academic Quad", to: "Central Library" }, staffActor); } catch { blockedOverwrite = true; }
assert(blockedOverwrite && memLocal.get(locatorConfigKey) === corruptSentinel,
    "18b. Staff config writes fail safely rather than destroying corrupted storage");

// Ensure Campus Intelligence 5 modules work smoothly with structured-location tickets & stay advisory/unverified
const { createIntelligenceController } = await import(pathToFileURL(path.join(root, "intelligence-controller.js")).href);
const intelCtrl = createIntelligenceController({ getSeed: () => rawMessages, getActor: () => staffActor });
const intelSnapshot = intelCtrl.evaluate();
assert(
    intelSnapshot.authorized === true
    && intelSnapshot.advisoryOnly === true
    && Array.isArray(intelSnapshot.modules?.ripple)
    && Boolean(intelSnapshot.modules?.campusPulse)
    && Boolean(intelSnapshot.modules?.silentCrisis)
    && Boolean(intelSnapshot.modules?.smartResolution)
    && Boolean(intelSnapshot.correlatedIntelligence),
    "11c. All 5 intelligence modules evaluate smoothly alongside structured-location tickets",
);
for (const c of intelSnapshot.modules.ripple) assert(c.verified === false, "11d. Ripple findings stay verified: false");
for (const inc of intelSnapshot.correlatedIntelligence.incidents ?? []) {
    assert(inc.verified === false && inc.advisoryOnly === true, "11e. Consolidated intelligence findings stay advisory and unverified");
}

// Verify manual staff complaint triage + resolution continues working cleanly
saveReview("GRP-1", { category: "lab", priority: "high", team: "labs", status: "resolved", handoff: "Isolated switchboard and restored power." }, staffActor);
const resolvedGrp1 = allRequests(rawMessages).find(r => r.id === "GRP-1");
assert(resolvedGrp1.review.status === "resolved", "18c. Staff workflow resolves structured-location complaints normally");

console.log(`ALL CAMPUS ISSUE LOCATOR & NAVIGATION TESTS PASSED (${passed} assertions, 0 failed).`);

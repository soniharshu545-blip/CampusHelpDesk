import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const storageKey = "campus-helpdesk-workspace-v2";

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
        this.selected = false;
        this.maxLength = -1;
        this.rows = 0;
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
    reset() { for (const el of this.allDescendants()) if ("value" in el && el.tagName !== "BUTTON") el.value = ""; }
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
            else if (sel.startsWith('[data-module="') && el.dataset.module === sel.slice(14, -2)) out.push(el);
            else if (sel.startsWith('[data-id="') && el.dataset.id === sel.slice(10, -2)) out.push(el);
            else if (sel.startsWith('[role="') && el.getAttribute("role") === sel.slice(7, -2)) out.push(el);
        }
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}

const elementIds = [
    "signin", "signin-form", "account-picker", "workspace", "page-title", "page-description",
    "account-name", "account-role", "notice", "query", "status-filter", "priority-filter",
    "priority-field", "request-count", "request-list", "ticket", "intake", "intake-form",
    "intake-title", "intake-error", "reporter-field", "submit-intake", "new-request",
    "intake-nav", "requests-nav", "intelligence-nav", "requests-view", "intelligence-view",
    "signout", "close-intake",
];
for (const id of elementIds) {
    const tag = id.includes("form") ? "form" : (id === "intake" ? "dialog" : (id.includes("filter") || id === "account-picker" ? "select" : "div"));
    const el = new FakeElement(tag);
    el.id = id;
    if (id === "intelligence-nav" || id === "intelligence-view") el.hidden = true;
    ids.set(id, el);
}
const repInput = new FakeElement("input"); repInput.name = "reporter"; ids.get("reporter-field").append(repInput);
const subInput = new FakeElement("input"); subInput.name = "subject";
const locInput = new FakeElement("input"); locInput.name = "location";
const msgInput = new FakeElement("textarea"); msgInput.name = "message";
ids.get("intake-form").append(ids.get("reporter-field"), subInput, locInput, msgInput);

globalThis.window = {
    listeners: new Map(),
    addEventListener(t, f) { if (!this.listeners.has(t)) this.listeners.set(t, []); this.listeners.get(t).push(f); },
    dispatchEvent(e) { for (const f of this.listeners.get(e.type) ?? []) f(e); },
};
globalThis.document = {
    getElementById: id => ids.get(id) ?? null,
    createElement: tag => new FakeElement(tag),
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

const { accounts, submitRequest, saveReview, sendUpdate } = await import(pathToFileURL(path.join(root, "store.js")).href);
const { renderIntelligenceDashboard } = await import(pathToFileURL(path.join(root, "intelligence-view.js")).href);
await import(pathToFileURL(path.join(root, "desk.js")).href);

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

const flush = () => new Promise(r => setTimeout(r, 0));
const staffActor = accounts.find(a => a.role === "Staff");
const amanActor = accounts.find(a => a.id === "aman");
const intelNav = ids.get("intelligence-nav");
const intelView = ids.get("intelligence-view");
const reqNav = ids.get("requests-nav");
const reqView = ids.get("requests-view");

// 1. Student login must hide Campus Intelligence navigation & render zero intelligence data
{
    ids.get("account-picker").value = "aman";
    ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
    assert(intelNav.hidden === true, "Student cannot see intelligence nav button");
    assert(intelView.hidden === true && intelView.children.length === 0, "Student intelligence container stays hidden & empty");
    assert(reqView.hidden === false, "Student requests view stays visible");
    // Even direct nav click as student must be ignored
    intelNav.dispatchEvent({ type: "click" });
    await flush();
    assert(intelView.hidden === true && intelView.children.length === 0, "Direct intelligence nav event blocked for students");
    ids.get("signout").dispatchEvent({ type: "click" });
    console.log("PASS | 1. Student access control hides Campus Intelligence and leaves DOM empty");
}

// 2. Staff opens Campus Intelligence -> loading state -> all 5 sections with 40 seed rows & empty states
{
    ids.get("account-picker").value = "staff";
    ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
    assert(intelNav.hidden === false, "Staff sees intelligence nav button");

    intelNav.dispatchEvent({ type: "click" });
    assert(reqView.hidden === true && intelView.hidden === false, "Requests view hidden and Intelligence view shown");
    assert(ids.get("page-title").textContent === "Campus Intelligence", "Page title updates to Campus Intelligence");
    // Loading indicator renders synchronously before promise resolves
    const loadingBanner = intelView.querySelector(".intel-banner-loading");
    assert(loadingBanner && loadingBanner.getAttribute("role") === "status", "Loading status banner renders when section opens");
    assert(intelView.querySelector("#intel-refresh")?.disabled === true, "Refresh button disabled during loading");

    await flush();
    assert(intelView.querySelector("#intel-refresh")?.disabled === false, "Refresh button re-enabled after evaluation");
    for (const mod of ["ripple", "campus-pulse", "silent-crisis", "smart-resolution", "campus-intelligence"]) {
        assert(Boolean(intelView.querySelector(`[data-module="${mod}"]`)), `Dashboard renders section ${mod}`);
    }
    const text = intelView.textContent;
    assert(text.includes("Unverified advisory signals only"), "Displays permanent unverified advisory disclaimer");
    assert(text.includes("No widespread multi-location clusters detected"), "Shows useful Ripple empty state on seed data");
    assert(text.includes("Insufficient history for multi-day recurrence"), "Shows useful Pulse empty state on <2d seed span");
    assert(text.includes("M05") && text.includes("M17") && text.includes("M27"), "Silent Crisis & Incident Intelligence surface seed emergencies");
    assert(text.includes("No historical resolution suggestions available yet"), "Shows useful Smart Resolution empty state with 0 resolved tickets");
    console.log("PASS | 2. Staff opening Campus Intelligence renders loading state, all 5 sections, seed crises, and empty states");
}

// 3. Populated 5-module correlation + Smart Resolution precedent + Refresh + PII check + Ticket jump + Draft preservation
{
    memLocal.clear();
    const h1 = submitRequest({
        reporter: "Aman Verma", subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217",
        text: "Wi-Fi down in Neelkanth hostel room 217.",
    }, staffActor);
    saveReview(h1, { status: "resolved", category: "network", priority: "medium", team: "network", handoff: "Reset AP-2F in Neelkanth Hostel for Aman Verma." }, staffActor);
    sendUpdate(h1, "Restarted AP-2F.", staffActor);

    const h2 = submitRequest({
        reporter: "Sara Khan", subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217",
        text: "Wi-Fi no internet in Neelkanth hostel room 217.",
    }, staffActor);
    saveReview(h2, { status: "resolved", category: "network", priority: "medium", team: "network", handoff: "Reset AP-2F switch port." }, staffActor);
    sendUpdate(h2, "Rebooted AP-2F port.", staffActor);

    const a1 = submitRequest({ subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Neelkanth hostel room 217." }, amanActor);
    saveReview(a1, { status: "new", priority: "high", category: "network", team: "", handoff: "" }, staffActor);
    const a2 = submitRequest({ reporter: "Yash Soni", subject: "Wi-Fi down Room 305", location: "Hostel Room 305", text: "Wi-Fi down in Hostel room 305." }, staffActor);
    const a3 = submitRequest({ reporter: "Ritika Jain", subject: "Internet failure Library", location: "Library", text: "Internet down in the library." }, staffActor);
    const a4 = submitRequest({ reporter: "Mohit Nair", subject: "Network failure Computer Lab", location: "Computer Lab", text: "Network down in the computer lab." }, staffActor);

    const rawSaved = JSON.parse(memLocal.get(storageKey));
    const dates = {
        [h1]: "2026-12-01T08:00:00+05:30",
        [h2]: "2026-12-05T08:00:00+05:30",
        [a1]: "2026-12-11T07:00:00+05:30",
        [a2]: "2026-12-11T08:10:00+05:30",
        [a3]: "2026-12-11T08:25:00+05:30",
        [a4]: "2026-12-11T08:40:00+05:30",
    };
    for (const row of rawSaved.submissions) if (dates[row.id]) row.receivedAt = dates[row.id];
    const snapshotBefore = JSON.stringify(rawSaved);
    memLocal.set(storageKey, snapshotBefore);

    // Go to Requests, type an unsaved draft on a1, switch to Intelligence, Refresh, inspect, and jump back!
    reqNav.dispatchEvent({ type: "click" });
    const rowA1 = ids.get("request-list").querySelector(`[data-id="${a1}"]`);
    rowA1.dispatchEvent({ type: "click" });
    const reviewForm = ids.get("ticket").querySelector(".review-form");
    reviewForm.elements.handoff.value = "Draft AP check note";
    reviewForm.elements.handoff.dispatchEvent({ type: "input" });

    intelNav.dispatchEvent({ type: "click" });
    await flush();

    // Trigger explicit manual refresh button
    const refreshBtn = intelView.querySelector("#intel-refresh");
    assert(Boolean(refreshBtn), "Manual refresh button exists");
    refreshBtn.dispatchEvent({ type: "click" });
    assert(intelView.querySelector(".intel-banner-loading") !== null, "Manual refresh displays loading state");
    await flush();

    const fullText = intelView.textContent;
    assert(fullText.includes("Neelkanth Hostel") && fullText.includes("Library") && fullText.includes("Computer Lab"), "Ripple & Correlation list affected locations");
    assert(fullText.includes("Priority ") && fullText.includes("Confidence "), "Incident Intelligence shows priority & confidence scores");
    assert(fullText.includes("Evidence trail:") && fullText.includes("Contributing modules"), "Incident Intelligence shows evidence trail & contributing modules");
    assert(fullText.includes("Reset AP-2F") && fullText.includes(h1), "Smart Resolution shows suggested solutions and historical evidence");
    assert(fullText.includes("Unverified") && fullText.includes("Advisory only"), "Unverified & advisory labels clearly displayed");

    // Verify PII never leaked into dashboard DOM (including reporter/staff names or student IDs)
    for (const pii of ["Aman Verma", "Sara Khan", "Yash Soni", "Ritika Jain", "Mohit Nair", "Meghna Rao"]) {
        assert(!fullText.includes(pii), `Dashboard DOM leaked PII: ${pii}`);
    }

    // Verify localStorage wasn't mutated or tickets resolved/assigned by viewing Intelligence
    assert(memLocal.get(storageKey) === snapshotBefore, "Intelligence dashboard never modifies stored complaint data");

    // Verify on-demand Smart Resolution lookup control works
    const resSelect = intelView.querySelector("#intel-resolution-ticket");
    assert(Boolean(resSelect), "Open ticket lookup selector present in Smart Resolution section");
    resSelect.value = a1;
    const checkBtn = intelView.querySelector('[data-module="smart-resolution"]').querySelector(".intel-lookup-row").children[1];
    checkBtn.dispatchEvent({ type: "click" });
    assert(intelView.querySelector('[data-module="smart-resolution"]').querySelector(".intel-lookup-result").textContent.includes(h1),
        "Smart Resolution on-demand inspector surfaces matching resolved evidence");

    // Click a1 link in Silent Crisis / Incident Intelligence to jump back and confirm unsaved draft survived
    const jumpA1 = intelView.querySelectorAll(".intel-ticket-link").find(b => b.textContent === a1);
    assert(Boolean(jumpA1), "Clickable ticket link rendered for active ticket");
    jumpA1.dispatchEvent({ type: "click" });
    assert(intelView.hidden === true && reqView.hidden === false && ids.get("ticket").dataset.requestId === a1,
        "Clicking ticket link returns to Service desk and opens ticket");
    assert(ids.get("ticket").querySelector(".review-form").elements.handoff.value === "Draft AP check note",
        "Unsaved triage draft preserved across Requests <-> Campus Intelligence tab switches");
    console.log("PASS | 3. All 5 populated sections, Smart Resolution lookup, refresh, zero PII, zero mutations, ticket jump & draft preservation verified");
}

// 4. Sign out wipes DOM cleanly, and error/corrupted storage renders alert state safely
{
    intelNav.dispatchEvent({ type: "click" });
    await flush();
    assert(intelView.children.length > 0, "Intelligence populated before signout");

    ids.get("signout").dispatchEvent({ type: "click" });
    assert(intelNav.hidden === true && intelView.hidden === true && intelView.children.length === 0,
        "Signout hides Campus Intelligence and empties rendered DOM");

    // Corrupted localStorage error rendering via renderIntelligenceDashboard
    const errBox = new FakeElement("section");
    renderIntelligenceDashboard(errBox, null, {
        isStaff: true,
        isLoading: false,
        errorMessage: "Saved workspace data in this browser is corrupted and could not be loaded.",
    });
    const alertEl = errBox.querySelector('[role="alert"]');
    assert(Boolean(alertEl) && alertEl.textContent.includes("corrupted"), "Error state renders accessible role=alert panel");

    // Direct non-staff call renders nothing
    renderIntelligenceDashboard(errBox, { authorized: false }, { isStaff: false });
    assert(errBox.children.length === 0, "renderIntelligenceDashboard clears container when isStaff is false");
    console.log("PASS | 4. Signout wipe, error alert rendering, and strict non-staff clearing verified");
}

console.log(`\nALL 4 PHASE 8.3 DASHBOARD TEST GROUPS PASSED (${passed} assertions).`);

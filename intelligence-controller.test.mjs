import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const storageKey = "campus-helpdesk-workspace-v2";
const sessionKey = "campus-helpdesk-demo-account";

// Setup lightweight browser-like globals so store.js and desk.js can both be tested against real seed/storage.
const memLocal = new Map();
const memSession = new Map();
let ids = new Map();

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
        this.hidden = false;
        this.disabled = false;
        this.required = false;
        this.maxLength = -1;
        this.rows = 0;
        this.placeholder = "";
        this.open = false;
        this.focused = false;
        this._text = "";
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    append(...nodes) {
        for (const n of nodes) {
            if (!n) continue;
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
        for (const fn of this.listeners.get(event.type) ?? []) fn(event);
    }
    focus() { this.focused = true; }
    reset() { for (const el of this.allDescendants()) if ("value" in el && el.tagName !== "BUTTON") el.value = ""; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    allDescendants() {
        const out = [];
        for (const c of this.children) { out.push(c, ...c.allDescendants()); }
        return out;
    }
    get elements() {
        const map = {};
        for (const el of this.allDescendants()) if (el.name) map[el.name] = el;
        return map;
    }
    querySelector(sel) {
        for (const el of this.allDescendants()) {
            if (sel.startsWith(".") && el.className.split(/\s+/).includes(sel.slice(1))) return el;
            if (sel.startsWith('[data-id="') && el.dataset.id === sel.slice(10, -2)) return el;
            if (sel.startsWith('[data-section="') && el.dataset.section === sel.slice(15, -2)) return el;
        }
        return null;
    }
}

const neededIds = [
    "signin", "signin-form", "account-picker", "workspace", "page-title", "page-description",
    "account-name", "account-role", "notice", "query", "status-filter", "priority-filter",
    "priority-field", "request-count", "request-list", "ticket", "intake", "intake-form",
    "intake-title", "intake-error", "reporter-field", "submit-intake", "new-request",
    "intake-nav", "signout", "requests-nav", "close-intake",
];
for (const id of neededIds) {
    const el = new FakeElement(id.includes("form") ? "form" : (id === "intake" ? "dialog" : (id.includes("filter") || id === "account-picker" ? "select" : "div")));
    el.id = id;
    ids.set(id, el);
}
const repInput = new FakeElement("input"); repInput.name = "reporter"; ids.get("reporter-field").append(repInput);
const subInput = new FakeElement("input"); subInput.name = "subject";
const locInput = new FakeElement("input"); locInput.name = "location";
const msgInput = new FakeElement("textarea"); msgInput.name = "message";
ids.get("intake-form").append(ids.get("reporter-field"), subInput, locInput, msgInput);

globalThis.window = { listeners: new Map(), addEventListener(t, f) { if (!this.listeners.has(t)) this.listeners.set(t, []); this.listeners.get(t).push(f); }, dispatchEvent(e) { for (const f of this.listeners.get(e.type) ?? []) f(e); } };
globalThis.document = {
    getElementById: id => ids.get(id) ?? null,
    createElement: tag => new FakeElement(tag),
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
const { resolveControllerReferenceTime, runCampusIntelligence, createIntelligenceController } =
    await import(pathToFileURL(path.join(root, "intelligence-controller.js")).href);
const { getCampusIntelligence, getTicketResolutionHint } =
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

// 1. Strict staff authorization enforcement (unit + desk.js live hook)
{
    const unauth1 = runCampusIntelligence({ seed: [], actor: null });
    const unauth2 = runCampusIntelligence({ seed: rawMessages, actor: amanActor });
    assert(unauth1.authorized === false && unauth1.status === "unauthorized", "Null actor rejected");
    assert(unauth2.authorized === false && unauth2.correlatedIntelligence === null, "Student actor rejected without running modules");

    // Sign in as student via desk.js form
    ids.get("account-picker").value = "aman";
    ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
    const deskUnauth = getCampusIntelligence();
    const deskHintUnauth = getTicketResolutionHint("M01");
    assert(deskUnauth.authorized === false && deskHintUnauth.authorized === false, "desk.js blocks student access to intelligence and resolution hints");
    ids.get("signout").dispatchEvent({ type: "click" });
    console.log("PASS | 1. Strict staff authorization blocks null and student access in controller and desk.js");
}

// 2. Full 5-module connection order, store reads, historical separation, and zero duplicate counting
{
    memLocal.clear();
    // Pre-populate store with 2 resolved historical tickets + 4 active Wi-Fi tickets across locations via store APIs
    const h1 = submitRequest({
        reporter: "Aman Verma",
        subject: "Wi-Fi down Room 217",
        location: "Neelkanth Hostel Room 217",
        text: "Wi-Fi down in Neelkanth hostel room 217.",
    }, staffActor);
    saveReview(h1, { status: "resolved", category: "network", priority: "medium", team: "network", handoff: "Reset AP-2F in Neelkanth Hostel." }, staffActor);
    sendUpdate(h1, "Restarted AP-2F and DHCP pool.", staffActor);

    const h2 = submitRequest({
        reporter: "Sara Khan",
        subject: "Wi-Fi down Room 217",
        location: "Neelkanth Hostel Room 217",
        text: "Wi-Fi no internet in Neelkanth hostel room 217.",
    }, staffActor);
    saveReview(h2, { status: "resolved", category: "network", priority: "medium", team: "network", handoff: "Reset AP-2F in Neelkanth Hostel." }, staffActor);
    sendUpdate(h2, "Rebooted AP-2F switch port.", staffActor);

    // Override timestamps to span multiple days for clean Pulse + Ripple + Crisis + SmartRes correlation
    const saved = JSON.parse(memLocal.get(storageKey));
    saved.submissions.find(s => s.id === h1).receivedAt = "2026-12-01T08:00:00+05:30";
    saved.submissions.find(s => s.id === h2).receivedAt = "2026-12-05T08:00:00+05:30";
    memLocal.set(storageKey, JSON.stringify(saved));

    const a1 = submitRequest({ subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Neelkanth hostel room 217." }, amanActor);
    saveReview(a1, { status: "new", priority: "high", category: "network", team: "", handoff: "" }, staffActor);
    const a2 = submitRequest({ subject: "Wi-Fi down Room 305", location: "Hostel Room 305", text: "Wi-Fi down in Hostel room 305." }, accounts[2]);
    const a3 = submitRequest({ reporter: "Yash Soni", subject: "Internet failure Library", location: "Library", text: "Internet down in the library." }, staffActor);
    const a4 = submitRequest({ reporter: "Ritika Jain", subject: "Network failure Computer Lab", location: "Computer Lab", text: "Network down in the computer lab." }, staffActor);
    // Adjust submitted timestamps cleanly
    const saved2 = JSON.parse(memLocal.get(storageKey));
    const tsMap = {
        [a1]: "2026-12-11T07:00:00+05:30",
        [a2]: "2026-12-11T08:10:00+05:30",
        [a3]: "2026-12-11T08:25:00+05:30",
        [a4]: "2026-12-11T08:40:00+05:30",
    };
    for (const s of saved2.submissions) {
        if (tsMap[s.id]) s.receivedAt = tsMap[s.id];
    }
    memLocal.set(storageKey, JSON.stringify(saved2));

    const out = runCampusIntelligence({
        seed: [],
        actor: staffActor,
        targetTicketId: a1,
        options: { now: "2026-12-11T12:00:00+05:30" },
    });

    assert(out.authorized === true && out.verified === false && out.advisoryOnly === true, "Controller enforces advisory metadata");
    assert(out.summary.totalTicketsAnalyzed === 6, `Expected 6 tickets from store, got ${out.summary.totalTicketsAnalyzed}`);
    assert(out.summary.activeTicketCount === 4 && out.summary.historicalResolvedCount === 2, "4 active and 2 resolved historical");
    assert(out.modules.ripple.length === 1, "Ripple module ran");
    assert(out.modules.campusPulse.recurringProblems.length === 1, "Campus Pulse module ran");
    assert(out.modules.silentCrisis.alerts.some(a => a.ticketId === a1), "Silent Crisis module ran");
    assert(out.modules.smartResolution.activeRecommendation?.hasRecommendation === true, "Smart Resolution ran for selected active ticket");
    assert(out.correlatedIntelligence.status === "correlated-incidents-detected" && out.correlatedIntelligence.incidents.length === 1,
        "Campus Intelligence correlated all modules cleanly into 1 incident");
    assert(out.summary.uniqueActiveTicketCount === 4, `No duplicate counting: expected 4 unique active tickets, got ${out.summary.uniqueActiveTicketCount}`);
    assert(out.historicalSeparation.historicalTicketIds.includes(h1) && out.historicalSeparation.historicalTicketIds.includes(h2),
        "Resolved tickets retained in historical list");
    assert(!out.historicalSeparation.activeTicketIds.includes(h1) && !out.historicalSeparation.activeTicketIds.includes(h2),
        "Resolved tickets excluded from active list");
    assert(out.historicalSeparation.overlapRemovedCount === 0, "Zero overlap between active and historical IDs");

    // Privacy check across complete consolidated object
    const serialized = JSON.stringify(out);
    for (const token of ["Aman Verma", "Sara Khan", "Meghna Rao", '"aman"', '"sara"']) {
        assert(!serialized.includes(token), `PII leaked in controller output: ${token}`);
    }
    console.log("PASS | 2. Full 5-module store pipeline runs in order, deduplicates, isolates history, and scrubs PII");
}

// 3. Caching, invalidation on desk.js mutations, and signout clearing
{
    memLocal.clear();
    ids.get("account-picker").value = "staff";
    ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });

    const first = getCampusIntelligence();
    const second = getCampusIntelligence();
    assert(first.authorized === true && first.cacheHit === false, "First staff evaluation runs fresh");
    assert(second.cacheHit === true && second.summary.totalTicketsAnalyzed === first.summary.totalTicketsAnalyzed,
        "Second unchanged evaluation returns cached snapshot without duplicate calculation");

    // Ticket resolution hint cache check
    const hFirst = getTicketResolutionHint("M01");
    const hSecond = getTicketResolutionHint("M01");
    assert(hFirst.authorized === true && hFirst.cacheHit === false && hSecond.cacheHit === true,
        "Per-ticket resolution cache avoids duplicate evaluation");

    // Mutate workspace via desk.js intake submit -> must invalidate controller cache!
    const intakeForm = ids.get("intake-form");
    intakeForm.elements.reporter.value = "Aman Verma";
    intakeForm.elements.subject.value = "Live hostel complaint";
    intakeForm.elements.location.value = "Neelkanth Hostel Room 220";
    intakeForm.elements.message.value = "Hostel room 220 fan is broken.";
    intakeForm.dispatchEvent({ type: "submit", preventDefault() {} });

    const afterSubmit = getCampusIntelligence();
    assert(afterSubmit.cacheHit === false && afterSubmit.summary.totalTicketsAnalyzed === first.summary.totalTicketsAnalyzed + 1,
        "Intake submission invalidates intelligence cache and includes new complaint from store");

    // Check clock skew handling between live complaint (2026-12-11) and future seed (2027-01-12)
    assert(afterSubmit.timelineMode === "mixed-live-and-future-seed", `Expected mixed timelineMode, got ${afterSubmit.timelineMode}`);
    assert(afterSubmit.dataQuality.warnings.some(w => w.includes("ahead of current clock")), "Mixed live+seed emits transparent clock skew warning");
    assert(!afterSubmit.modules.silentCrisis.alerts.some(a => a.location?.includes("220") && a.alertTypes.includes("stagnation")),
        "Newly submitted live low-priority ticket does NOT falsely trigger 32-day stagnation");

    // Signout must clear cached staff state and switch cleanly to unauthorized
    ids.get("signout").dispatchEvent({ type: "click" });
    assert(getCampusIntelligence().authorized === false, "Signout clears staff intelligence access");
    console.log("PASS | 3. Cache hit/invalidation, desk.js mutations, clock-skew guard, and signout cleanup verified");
}

// 4. Reference time modes and malformed/corrupted storage resilience
{
    const seedOnlyTime = resolveControllerReferenceTime(rawMessages);
    assert(seedOnlyTime.timelineMode === "demo-seed-timeline", "Pure future-dated seed uses demo-seed-timeline");

    memLocal.set(storageKey, "{corrupted_json");
    const outCorrupted = runCampusIntelligence({
        seed: [null, undefined, 42, { id: "BAD" }, ...rawMessages.slice(0, 5)],
        actor: staffActor,
    });
    assert(outCorrupted.authorized === true && outCorrupted.dataQuality.storageStatus === "corrupted",
        "Corrupted storage reported honestly without crashing");
    assert(memLocal.get(storageKey) === "{corrupted_json", "Corrupted localStorage untouched");
    assert(outCorrupted.dataQuality.malformedRecordCount === 4, `Expected 4 malformed seed records excluded, got ${outCorrupted.dataQuality.malformedRecordCount}`);
    assert(outCorrupted.summary.totalTicketsAnalyzed === 5, "Valid 5 records still analyzed cleanly");

    const nullSeedOut = runCampusIntelligence({ seed: null, actor: staffActor });
    assert(nullSeedOut.authorized === true && nullSeedOut.status === "insufficient-evidence", "Null seed safely yields insufficient-evidence");
    console.log("PASS | 4. Corrupted localStorage protection, malformed record filtering, and reference clock modes verified");
}

console.log(`\nALL 4 PHASE 8.2 CONTROLLER VERIFICATION GROUPS PASSED (${passed} assertions).`);

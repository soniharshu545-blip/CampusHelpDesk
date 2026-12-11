import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const workspaceKey = "campus-helpdesk-workspace-v2";
const noticesKey = "campus-helpdesk-notices-v1";

const memLocal = new Map();
const memSession = new Map();
const ids = new Map();

class FakeCanvasContext {
    constructor(canvas) { this.canvas = canvas; this.fillStyle = "#ffffff"; }
    fillRect(x, y, w, h) {
        if (!this.canvas._buf) this.canvas._buf = new Uint8ClampedArray(this.canvas.width * this.canvas.height * 4);
        const dark = this.fillStyle === "#16261d" || this.fillStyle === "#000000";
        const r = dark ? 22 : 255, g = dark ? 38 : 255, b = dark ? 29 : 255;
        for (let yy = y; yy < y + h && yy < this.canvas.height; yy++) {
            for (let xx = x; xx < x + w && xx < this.canvas.width; xx++) {
                const idx = (yy * this.canvas.width + xx) * 4;
                this.canvas._buf[idx] = r;
                this.canvas._buf[idx + 1] = g;
                this.canvas._buf[idx + 2] = b;
                this.canvas._buf[idx + 3] = 255;
            }
        }
    }
    getImageData(x, y, w, h) {
        return { width: w, height: h, data: this.canvas._buf };
    }
}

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
        this.placeholder = "";
        this.open = false;
        this.focused = false;
        this._text = "";
        this._ctx = this.tagName === "CANVAS" ? new FakeCanvasContext(this) : null;
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; }
    get firstChild() { return this.children[0] ?? null; }
    get lastChild() { return this.children[this.children.length - 1] ?? null; }
    getContext() { return this._ctx; }
    toDataURL() { return "data:image/png;base64,FAKEPNG"; }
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
            else if (sel.startsWith('[data-section="') && el.dataset.section === sel.slice(15, -2)) out.push(el);
            else if (sel.startsWith('[data-module="') && el.dataset.module === sel.slice(14, -2)) out.push(el);
            else if (sel.startsWith('[data-id="') && el.dataset.id === sel.slice(10, -2)) out.push(el);
            else if (sel.startsWith('[data-location-code="') && el.dataset.locationCode === sel.slice(21, -2)) out.push(el);
            else if (sel.startsWith('[role="') && el.getAttribute("role") === sel.slice(7, -2)) out.push(el);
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
    "intake-nav", "requests-nav", "notices-nav", "intelligence-nav", "qr-nav",
    "requests-view", "intelligence-view", "notices-view", "qr-view",
    "signout", "close-intake",
    "registered-location-picker", "toggle-qr-scanner", "qr-scanner-panel",
    "qr-camera-start", "qr-camera-stop", "qr-video", "qr-file-input",
    "qr-code-input", "qr-verify-btn", "qr-status",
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
    if (["intelligence-nav", "qr-nav", "intelligence-view", "notices-view", "qr-view", "qr-scanner-panel", "voice-preview", "voice-confirm-wrap"].includes(id)) {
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
ids.get("voice-confirm-wrap").append(ids.get("voice-confirm-checkbox"));

// Mock controllable Web Speech API before importing voice.js/desk.js
let activeRecognition = null;
class FakeSpeechRecognition {
    constructor() { this.lang = "en-IN"; activeRecognition = this; }
    start() {}
    stop() { this.onend?.(); }
}

globalThis.window = {
    SpeechRecognition: FakeSpeechRecognition,
    location: { search: "", hash: "" },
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

const { REGISTERED_LOCATIONS, encodeLocationQrPayload, validateLocationQrPayload } =
    await import(pathToFileURL(path.join(root, "campus-locations.js")).href);
const { encodeQrMatrix, drawQrToCanvas, buildQrSvg, decodeQrFromImageData } =
    await import(pathToFileURL(path.join(root, "qr.js")).href);
const { normalizeVoiceForRules, suggestVoiceIntake } =
    await import(pathToFileURL(path.join(root, "voice.js")).href);
const { createNotice, updateNotice, expireNotice, listNotices } =
    await import(pathToFileURL(path.join(root, "notices.js")).href);
const { accounts } = await import(pathToFileURL(path.join(root, "store.js")).href);
const { buildJourneyMilestones } = await import(pathToFileURL(path.join(root, "view.js")).href);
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

// ============================================================================
// TEST A: CAMPUS QR CONNECT (Encode, Canvas/PNG Decode Roundtrip, Validation, Permissions)
// ============================================================================
{
    for (const typeReq of ["classroom", "hostel", "lab", "library", "facility"]) {
        assert(REGISTERED_LOCATIONS.some(l => l.type === typeReq), `Location directory covers ${typeReq}`);
    }

    for (const code of ["CLS-A302", "HST-NK217", "LAB-C204", "LIB-MAIN", "FAC-STU"]) {
        const payload = encodeLocationQrPayload(code);
        const canvas = new FakeElement("canvas");
        const qr = drawQrToCanvas(canvas, payload, 4);
        assert(qr.modules[0][0] === 1 && qr.modules[0][qr.size - 1] === 1 && qr.modules[qr.size - 1][0] === 1, `${code} QR finder corners present`);
        const decoded = decodeQrFromImageData(canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height));
        assert(decoded === payload, `Pure-JS decoder roundtrips ${code}: ${decoded}`);
        const valid = validateLocationQrPayload(decoded);
        assert(valid.valid === true && valid.location.code === code, `Validated QR matches registered ${code}`);
    }

    const svg = buildQrSvg(encodeLocationQrPayload("HST-NK217"), { title: "Neelkanth Hostel Room 217", subtitle: "Neelkanth Hostel", code: "HST-NK217" });
    assert(svg.startsWith("<svg") && svg.includes("HST-NK217") && svg.endsWith("</svg>"), "QR SVG card generated cleanly");

    assert(validateLocationQrPayload("http://127.0.0.1:8000/?loc=LAB-C204").location.label === "Chemistry Lab C204", "URL QR parameter validates cleanly");
    assert(validateLocationQrPayload("FAKE-ROOM-999").valid === false, "Unregistered code rejected");
    assert(validateLocationQrPayload("CAMPUS-HELPDESK:LOC:UNKNOWN").valid === false, "Unregistered prefix payload rejected");
    assert(validateLocationQrPayload("<script>alert(1)</script>").valid === false, "Script/arbitrary string rejected");

    // UI Student restriction check + Intake QR scan + manual fallback check
    ids.get("account-picker").value = "aman";
    ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
    assert(ids.get("qr-nav").hidden === true && ids.get("qr-view").hidden === true, "Student cannot access Location QR generator");
    ids.get("qr-nav").dispatchEvent({ type: "click" });
    assert(ids.get("qr-view").children.length === 0, "QR admin view stays empty for student");

    ids.get("new-request").dispatchEvent({ type: "click" });
    ids.get("qr-code-input").value = "INVALID-QR";
    ids.get("qr-verify-btn").dispatchEvent({ type: "click" });
    assert(locInput.value === "" && ids.get("qr-status").textContent.includes("does not match"), "Invalid QR rejected without populating location");

    ids.get("qr-code-input").value = "CAMPUS-HELPDESK:LOC:LAB-C204";
    ids.get("qr-verify-btn").dispatchEvent({ type: "click" });
    assert(locInput.value === "Chemistry Lab C204" && ids.get("qr-status").textContent.includes("Verified"), "Valid scanned QR auto-populates registered location");

    // Manual registered picker fallback
    ids.get("registered-location-picker").value = "LIB-MAIN";
    ids.get("registered-location-picker").dispatchEvent({ type: "change" });
    assert(locInput.value === "Library", "Manual registered location fallback updates location");
    console.log("PASS | A. Campus QR Connect (ISO QR roundtrip, validation, intake auto-fill, fallback, staff-only generator)");
}

// ============================================================================
// TEST B: CAMPUS VOICE (Hindi/English, Suggestions, Mandatory Confirmation, Staff Dictation, Fallback)
// ============================================================================
{
    const normHindi = normalizeVoiceForRules("नीलकंठ हॉस्टल कमरा २१७ में पानी नहीं आ रहा है");
    assert(normHindi.includes("217") && normHindi.includes("paani") && normHindi.includes("hostel"), "Devanagari Hindi normalized cleanly for rules");

    const hiSuggest = await suggestVoiceIntake({ text: "प्रयोगशाला सी204 में आग और धुआं आ रहा है" });
    assert(hiSuggest.category === "lab" && hiSuggest.priority === "high", "Hindi emergency classified using existing rules");

    // Voice intake in UI as Aman: Hindi speech -> editable textarea -> NO auto-submit -> blocks unconfirmed submit -> confirms & submits!
    locInput.value = "";
    subInput.value = "";
    msgInput.value = "";
    ids.get("voice-lang").value = "hi-IN";
    ids.get("voice-mic-btn").dispatchEvent({ type: "click" });
    activeRecognition.onresult({
        resultIndex: 0,
        results: [Object.assign([{ transcript: "नीलकंठ हॉस्टल कमरा 217 में पानी नहीं आ रहा है" }], { isFinal: true })],
    });
    activeRecognition.onend();
    await flush();

    assert(msgInput.value.includes("217") && ids.get("voice-confirm-wrap").hidden === false, "Speech converts into editable textarea and shows confirmation");
    assert(ids.get("voice-preview").hidden === false && ids.get("voice-preview").textContent.includes("Hostel & Mess"), "Voice preview suggests category from rules");

    // Editable + Apply location without auto-submit
    subInput.value = "Hostel water stopped";
    msgInput.value += " Kindly check pipeline.";
    ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
    assert(ids.get("intake-error").textContent.includes("confirmation"), "Submitting voice complaint without explicit confirmation is blocked");

    // Confirm and submit
    locInput.value = "Neelkanth Hostel Room 217";
    ids.get("voice-confirm-checkbox").checked = true;
    ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
    const voiceTicketId = ids.get("notice").textContent.match(/REQ-[A-Z0-9]+/)?.[0];
    assert(Boolean(voiceTicketId), "Confirmed voice complaint submits successfully");

    // Subsequent typed-only complaint must NOT require voice checkbox
    ids.get("new-request").dispatchEvent({ type: "click" });
    subInput.value = "Library chair broken";
    msgInput.value = "One chair leg loose in Library.";
    ids.get("intake-form").dispatchEvent({ type: "submit", preventDefault() {} });
    assert(ids.get("notice").textContent.includes("REQ-"), "Normal typing works cleanly as fallback without extra voice gate");
    ids.get("signout").dispatchEvent({ type: "click" });

    // Staff voice dictation in reply composer
    ids.get("account-picker").value = "staff";
    ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
    ids.get("request-list").querySelector(`[data-id="${voiceTicketId}"]`).dispatchEvent({ type: "click" });
    const replyForm = ids.get("ticket").querySelector(".reply-form");
    const replyMic = replyForm.querySelector(".voice-btn");
    replyMic.dispatchEvent({ type: "click" });
    activeRecognition.onresult({
        resultIndex: 0,
        results: [Object.assign([{ transcript: "Technician checking valve now." }], { isFinal: true })],
    });
    activeRecognition.onend();
    assert(replyForm.elements.reply.value.includes("Technician checking valve now."), "Staff voice dictation populates editable reply without auto-sending");
    console.log("PASS | B. Campus Voice (Hindi/English dictation, rules suggestions, mandatory confirmation, staff reply voice, typing fallback)");
}

// ============================================================================
// TEST C: COMPLAINT JOURNEY TRACKER & PRIVATE INTERNAL NOTES
// ============================================================================
{
    const reqList = ids.get("request-list");
    const voiceRow = reqList.allDescendants().find(e => e.dataset.id?.startsWith("REQ-"));
    const targetId = voiceRow.dataset.id;
    voiceRow.dispatchEvent({ type: "click" });

    // Initial journey before review
    const initialJourney = ids.get("ticket").querySelector('[data-section="journey"]').textContent;
    assert(initialJourney.includes("Submitted") && initialJourney.includes("Awaiting staff review"), "Fresh complaint shows Submitted + Pending review without fake dates");

    // Staff assigns with handoff, adds PRIVATE internal note, sends PUBLIC student update
    const revForm = ids.get("ticket").querySelector(".review-form");
    revForm.elements.category.value = "residence"; revForm.elements.category.dispatchEvent({ type: "change" });
    revForm.elements.priority.value = "medium"; revForm.elements.priority.dispatchEvent({ type: "change" });
    revForm.elements.team.value = "facilities"; revForm.elements.team.dispatchEvent({ type: "change" });
    revForm.elements.handoff.value = "Internal team check riser B pipeline."; revForm.elements.handoff.dispatchEvent({ type: "input" });
    revForm.elements.status.value = "assigned"; revForm.elements.status.dispatchEvent({ type: "change" });
    revForm.dispatchEvent({ type: "submit", preventDefault() {} });

    const noteForm = ids.get("ticket").querySelector(".internal-note-form");
    noteForm.elements.internalNote.value = "CONFIDENTIAL_INTERNAL_NOTE_PLUMBER_PHONE_999";
    noteForm.elements.internalNote.dispatchEvent({ type: "input" });
    noteForm.dispatchEvent({ type: "submit", preventDefault() {} });
    assert(ids.get("notice").textContent === "Internal staff note saved.", "Staff saves private internal note");

    const replyForm = ids.get("ticket").querySelector(".reply-form");
    replyForm.elements.reply.value = "PUBLIC_UPDATE_TEAM_DISPATCHED";
    replyForm.elements.reply.dispatchEvent({ type: "input" });
    replyForm.dispatchEvent({ type: "submit", preventDefault() {} });

    const staffTicketText = ids.get("ticket").textContent;
    assert(staffTicketText.includes("CONFIDENTIAL_INTERNAL_NOTE_PLUMBER_PHONE_999"), "Staff sees private internal note");

    // Legacy / skipped transition check: status resolved without prior assigned/active must NOT fabricate missing timestamps
    const skippedMilestones = buildJourneyMilestones({
        receivedAt: "2026-12-01T10:00:00+05:30",
        review: { status: "resolved", stageHistory: [{ stage: "resolved", status: "resolved", at: "2026-12-02T12:00:00+05:30" }], updates: [] },
    });
    const assignedStep = skippedMilestones.find(m => m.key === "assigned");
    assert(assignedStep.timeText === "Not recorded", "Skipped intermediate stage does not invent fake timestamp");

    // Sign out & sign in as Student Aman -> verifies journey + public update visible, private internal notes & handoff HIDDEN!
    ids.get("signout").dispatchEvent({ type: "click" });
    ids.get("account-picker").value = "aman";
    ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
    ids.get("request-list").querySelector(`[data-id="${targetId}"]`).dispatchEvent({ type: "click" });

    const studentTicket = ids.get("ticket");
    const studentText = studentTicket.textContent;
    assert(Boolean(studentTicket.querySelector('[data-section="journey"]')), "Student sees Complaint Journey Tracker");
    assert(studentText.includes("Assigned") && studentText.includes("PUBLIC_UPDATE_TEAM_DISPATCHED"), "Student sees progress stage and public staff update");
    assert(!studentText.includes("CONFIDENTIAL_INTERNAL_NOTE_PLUMBER_PHONE_999"), "Private internal staff notes NEVER exposed to student");
    assert(!studentText.includes("Internal team check riser B pipeline."), "Staff handoff instructions NEVER exposed to student");
    assert(studentTicket.querySelector('[data-section="internal-notes"]') === null, "Internal notes DOM absent for student");
    console.log("PASS | C. Complaint Journey Tracker (real timestamps, no invented history, public vs private notes enforced)");
}

// ============================================================================
// TEST D: CAMPUS NOTICE RADAR + INTELLIGENCE APPROVAL INTEGRATION + STAFF QR DIR
// ============================================================================
{
    memLocal.clear();
    // Verify student authorization blocks create/update/expire in store
    let stuErr = false;
    try { createNotice({ title: "Fake", message: "Test" }, amanActor); } catch { stuErr = true; }
    assert(stuErr, "Student blocked from creating notices in store");

    // Seed multi-room ripple in store to test Intelligence -> Draft Notice -> Manual Approval flow!
    const staffSignIn = () => {
        ids.get("signout").dispatchEvent({ type: "click" });
        ids.get("account-picker").value = "staff";
        ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
    };
    staffSignIn();

    // Staff opens Location QRs view cleanly
    ids.get("qr-nav").dispatchEvent({ type: "click" });
    assert(ids.get("qr-view").hidden === false && ids.get("qr-view").querySelectorAll(".qr-card").length === REGISTERED_LOCATIONS.length,
        "Staff QR directory renders all registered campus location cards");

    // Staff opens Notices -> creates & edits notice, filters, expires notice
    ids.get("notices-nav").dispatchEvent({ type: "click" });
    const composer = ids.get("notices-view").querySelector(".notice-form");
    composer.elements.title.value = "Hostel Maintenance Window";
    composer.elements.target.value = "HST-NK217";
    composer.elements.message.value = "Water pump service between 4 PM and 5 PM.";
    composer.dispatchEvent({ type: "submit", preventDefault() {} });
    assert(ids.get("notices-view").textContent.includes("Hostel Maintenance Window") && ids.get("notices-view").textContent.includes("Published"),
        "Staff publishes notice with publication timestamp");

    const ntc = listNotices({ includeExpired: false })[0];
    updateNotice(ntc.id, { message: "Updated: service from 4:30 PM to 5:30 PM." }, staffActor);
    ids.get("notices-nav").dispatchEvent({ type: "click" });
    assert(ids.get("notices-view").textContent.includes("Updated"), "Edited notice displays update timestamp");

    // Intelligence -> Draft notice requires explicit manual approval checkbox before publishing!
    memLocal.set(workspaceKey, JSON.stringify({
        submissions: [
            { id: "RIP-1", subject: "WiFi down", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Neelkanth hostel room 217.", sender: "Aman Verma", studentId: "aman", receivedAt: "2026-12-11T08:00:00+05:30" },
            { id: "RIP-2", subject: "WiFi down", location: "Neelkanth Hostel Room 305", text: "Wi-Fi down in Neelkanth hostel room 305.", sender: "Sara Khan", studentId: "sara", receivedAt: "2026-12-11T08:15:00+05:30" },
            { id: "RIP-3", subject: "WiFi down", location: "Library", text: "Internet down in library.", sender: "Yash Soni", studentId: "", receivedAt: "2026-12-11T08:30:00+05:30" },
        ],
        reviews: {},
    }));
    ids.get("intelligence-nav").dispatchEvent({ type: "click" });
    await flush();

    const draftBtn = ids.get("intelligence-view").querySelector(".intel-draft-notice");
    assert(Boolean(draftBtn), "Intelligence cards provide Draft notice from finding action for staff");
    draftBtn.dispatchEvent({ type: "click" });

    assert(ids.get("notices-view").hidden === false && ids.get("notices-view").textContent.includes("Manual verification required"),
        "Drafting from intelligence opens Notices composer with manual verification warning");
    const intelComposer = ids.get("notices-view").querySelector(".notice-form");
    const approveBox = ids.get("notices-view").querySelector("#notice-intel-approve");
    assert(Boolean(approveBox) && approveBox.checked === false, "Approval checkbox unchecked by default (no auto-publish)");

    const countBefore = listNotices({ includeExpired: true }).length;
    intelComposer.dispatchEvent({ type: "submit", preventDefault() {} });
    assert(intelComposer.querySelector('[role="alert"]').textContent.includes("Manual staff approval is required"),
        "Rejects publishing unapproved intelligence notice");
    assert(listNotices({ includeExpired: true }).length === countBefore, "Unapproved intelligence draft was not saved");

    approveBox.checked = true;
    intelComposer.dispatchEvent({ type: "submit", preventDefault() {} });
    assert(listNotices({ includeExpired: true }).length === countBefore + 1, "Manually approved intelligence notice publishes cleanly");

    // Expire notice and check Student view restrictions & filtering
    expireNotice(ntc.id, staffActor);
    ids.get("signout").dispatchEvent({ type: "click" });
    ids.get("account-picker").value = "aman";
    ids.get("signin-form").dispatchEvent({ type: "submit", preventDefault() {} });
    ids.get("notices-nav").dispatchEvent({ type: "click" });

    const studentNoticesText = ids.get("notices-view").textContent;
    assert(ids.get("notices-view").querySelector(".notice-form") === null, "Student cannot see staff Notice composer");
    assert(!studentNoticesText.includes("Edit notice") && !studentNoticesText.includes("Expire notice"), "Student cannot see edit or expire actions");
    assert(!studentNoticesText.includes("Hostel Maintenance Window"), "Expired notice hidden from student active feed");
    assert(studentNoticesText.includes("Advisory:"), "Approved notice visible to students");

    // Student filter test
    const noticeQueryEl = ids.get("notices-view").querySelector("#notice-query");
    noticeQueryEl.value = "nomatch-xyz";
    noticeQueryEl.dispatchEvent({ type: "input" });
    assert(ids.get("notices-view").textContent.includes("No matching campus announcements"), "Student notice search filter works");

    // Corrupted notice storage protection test
    const badNoticeJson = "{broken-notices";
    memLocal.set(noticesKey, badNoticeJson);
    ids.get("notices-nav").dispatchEvent({ type: "click" });
    assert(memLocal.get(noticesKey) === badNoticeJson, "Corrupted notice storage left untouched");
    assert(ids.get("notices-view").querySelector('[role="alert"]')?.textContent.includes("corrupted"), "Notice view displays storage error alert safely");

    console.log("PASS | D. Campus Notice Radar & Staff QR Directory (CRUD, targeting, expiry, intelligence manual-approval gate, student restrictions, corruption safety)");
}

// ============================================================================
// TEST E: CSS MOBILE RESPONSIVENESS & VOICE NO-SPEECH FALLBACK CHECK
// ============================================================================
{
    const css = fs.readFileSync(path.join(root, "desk.css"), "utf8");
    assert(css.includes("@media (max-width: 930px)") && css.includes(".intel-kpis { grid-template-columns: repeat(3"), "Tablet/930px breakpoint present");
    assert(css.includes("@media (max-width: 650px)") && css.includes(".journey-steps { grid-template-columns: repeat(2"), "Mobile/650px breakpoint adapts journey & forms");
    assert(css.includes(".qr-grid") && css.includes("auto-fill"), "QR grid responsive across viewport sizes");

    // Test SpeechRecognition missing fallback behavior
    delete globalThis.window.SpeechRecognition;
    const { isSpeechRecognitionSupported, createSpeechController } = await import(`${pathToFileURL(path.join(root, "voice.js")).href}?t=nospeech`);
    let fallbackErr = "";
    assert(isSpeechRecognitionSupported() === false, "Detects unsupported SpeechRecognition cleanly");
    const ctrl = createSpeechController({ onError: m => { fallbackErr = m; } });
    assert(ctrl.start() === false && fallbackErr.includes("not supported"), "Graceful voice fallback message without throwing");
    console.log("PASS | E. Responsive CSS breakpoints & SpeechRecognition missing fallback verified");
}

console.log(`\nALL FOUR NEW FEATURES VERIFIED (${passed} assertions passed, 0 failed).`);

import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const memLocal = new Map();
let quotaFailNext = false;

class FakeEl {
    constructor(tag) {
        this.tagName = tag.toUpperCase();
        this.children = [];
        this.parentNode = null;
        this.dataset = {};
        this.listeners = new Map();
        this.attributes = new Map();
        this.className = "";
        this.id = "";
        this.name = "";
        this.type = "";
        this.value = "";
        this.src = "";
        this.hidden = false;
        this.disabled = false;
        this.files = [];
        this._text = "";
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    removeAttribute(k) { this.attributes.delete(k); }
    append(...nodes) {
        for (const n of nodes) {
            if (!n) continue;
            if (n.parentNode) n.parentNode.removeChild(n);
            n.parentNode = this;
            this.children.push(n);
        }
    }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
    }
    addEventListener(t, fn) {
        if (!this.listeners.has(t)) this.listeners.set(t, []);
        this.listeners.get(t).push(fn);
    }
    dispatchEvent(e) {
        e.target = e.target ?? this;
        e.preventDefault = e.preventDefault ?? (() => {});
        for (const fn of this.listeners.get(e.type) ?? []) fn(e);
    }
    allDescendants() {
        const out = [];
        for (const c of this.children) out.push(c, ...c.allDescendants());
        return out;
    }
    querySelectorAll(sel) {
        return this.allDescendants().filter(e =>
            (sel.startsWith(".") && e.className.split(/\s+/).includes(sel.slice(1)))
            || (sel.startsWith('[data-section="') && e.dataset.section === sel.slice(15, -2))
            || (sel === "img" && e.tagName === "IMG")
            || (sel === "textarea" && e.tagName === "TEXTAREA")
            || (sel === "button" && e.tagName === "BUTTON"));
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}

class FakeCanvas extends FakeEl {
    constructor() { super("canvas"); }
    getContext() { return { fillStyle: "", fillRect() {}, drawImage() {} }; }
    toDataURL(mime) { return `data:${mime};base64,ZmFrZUpQRUc=`; }
}

globalThis.Image = class FakeImage {
    set src(_u) {
        queueMicrotask(() => {
            this.naturalWidth = 2200;
            this.naturalHeight = 1100;
            this.onload?.();
        });
    }
};
globalThis.URL = { createObjectURL: () => "blob:ok", revokeObjectURL() {} };
globalThis.document = {
    createElement: tag => (tag === "canvas" ? new FakeCanvas() : new FakeEl(tag)),
    createElementNS: (_ns, tag) => new FakeEl(tag),
};
globalThis.localStorage = {
    getItem: k => (memLocal.has(k) ? memLocal.get(k) : null),
    setItem: (k, v) => {
        if (quotaFailNext) {
            const err = new Error("QuotaExceededError");
            err.name = "QuotaExceededError";
            throw err;
        }
        memLocal.set(k, String(v));
    },
};

const { MAX_ORIGINAL_PHOTO_BYTES, PHOTO_SIZE_ERROR, PHOTO_TYPE_ERROR } = await import(pathToFileURL(path.join(root, "photo.js")).href);
const { WORKORDERS_STORAGE_KEY, createWorkOrder, getComplaintWorkOrdersAndProof } = await import(pathToFileURL(path.join(root, "work-orders.js")).href);
const { PROOF_STORAGE_FULL_ERROR, prepareProofPhoto, renderRepairProofBlock, saveRepairProof, submitRepairFeedback } = await import(pathToFileURL(path.join(root, "repair-proof.js")).href);
const { buildJourneyMilestones } = await import(pathToFileURL(path.join(root, "view.js")).href);

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

function makeImgFile(kind, name, mime, sizeOverride = null) {
    const hdr = kind === "png"
        ? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1])
        : (kind === "webp"
            ? new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
            : (kind === "jpeg"
                ? new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1])
                : new TextEncoder().encode("<svg>bad</svg>")));
    const f = new File([hdr], name, { type: mime });
    if (sizeOverride !== null) Object.defineProperty(f, "size", { value: sizeOverride });
    return f;
}

const staff = { id: "staff", name: "Meghna Rao", role: "Staff" };
const aman = { id: "aman", name: "Aman Verma", role: "Student" };
const sara = { id: "sara", name: "Sara Khan", role: "Student" };
const nowMs = Date.parse("2026-12-11T16:00:00+05:30");

const cmp = {
    id: "CMP-100",
    studentId: "aman",
    subject: "Leaking hostel washroom tap",
    location: "Neelkanth Hostel Room 217",
    text: "Tap washer damaged.",
    receivedAt: "2026-12-11T09:00:00+05:30",
    review: { status: "assigned" },
};

const woId = createWorkOrder({ complaintId: "CMP-100", title: "Replace tap spindle" }, staff, { complaint: cmp, nowMs });

// 1. Validate invalid file type & >10MB rejection cleanly
let typeErr = "";
try { await prepareProofPhoto(makeImgFile("svg", "evil.svg", "image/svg+xml")); } catch (e) { typeErr = e.message; }
assert(typeErr === PHOTO_TYPE_ERROR, "1a. Rejects non-JPG/PNG/WebP proof images");

let sizeErr = "";
try { await prepareProofPhoto(makeImgFile("jpeg", "huge.jpg", "image/jpeg", MAX_ORIGINAL_PHOTO_BYTES + 1)); } catch (e) { sizeErr = e.message; }
assert(sizeErr === PHOTO_SIZE_ERROR, "1b. Rejects >10 MB before/after images");

// 2. Compress valid PNG & WebP -> max 1000px JPEG
const beforePic = await prepareProofPhoto(makeImgFile("png", "before.png", "image/png", 500_000));
const afterPic = await prepareProofPhoto(makeImgFile("webp", "after.webp", "image/webp", 400_000));
assert(
    beforePic.mimeType === "image/jpeg" && beforePic.width === 1000 && beforePic.height === 500
    && afterPic.mimeType === "image/jpeg" && afterPic.dataUrl.startsWith("data:image/jpeg;base64,"),
    "2. Before and After images resize <=1000px and compress to JPEG",
);

// 3. Student permission blocked on upload
let studentUploadBlocked = false;
try { saveRepairProof({ workOrderId: woId, beforePhoto: beforePic, afterPhoto: afterPic, workSummary: "Hack" }, aman); } catch { studentUploadBlocked = true; }
assert(studentUploadBlocked, "3. Students cannot upload or modify staff repair evidence");

// 4. Storage quota failure on save keeps UI draft/preview and does not overwrite prior storage
const preQuotaSnap = memLocal.get(WORKORDERS_STORAGE_KEY);
const staffContainer = new FakeEl("div");
let savedCalled = false;
const proofDraft = { before: beforePic, after: afterPic, summary: "Replaced tap spindle cleanly." };
renderRepairProofBlock(staffContainer, {
    proof: null,
    workOrderId: woId,
    complaintId: "CMP-100",
    isStaff: true,
    draftState: proofDraft,
    onSaveProof: payload => {
        quotaFailNext = true;
        try {
            saveRepairProof(payload, staff, nowMs);
            savedCalled = true;
        } finally {
            quotaFailNext = false;
        }
    },
});
const staffForm = staffContainer.allDescendants().find(e => e.tagName === "FORM");
staffForm.dispatchEvent({ type: "submit" });
assert(
    !savedCalled
    && memLocal.get(WORKORDERS_STORAGE_KEY) === preQuotaSnap
    && staffContainer.textContent.includes(PROOF_STORAGE_FULL_ERROR)
    && staffContainer.querySelectorAll("img").length >= 2,
    "4. QuotaExceededError shows clear error, retains previews/description, and preserves storage",
);

// 5. Save valid before & after proof -> persists on work order AND complaint, appears in Journey milestones
const savedProof = saveRepairProof({
    workOrderId: woId,
    complaintId: "CMP-100",
    beforePhoto: beforePic,
    afterPhoto: afterPic,
    workSummary: "Installed new brass tap cartridge and verified zero leaks.",
}, staff, nowMs);
assert(savedProof.beforePhoto && savedProof.afterPhoto && Boolean(savedProof.uploadedAt),
    "5a. Before and After photos + timestamp + work summary persist cleanly");

const fetched = getComplaintWorkOrdersAndProof("CMP-100", aman, cmp, nowMs);
assert(fetched.workOrders.length === 1 && fetched.complaintProof?.workSummary.includes("brass tap cartridge"),
    "5b. Student owning complaint retrieves work order and repair proof");
assert(getComplaintWorkOrdersAndProof("CMP-100", sara, cmp, nowMs).complaintProof === null,
    "5c. Other students cannot access unrelated complaint repair proof");

// 6. Side-by-side student view, photo enlargement hook, student feedback & read-only enforcement
let enlargedTarget = null;
const stuBox = new FakeEl("div");
renderRepairProofBlock(stuBox, {
    proof: fetched.complaintProof,
    workOrderId: woId,
    complaintId: "CMP-100",
    isStaff: false,
    canStudentFeedback: true,
    onOpenPhoto: pic => { enlargedTarget = pic; },
    onSubmitFeedback: payload => submitRepairFeedback(payload, aman, cmp, nowMs + 60_000),
});
const imgs = stuBox.querySelectorAll(".proof-thumb");
assert(imgs.length === 2, "6a. Side-by-side view displays both before and after thumbnails");
stuBox.querySelectorAll(".photo-thumb-btn")[1].dispatchEvent({ type: "click" });
assert(enlargedTarget?.fileName === "after.webp", "6b. Clicking proof thumbnail opens enlarged photo view");

// Student submits verification feedback -> cannot touch Sara, cannot alter before/after photos
let otherFbBlocked = false;
try { submitRepairFeedback({ workOrderId: woId, outcome: "persists" }, sara, cmp, nowMs); } catch { otherFbBlocked = true; }
assert(otherFbBlocked, "6c. Unrelated student blocked from submitting feedback on another student's ticket");

const withFeedback = submitRepairFeedback({
    workOrderId: woId,
    complaintId: "CMP-100",
    outcome: "resolved",
    comment: "Checked room tap — completely dry now.",
}, aman, cmp, nowMs + 60_000);
assert(
    withFeedback.studentFeedback?.outcome === "resolved"
    && withFeedback.beforePhoto?.dataUrl === beforePic.dataUrl
    && withFeedback.afterPhoto?.dataUrl === afterPic.dataUrl
    && cmp.review.status === "assigned",
    "6d. Student verification feedback saves without modifying staff photos or auto-resolving complaint",
);

// 7. Journey milestone integration displays Work order & Repair proof truthfully
const milestones = buildJourneyMilestones(cmp, { workOrders: fetched.workOrders, complaintProof: withFeedback });
assert(milestones.some(m => m.key === "workorder") && milestones.some(m => m.key === "proof" && m.detail.includes("Student confirmed fixed")),
    "7. Complaint journey includes real Work order and Repair proof milestones");

console.log(`ALL BEFORE & AFTER PROOF TESTS PASSED (${passed} assertions, 0 failed).`);

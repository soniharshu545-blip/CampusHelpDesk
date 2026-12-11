import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const memLocal = new Map();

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
        this.checked = false;
        this.required = false;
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
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
    }
    addEventListener(t, fn) {
        if (!this.listeners.has(t)) this.listeners.set(t, []);
        this.listeners.get(t).push(fn);
    }
    allDescendants() {
        const out = [];
        for (const c of this.children) out.push(c, ...c.allDescendants());
        return out;
    }
    querySelector(sel) {
        return this.allDescendants().find(e =>
            sel.startsWith('[data-section="') && e.dataset.section === sel.slice(15, -2)) ?? null;
    }
}

globalThis.document = {
    createElement: tag => new FakeEl(tag),
    createElementNS: (_ns, tag) => new FakeEl(tag),
};
globalThis.localStorage = {
    getItem: k => (memLocal.has(k) ? memLocal.get(k) : null),
    setItem: (k, v) => memLocal.set(k, String(v)),
};

const {
    WORKORDERS_STORAGE_KEY,
    addWorkOrderChecklistStep,
    addWorkOrderProgress,
    createWorkOrder,
    listWorkOrdersForActor,
    readWorkOrderStorageState,
    toggleWorkOrderChecklistStep,
    updateWorkOrder,
} = await import(pathToFileURL(path.join(root, "work-orders.js")).href);
const { renderWorkOrdersSection } = await import(pathToFileURL(path.join(root, "work-orders-view.js")).href);

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

const staff = { id: "staff", name: "Meghna Rao", role: "Staff" };
const aman = { id: "aman", name: "Aman Verma", role: "Student" };
const sara = { id: "sara", name: "Sara Khan", role: "Student" };
const nowMs = Date.parse("2026-12-11T15:00:00+05:30");

const sampleComplaints = [
    {
        id: "CMP-1",
        studentId: "aman",
        subject: "Sparking lab switchboard",
        location: "Electronics Lab C207",
        locationDetails: { building: "Science Block C", floor: "2nd Floor", room: "Electronics Lab C207", locationCode: "LAB-C207" },
        text: "Smoke and sparking near power bench.",
        review: { status: "assigned", category: "lab", priority: "high", team: "labs" },
    },
    {
        id: "CMP-2",
        studentId: "sara",
        subject: "Leaky hostel pipe",
        location: "Neelkanth Hostel Room 217",
        text: "Tap leaking steadily.",
        review: { status: "new" },
    },
];

// 1. Students blocked from creating work orders
let stuCreateBlocked = false;
try { createWorkOrder({ complaintId: "CMP-1", title: "Fix" }, aman, { complaint: sampleComplaints[0], nowMs }); } catch { stuCreateBlocked = true; }
assert(stuCreateBlocked, "1. Students cannot create work orders");

// 2. Staff creates work order linked to CMP-1 -> extracts building/floor/room & preserves complaint
const woId = createWorkOrder({
    complaintId: "CMP-1",
    title: "Isolate circuit & replace breaker C207",
    assignee: "R. Sharma",
    team: "labs",
    priority: "high",
    deadline: "2026-12-10",
    materials: ["32A MCB", "Thermal tester"],
    checklist: ["Isolate lab main switch", "Replace breaker and test load"],
}, staff, { complaint: sampleComplaints[0], nowMs });

let staffList = listWorkOrdersForActor(staff, sampleComplaints, {}, nowMs);
const created = staffList.workOrders[0];
assert(
    created.id === woId
    && created.status === "assigned"
    && created.location.building === "Science Block C"
    && created.location.floor === "2nd Floor"
    && created.location.room === "Electronics Lab C207"
    && created.materials.length === 2
    && created.checklist.length === 2
    && created.isOverdue === true,
    "2. Work order captures location, materials, checklist, assignee, and detects overdue deadline",
);

// 3. Checklist updates & progress updates & transitions through In Progress -> On Hold -> Completed
addWorkOrderChecklistStep(woId, "Verify safety earthing", staff, nowMs + 10_000);
toggleWorkOrderChecklistStep(woId, "CHK-1", true, staff, nowMs + 20_000);
updateWorkOrder(woId, { status: "in_progress" }, staff, nowMs + 30_000);
updateWorkOrder(woId, { status: "on_hold" }, staff, nowMs + 40_000);
addWorkOrderProgress(woId, "Waiting for replacement MCB unit.", staff, nowMs + 50_000);
const completed = updateWorkOrder(woId, { status: "completed" }, staff, nowMs + 60_000);

assert(
    completed.status === "completed"
    && completed.isOverdue === false
    && completed.checklistProgress.done === 1
    && completed.checklistProgress.total === 3
    && completed.updates.some(u => u.text.includes("replacement MCB unit")),
    "3a. Checklist steps, progress notes, and all work order transitions persist cleanly",
);
assert(sampleComplaints[0].review.status === "assigned",
    "3b. Completing work order does NOT automatically mark original complaint resolved");

// 4. Student scoping: Aman sees CMP-1 work order; Sara does not; students cannot mutate work order
const amanOrders = listWorkOrdersForActor(aman, sampleComplaints, {}, nowMs);
const saraOrders = listWorkOrdersForActor(sara, sampleComplaints, {}, nowMs);
assert(amanOrders.workOrders.length === 1 && amanOrders.workOrders[0].status === "completed",
    "4a. Student sees work order progress and completion for their own complaint");
assert(saraOrders.workOrders.length === 0,
    "4b. Other students cannot view unrelated work orders");

let stuMutateBlocked = false;
try { updateWorkOrder(woId, { status: "pending" }, aman, nowMs); } catch { stuMutateBlocked = true; }
assert(stuMutateBlocked, "4c. Students blocked from altering work order status");

// 5. Filter checks (overdue vs pending vs completed)
createWorkOrder({
    complaintId: "CMP-2",
    title: "Inspect plumbing valve",
    priority: "medium",
    deadline: "2026-12-09",
    initialStatus: "pending",
}, staff, { complaint: sampleComplaints[1], nowMs });
assert(listWorkOrdersForActor(staff, sampleComplaints, { filter: "overdue" }, nowMs).workOrders.length === 1,
    "5a. Overdue filter shows uncompleted past-due jobs only");
assert(listWorkOrdersForActor(staff, sampleComplaints, { filter: "pending" }, nowMs).workOrders.length === 1,
    "5b. Pending filter shows active non-completed jobs");
assert(listWorkOrdersForActor(staff, sampleComplaints, { filter: "completed" }, nowMs).workOrders.length === 1,
    "5c. Completed filter shows finished jobs");

// 6. DOM rendering checks for Student vs Staff
const dom = new FakeEl("section");
renderWorkOrdersSection(dom, { isStaff: false, data: listWorkOrdersForActor(aman, sampleComplaints, {}, nowMs), complaints: [sampleComplaints[0]] });
assert(dom.querySelector('[data-section="wo-creator"]') === null && dom.textContent.includes("Isolate circuit & replace breaker C207"),
    "6a. Student UI hides creation controls and displays linked maintenance progress");
renderWorkOrdersSection(dom, { isStaff: true, data: listWorkOrdersForActor(staff, sampleComplaints, {}, nowMs), complaints: sampleComplaints });
assert(dom.querySelector('[data-section="wo-creator"]') !== null && dom.querySelector('[data-section="wo-list"]') !== null,
    "6b. Staff UI displays creator form and full work order board");

// 7. BUG-09 corruption protection
const corruptRaw = "{not valid json";
memLocal.set(WORKORDERS_STORAGE_KEY, corruptRaw);
const st = readWorkOrderStorageState();
let writeBlocked = false;
try { createWorkOrder({ complaintId: "CMP-1", title: "Blocked" }, staff); } catch { writeBlocked = true; }
assert(st.writable === false && writeBlocked && memLocal.get(WORKORDERS_STORAGE_KEY) === corruptRaw,
    "7. Corrupted work order storage never overwritten");

console.log(`ALL WORK ORDER TESTS PASSED (${passed} assertions, 0 failed).`);

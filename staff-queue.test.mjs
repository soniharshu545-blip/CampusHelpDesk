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
    QUEUE_STORAGE_KEY,
    bookQueueAppointment,
    callNextInQueue,
    cancelOwnAppointment,
    configureServiceDesk,
    listQueueWorkspace,
    readQueueStorageState,
    updateAppointmentStatus,
} = await import(pathToFileURL(path.join(root, "staff-queue.js")).href);
const { renderQueueSection } = await import(pathToFileURL(path.join(root, "queue-view.js")).href);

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
const rohan = { id: "rohan", name: "Rohan Das", role: "Student" };
const date = "2026-12-12";
const nowMs = Date.parse("2026-12-11T16:30:00+05:30");

// 1. Staff configures IT Support desk hours, duration & max capacity=2; student blocked
let stuCfgBlocked = false;
try { configureServiceDesk("it", { available: true, startTime: "10:00", endTime: "11:00", slotMinutes: 15, maxCapacity: 2 }, aman); } catch { stuCfgBlocked = true; }
assert(stuCfgBlocked, "1a. Students blocked from configuring desk availability or limits");

const itDesk = configureServiceDesk("it", { available: true, startTime: "10:00", endTime: "11:00", slotMinutes: 15, maxCapacity: 2 }, staff);
assert(itDesk.maxCapacity === 2 && itDesk.slotMinutes === 15, "1b. Staff desk configuration saved cleanly");

// 2. Book slots, assign sequential tokens, reject double booking & capacity exceeded
const apt1 = bookQueueAppointment({ deskId: "it", date, slotTime: "10:00", topic: "Campus VPN setup" }, aman, nowMs);
const apt2 = bookQueueAppointment({ deskId: "it", date, slotTime: "10:15", topic: "Wi-Fi certificate issue" }, sara, nowMs + 60_000);
assert(apt1.token === "Q-001" && apt1.queuePosition.position === 1 && apt2.token === "Q-002" && apt2.queuePosition.position === 2,
    "2a. Sequential queue numbers and real positions assigned accurately");

let doubleBooked = false;
try { bookQueueAppointment({ deskId: "it", date, slotTime: "10:00", topic: "Steal slot" }, rohan, nowMs); } catch { doubleBooked = true; }
assert(doubleBooked, "2b. Double booking the exact same desk/date/slot is blocked");

let capExceeded = false;
try { bookQueueAppointment({ deskId: "it", date, slotTime: "10:30", topic: "Third booking" }, rohan, nowMs); } catch { capExceeded = true; }
assert(capExceeded, "2c. Booking exceeding max queue capacity is blocked");

// 3. Privacy & no fabricated wait time checks
const saraWorkspace = listQueueWorkspace(sara, { deskId: "it", date });
assert(
    saraWorkspace.appointments.length === 1
    && saraWorkspace.appointments[0].id === apt2.id
    && !JSON.stringify(saraWorkspace).includes("Aman Verma")
    && !JSON.stringify(saraWorkspace).includes("Campus VPN setup")
    && !/\bmins?\s+wait|estimated\s+wait/i.test(JSON.stringify(saraWorkspace)),
    "3. Students see only their own appointment details without other students' names or guessed wait minutes",
);

// 4. Student status changes blocked; Staff calls next, advances to Completed -> updates Q-002 position
let stuStatusBlocked = false;
try { updateAppointmentStatus(apt2.id, "called", sara, nowMs); } catch { stuStatusBlocked = true; }
assert(stuStatusBlocked, "4a. Students cannot modify staff queue status");

const called = callNextInQueue("it", date, staff, nowMs + 120_000);
assert(called.id === apt1.id && called.status === "called", "4b. Staff calls next waiting token (Q-001)");
updateAppointmentStatus(apt1.id, "in_service", staff, nowMs + 150_000);
updateAppointmentStatus(apt1.id, "completed", staff, nowMs + 180_000);

const saraAfter = listQueueWorkspace(sara, { deskId: "it", date }).appointments[0];
assert(saraAfter.queuePosition.position === 1 && saraAfter.queuePosition.aheadCount === 0,
    "4c. Completing Q-001 advances Q-002 automatically to real queue position #1");

// 5. Cancel own booking & reject cancelling someone else's booking
let cancelOtherBlocked = false;
try { cancelOwnAppointment(apt2.id, rohan, nowMs); } catch { cancelOtherBlocked = true; }
assert(cancelOtherBlocked, "5a. Students cannot cancel another student's booking");

const cancelled = cancelOwnAppointment(apt2.id, sara, nowMs + 240_000);
assert(cancelled.status === "cancelled", "5b. Student can cancel own waiting booking, freeing slot capacity cleanly");

// Rebook freed slot now works since Q-002 was cancelled (active count=0 < cap=2)
const apt3 = bookQueueAppointment({ deskId: "it", date, slotTime: "10:15", topic: "New device registration" }, rohan, nowMs + 300_000);
assert(apt3.token === "Q-003", "5c. Cancelled slot reopens cleanly and issues Q-003");

// DOM rendering check
const dom = new FakeEl("section");
renderQueueSection(dom, { isStaff: true, data: listQueueWorkspace(staff, { deskId: "it", date }), selectedDeskId: "it" });
assert(dom.querySelector('[data-section="queue-staff-config"]') !== null && dom.textContent.includes("Rohan Das"),
    "6a. Staff queue view renders desk settings and roster cleanly");
renderQueueSection(dom, { isStaff: false, data: listQueueWorkspace(rohan, { deskId: "it", date }), selectedDeskId: "it" });
assert(dom.querySelector('[data-section="queue-staff-config"]') === null && dom.textContent.includes("Q-003"),
    "6b. Student queue view hides staff controls and shows student's own token");

// BUG-09 corruption protection
const bad = "{corrupt_queue";
memLocal.set(QUEUE_STORAGE_KEY, bad);
const st = readQueueStorageState();
let writeErr = false;
try { bookQueueAppointment({ deskId: "helpdesk", date, slotTime: "09:00" }, aman); } catch { writeErr = true; }
assert(st.writable === false && writeErr && memLocal.get(QUEUE_STORAGE_KEY) === bad,
    "7. Corrupted queue storage is never overwritten silently");

console.log(`ALL SMART STAFF QUEUE TESTS PASSED (${passed} assertions, 0 failed).`);

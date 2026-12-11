import { resolveTicketDestination } from "./campus-navigator.js";
import { sanitizePhotoRecord } from "./photo.js";
import {
    cleanText, isPlainObject, makeId, requireStaff, safeReadStorage, safeWriteStorage, scrubContactPII,
} from "./storage-utils.js";

export const WORKORDERS_STORAGE_KEY = "campus-helpdesk-workorders-v1";

export const WORKORDER_STATUSES = {
    pending: "Pending",
    assigned: "Assigned",
    in_progress: "In Progress",
    on_hold: "On Hold",
    completed: "Completed",
};

export const WORKORDER_PRIORITIES = { high: "High", medium: "Medium", low: "Low" };

function parseDeadlineEndMs(deadline) {
    const raw = String(deadline ?? "").trim();
    if (!raw) return Number.NaN;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        const [y, m, d] = raw.split("-").map(Number);
        return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
    }
    return Date.parse(raw);
}

export function isWorkOrderOverdue(wo, nowMs = Date.now()) {
    if (!wo || wo.status === "completed") return false;
    const endMs = parseDeadlineEndMs(wo.deadline);
    return !Number.isNaN(endMs) && endMs < nowMs;
}

function validChecklistItem(item) {
    return isPlainObject(item)
        && typeof item.id === "string" && item.id.trim().length > 0
        && typeof item.text === "string" && item.text.trim().length > 0;
}

function validUpdateItem(item) {
    return isPlainObject(item)
        && typeof item.text === "string" && item.text.trim().length > 0
        && typeof item.at === "string" && !Number.isNaN(Date.parse(item.at));
}

function sanitizeProofRecord(raw) {
    if (!isPlainObject(raw)) return null;
    const beforePhoto = sanitizePhotoRecord(raw.beforePhoto);
    const afterPhoto = sanitizePhotoRecord(raw.afterPhoto);
    const workSummary = cleanText(raw.workSummary, 800);
    if (!beforePhoto && !afterPhoto && !workSummary) return null;

    let studentFeedback = null;
    if (isPlainObject(raw.studentFeedback) && ["resolved", "persists"].includes(raw.studentFeedback.outcome)) {
        studentFeedback = {
            outcome: raw.studentFeedback.outcome,
            comment: scrubContactPII(cleanText(raw.studentFeedback.comment, 500)),
            submittedAt: typeof raw.studentFeedback.submittedAt === "string" && !Number.isNaN(Date.parse(raw.studentFeedback.submittedAt))
                ? raw.studentFeedback.submittedAt
                : "",
        };
    }

    return {
        beforePhoto,
        afterPhoto,
        workSummary,
        uploadedAt: typeof raw.uploadedAt === "string" && !Number.isNaN(Date.parse(raw.uploadedAt)) ? raw.uploadedAt : "",
        uploadedBy: cleanText(raw.uploadedBy, 80),
        studentFeedback,
    };
}

function validWorkOrder(entry) {
    return isPlainObject(entry)
        && typeof entry.id === "string" && entry.id.trim().length > 0
        && typeof entry.complaintId === "string" && entry.complaintId.trim().length > 0
        && typeof entry.title === "string" && entry.title.trim().length > 0
        && Object.hasOwn(WORKORDER_STATUSES, entry.status)
        && Object.hasOwn(WORKORDER_PRIORITIES, entry.priority)
        && typeof entry.createdAt === "string" && !Number.isNaN(Date.parse(entry.createdAt));
}

function sanitizeWorkOrder(entry) {
    const loc = isPlainObject(entry.location) ? entry.location : {};
    return {
        id: cleanText(entry.id, 40),
        complaintId: cleanText(entry.complaintId, 40),
        complaintStudentId: cleanText(entry.complaintStudentId, 40),
        title: cleanText(entry.title, 140),
        description: cleanText(entry.description, 1500),
        assignee: cleanText(entry.assignee, 100),
        team: cleanText(entry.team, 80),
        priority: entry.priority,
        status: entry.status,
        deadline: cleanText(entry.deadline, 40),
        location: {
            building: cleanText(loc.building, 120),
            floor: cleanText(loc.floor, 60),
            room: cleanText(loc.room, 120),
            locationCode: cleanText(loc.locationCode, 40),
            landmark: cleanText(loc.landmark, 120),
        },
        materials: Array.isArray(entry.materials)
            ? entry.materials.map(m => cleanText(m, 100)).filter(Boolean).slice(0, 25)
            : [],
        checklist: Array.isArray(entry.checklist)
            ? entry.checklist.filter(validChecklistItem).map(item => ({
                id: cleanText(item.id, 40),
                text: cleanText(item.text, 160),
                done: Boolean(item.done),
            }))
            : [],
        updates: Array.isArray(entry.updates)
            ? entry.updates.filter(validUpdateItem).map(u => ({
                id: cleanText(u.id, 40) || makeId("WOU"),
                text: cleanText(u.text, 600),
                author: cleanText(u.author, 80) || "Maintenance desk",
                at: u.at,
            }))
            : [],
        repairProof: sanitizeProofRecord(entry.repairProof),
        createdAt: entry.createdAt,
        updatedAt: typeof entry.updatedAt === "string" && !Number.isNaN(Date.parse(entry.updatedAt)) ? entry.updatedAt : entry.createdAt,
        completedAt: typeof entry.completedAt === "string" && !Number.isNaN(Date.parse(entry.completedAt)) ? entry.completedAt : "",
    };
}

const emptyWorkOrderData = () => ({ workOrders: [], complaintProofs: {} });

function sanitizeWorkOrderPayload(parsed) {
    const hasWO = Object.hasOwn(parsed, "workOrders");
    const hasCP = Object.hasOwn(parsed, "complaintProofs");
    if ((hasWO && !Array.isArray(parsed.workOrders)) || (hasCP && !isPlainObject(parsed.complaintProofs)) || (!hasWO && !hasCP)) {
        return {
            status: "corrupted",
            writable: false,
            data: emptyWorkOrderData(),
            skippedCount: 0,
            error: "Saved work order storage has an unexpected structure. Existing storage was left untouched.",
        };
    }

    let skippedCount = 0;
    const workOrders = [];
    for (const row of parsed.workOrders ?? []) {
        if (validWorkOrder(row)) workOrders.push(sanitizeWorkOrder(row));
        else skippedCount++;
    }

    const complaintProofs = {};
    for (const [cid, proof] of Object.entries(parsed.complaintProofs ?? {})) {
        if (!cid) { skippedCount++; continue; }
        const clean = sanitizeProofRecord(proof);
        if (clean) complaintProofs[cid] = clean;
        else if (proof !== null) skippedCount++;
    }

    return {
        status: skippedCount > 0 ? "partial" : "ok",
        writable: true,
        data: { workOrders, complaintProofs },
        skippedCount,
        error: skippedCount > 0 ? "Some malformed work order entries were skipped safely." : "",
    };
}

export function readWorkOrderStorageState() {
    return safeReadStorage(WORKORDERS_STORAGE_KEY, emptyWorkOrderData, sanitizeWorkOrderPayload, "work order data");
}

export function persistWorkOrderData(data) {
    safeWriteStorage(
        WORKORDERS_STORAGE_KEY,
        data,
        "Storage is full. Your work order or repair proof has not been saved, and existing data remains untouched.",
    );
}

function normalizeListInput(raw, maxItems = 20) {
    const arr = Array.isArray(raw) ? raw : String(raw ?? "").split(/\r?\n|,/).map(s => s.trim());
    const out = [];
    for (const item of arr) {
        const clean = cleanText(typeof item === "string" ? item : item?.text, 140);
        if (clean) out.push(clean);
        if (out.length >= maxItems) break;
    }
    return out;
}

function buildLocationSnapshot({ building = "", floor = "", room = "", locationCode = "", landmark = "" }, complaint = null) {
    const dest = complaint ? resolveTicketDestination(complaint) : {};
    return {
        building: cleanText(building || dest.building || "", 120),
        floor: cleanText(floor || dest.floor || "", 60),
        room: cleanText(room || dest.room || "", 120),
        locationCode: cleanText(locationCode || dest.locationCode || "", 40),
        landmark: cleanText(landmark || dest.landmark || "", 120),
    };
}

function presentWorkOrderForActor(wo, nowMs = Date.now()) {
    const overdue = isWorkOrderOverdue(wo, nowMs);
    const doneSteps = wo.checklist.filter(c => c.done).length;
    return {
        ...wo,
        statusLabel: WORKORDER_STATUSES[wo.status],
        priorityLabel: WORKORDER_PRIORITIES[wo.priority],
        isOverdue: overdue,
        checklistProgress: { done: doneSteps, total: wo.checklist.length },
    };
}

export function listWorkOrdersForActor(actor, complaints = [], { filter = "all" } = {}, nowMs = Date.now()) {
    const state = readWorkOrderStorageState();
    const isStaff = actor?.role === "Staff";
    const ownedComplaintIds = new Set(
        (complaints ?? []).filter(c => isStaff || c.studentId === actor?.id).map(c => c.id),
    );

    const visible = state.data.workOrders
        .filter(wo => {
            if (isStaff) return true;
            if (!actor?.id) return false;
            return wo.complaintStudentId === actor.id || ownedComplaintIds.has(wo.complaintId);
        })
        .map(wo => presentWorkOrderForActor(wo, nowMs))
        .filter(wo => {
            if (filter === "overdue") return wo.isOverdue;
            if (filter === "pending") return wo.status !== "completed";
            if (filter === "completed") return wo.status === "completed";
            return true;
        })
        .sort((a, b) => {
            if (a.isOverdue && !b.isOverdue) return -1;
            if (b.isOverdue && !a.isOverdue) return 1;
            return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
        });

    const allOwned = state.data.workOrders
        .filter(wo => isStaff || (actor?.id && (wo.complaintStudentId === actor.id || ownedComplaintIds.has(wo.complaintId))))
        .map(wo => presentWorkOrderForActor(wo, nowMs));

    return {
        storageState: { status: state.status, writable: state.writable, skippedCount: state.skippedCount, error: state.error },
        workOrders: visible,
        summary: {
            total: allOwned.length,
            pending: allOwned.filter(w => w.status !== "completed").length,
            overdue: allOwned.filter(w => w.isOverdue).length,
            completed: allOwned.filter(w => w.status === "completed").length,
        },
    };
}

export function getComplaintWorkOrdersAndProof(complaintId, actor, complaint = null, nowMs = Date.now()) {
    const state = readWorkOrderStorageState();
    const isStaff = actor?.role === "Staff";
    const canView = isStaff || (actor?.id && complaint?.studentId === actor.id);
    if (!canView || !complaintId) return { workOrders: [], complaintProof: null };

    const matchingOrders = state.data.workOrders
        .filter(wo => wo.complaintId === complaintId && (isStaff || !wo.complaintStudentId || wo.complaintStudentId === actor.id))
        .map(wo => presentWorkOrderForActor(wo, nowMs));

    const complaintProof = state.data.complaintProofs[complaintId]
        ?? matchingOrders.find(wo => wo.repairProof)?.repairProof
        ?? null;

    return { workOrders: matchingOrders, complaintProof };
}

/**
 * Create an actionable maintenance work order linked to an existing complaint without altering the complaint.
 */
export function createWorkOrder({
    complaintId,
    title,
    description = "",
    assignee = "",
    team = "facilities",
    priority = "medium",
    deadline = "",
    building = "",
    floor = "",
    room = "",
    landmark = "",
    locationCode = "",
    materials = [],
    checklist = [],
    initialStatus = "pending",
}, actor, { complaint = null, nowMs = Date.now() } = {}) {
    requireStaff(actor, "Only helpdesk staff can create work orders.");
    const state = readWorkOrderStorageState();
    if (!state.writable) throw new Error(state.error);

    const cid = cleanText(complaintId, 40);
    if (!cid) throw new Error("Select a valid complaint before creating a work order.");
    if (complaint && complaint.id !== cid) throw new Error("Selected complaint does not match work order target.");

    const cleanTitle = cleanText(title, 140);
    if (!cleanTitle) throw new Error("Enter a work order task title.");
    if (!Object.hasOwn(WORKORDER_PRIORITIES, priority)) throw new Error("Choose a valid priority.");
    if (!Object.hasOwn(WORKORDER_STATUSES, initialStatus)) throw new Error("Choose a valid initial work order status.");

    const cleanDeadline = cleanText(deadline, 40);
    if (cleanDeadline && Number.isNaN(parseDeadlineEndMs(cleanDeadline))) {
        throw new Error("Enter a valid deadline date.");
    }

    const cleanAssignee = cleanText(assignee, 100);
    const derivedStatus = cleanAssignee && initialStatus === "pending" ? "assigned" : initialStatus;
    const nowIso = new Date(nowMs).toISOString();
    const normChecklist = normalizeListInput(checklist, 25).map((text, idx) => ({
        id: `CHK-${idx + 1}`,
        text,
        done: false,
    }));

    const wo = {
        id: makeId("WO"),
        complaintId: cid,
        complaintStudentId: cleanText(complaint?.studentId || "", 40),
        title: cleanTitle,
        description: cleanText(description, 1500) || cleanText(complaint?.text || "", 500),
        assignee: cleanAssignee,
        team: cleanText(team, 80) || "facilities",
        priority,
        status: derivedStatus,
        deadline: cleanDeadline,
        location: buildLocationSnapshot({ building, floor, room, locationCode, landmark }, complaint),
        materials: normalizeListInput(materials, 25),
        checklist: normChecklist,
        updates: [
            { id: makeId("WOU"), text: `Work order created (${WORKORDER_STATUSES[derivedStatus]}).`, author: actor.name, at: nowIso },
        ],
        repairProof: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: derivedStatus === "completed" ? nowIso : "",
    };

    persistWorkOrderData({ ...state.data, workOrders: [wo, ...state.data.workOrders] });
    return wo.id;
}

export function updateWorkOrder(workOrderId, updates = {}, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can update work orders.");
    const state = readWorkOrderStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.workOrders.findIndex(w => w.id === workOrderId);
    if (idx < 0) throw new Error("Work order not found.");

    const current = state.data.workOrders[idx];
    const nextStatus = updates.status ?? current.status;
    if (!Object.hasOwn(WORKORDER_STATUSES, nextStatus)) throw new Error("Invalid work order status.");
    const nextPriority = updates.priority ?? current.priority;
    if (!Object.hasOwn(WORKORDER_PRIORITIES, nextPriority)) throw new Error("Invalid work order priority.");

    const nowIso = new Date(nowMs).toISOString();
    const statusChanged = nextStatus !== current.status;
    const nextUpdates = [...current.updates];
    if (statusChanged) {
        nextUpdates.push({
            id: makeId("WOU"),
            text: `Status changed from ${WORKORDER_STATUSES[current.status]} to ${WORKORDER_STATUSES[nextStatus]}.`,
            author: actor.name,
            at: nowIso,
        });
    }

    const nextDeadline = updates.deadline !== undefined ? cleanText(updates.deadline, 40) : current.deadline;
    if (nextDeadline && Number.isNaN(parseDeadlineEndMs(nextDeadline))) {
        throw new Error("Enter a valid deadline date.");
    }

    const updated = {
        ...current,
        title: updates.title !== undefined ? (cleanText(updates.title, 140) || current.title) : current.title,
        description: updates.description !== undefined ? cleanText(updates.description, 1500) : current.description,
        assignee: updates.assignee !== undefined ? cleanText(updates.assignee, 100) : current.assignee,
        team: updates.team !== undefined ? cleanText(updates.team, 80) : current.team,
        priority: nextPriority,
        status: nextStatus,
        deadline: nextDeadline,
        materials: updates.materials !== undefined ? normalizeListInput(updates.materials, 25) : current.materials,
        updates: nextUpdates,
        updatedAt: nowIso,
        completedAt: nextStatus === "completed" ? (current.completedAt || nowIso) : "",
    };

    const nextList = [...state.data.workOrders];
    nextList[idx] = updated;
    persistWorkOrderData({ ...state.data, workOrders: nextList });
    return presentWorkOrderForActor(updated, nowMs);
}

export function addWorkOrderChecklistStep(workOrderId, stepText, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can edit work order checklists.");
    const text = cleanText(stepText, 160);
    if (!text) throw new Error("Enter a checklist item description.");
    const state = readWorkOrderStorageState();
    if (!state.writable) throw new Error(state.error);
    const idx = state.data.workOrders.findIndex(w => w.id === workOrderId);
    if (idx < 0) throw new Error("Work order not found.");

    const current = state.data.workOrders[idx];
    const updated = {
        ...current,
        checklist: [...current.checklist, { id: makeId("CHK"), text, done: false }],
        updatedAt: new Date(nowMs).toISOString(),
    };
    const nextList = [...state.data.workOrders];
    nextList[idx] = updated;
    persistWorkOrderData({ ...state.data, workOrders: nextList });
    return presentWorkOrderForActor(updated, nowMs);
}

export function toggleWorkOrderChecklistStep(workOrderId, stepId, done, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can update work order checklist progress.");
    const state = readWorkOrderStorageState();
    if (!state.writable) throw new Error(state.error);
    const idx = state.data.workOrders.findIndex(w => w.id === workOrderId);
    if (idx < 0) throw new Error("Work order not found.");

    const current = state.data.workOrders[idx];
    if (!current.checklist.some(c => c.id === stepId)) throw new Error("Checklist step not found.");

    const updated = {
        ...current,
        checklist: current.checklist.map(c => (c.id === stepId ? { ...c, done: Boolean(done) } : c)),
        updatedAt: new Date(nowMs).toISOString(),
    };
    const nextList = [...state.data.workOrders];
    nextList[idx] = updated;
    persistWorkOrderData({ ...state.data, workOrders: nextList });
    return presentWorkOrderForActor(updated, nowMs);
}

export function addWorkOrderProgress(workOrderId, message, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can post work order progress updates.");
    const text = cleanText(message, 600);
    if (!text) throw new Error("Enter a work order progress update before saving.");
    const state = readWorkOrderStorageState();
    if (!state.writable) throw new Error(state.error);
    const idx = state.data.workOrders.findIndex(w => w.id === workOrderId);
    if (idx < 0) throw new Error("Work order not found.");

    const current = state.data.workOrders[idx];
    const nowIso = new Date(nowMs).toISOString();
    const updated = {
        ...current,
        updates: [...current.updates, { id: makeId("WOU"), text, author: actor.name, at: nowIso }],
        updatedAt: nowIso,
    };
    const nextList = [...state.data.workOrders];
    nextList[idx] = updated;
    persistWorkOrderData({ ...state.data, workOrders: nextList });
    return presentWorkOrderForActor(updated, nowMs);
}

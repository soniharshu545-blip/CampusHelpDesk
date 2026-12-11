import { categories } from "./rules.js";
import { HARD_MAX_DATA_URL_BYTES, PHOTO_TYPE_ERROR, STORAGE_FULL_PHOTO_ERROR, sanitizePhotoRecord } from "./photo.js";

const storageKey = "campus-helpdesk-workspace-v2";

export const accounts = [
    { id: "staff", name: "Meghna Rao", role: "Staff", label: "Meghna Rao · Helpdesk staff" },
    { id: "aman", name: "Aman Verma", role: "Student", label: "Aman Verma · Student" },
    { id: "sara", name: "Sara Khan", role: "Student", label: "Sara Khan · Student" },
];

export const statuses = {
    new: "New", assigned: "Assigned", active: "In progress", waiting: "Waiting on student", resolved: "Resolved",
};

export const teams = {
    network: "Network Services", facilities: "Facilities & Hostel", accounts: "Accounts Office",
    student: "Student Services", labs: "Lab Support", exams: "Exam Cell",
};

export const availablePriorities = { high: "High", medium: "Medium", low: "Low" };

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validSubmission(entry) {
    return isPlainObject(entry) &&
        typeof entry.id === "string" && entry.id.trim().length > 0 &&
        typeof entry.subject === "string" && entry.subject.trim().length > 0 &&
        typeof entry.text === "string" && entry.text.trim().length > 0 &&
        typeof entry.sender === "string" &&
        typeof entry.receivedAt === "string" && !Number.isNaN(Date.parse(entry.receivedAt));
}

function sanitizeSubmission(entry) {
    const { photo: rawPhoto, ...rest } = entry;
    let cleanDetails = null;
    if (isPlainObject(entry.locationDetails)) {
        cleanDetails = {
            area: typeof entry.locationDetails.area === "string" ? entry.locationDetails.area.slice(0, 80) : "",
            building: typeof entry.locationDetails.building === "string" ? entry.locationDetails.building.slice(0, 120) : "",
            floor: typeof entry.locationDetails.floor === "string" ? entry.locationDetails.floor.slice(0, 60) : "",
            room: typeof entry.locationDetails.room === "string" ? entry.locationDetails.room.slice(0, 120) : "",
            landmark: typeof entry.locationDetails.landmark === "string" ? entry.locationDetails.landmark.slice(0, 120) : "",
            locationCode: typeof entry.locationDetails.locationCode === "string" ? entry.locationDetails.locationCode.slice(0, 40) : "",
            manual: Boolean(entry.locationDetails.manual),
            verifiedLocation: Boolean(entry.locationDetails.verifiedLocation),
        };
    }
    const cleanPhoto = sanitizePhotoRecord(rawPhoto);
    return {
        ...rest,
        location: typeof entry.location === "string" ? entry.location : "",
        ...(cleanDetails ? { locationDetails: cleanDetails } : {}),
        ...(cleanPhoto ? { photo: cleanPhoto } : {}),
        studentId: typeof entry.studentId === "string" ? entry.studentId : "",
        channel: typeof entry.channel === "string" ? entry.channel : "Student portal",
    };
}

function validUpdateEntry(entry) {
    return isPlainObject(entry) &&
        typeof entry.text === "string" &&
        typeof entry.author === "string" &&
        typeof entry.at === "string" && !Number.isNaN(Date.parse(entry.at));
}

function validStageEntry(entry) {
    return isPlainObject(entry)
        && typeof entry.stage === "string" && entry.stage.trim().length > 0
        && typeof entry.at === "string" && !Number.isNaN(Date.parse(entry.at));
}

function sanitizeReview(entry) {
    if (!isPlainObject(entry)) return { ok: false };
    if (entry.status !== undefined && (typeof entry.status !== "string" || !Object.hasOwn(statuses, entry.status))) {
        return { ok: false };
    }
    if (entry.category !== undefined && entry.category !== "" && (typeof entry.category !== "string" || !Object.hasOwn(categories, entry.category))) {
        return { ok: false };
    }
    if (entry.priority !== undefined && entry.priority !== "" && (typeof entry.priority !== "string" || !Object.hasOwn(availablePriorities, entry.priority))) {
        return { ok: false };
    }
    if (entry.team !== undefined && entry.team !== "" && (typeof entry.team !== "string" || !Object.hasOwn(teams, entry.team))) {
        return { ok: false };
    }
    if (entry.handoff !== undefined && typeof entry.handoff !== "string") {
        return { ok: false };
    }
    if (entry.updates !== undefined && !Array.isArray(entry.updates)) {
        return { ok: false };
    }
    if (entry.internalNotes !== undefined && !Array.isArray(entry.internalNotes)) {
        return { ok: false };
    }
    if (entry.stageHistory !== undefined && !Array.isArray(entry.stageHistory)) {
        return { ok: false };
    }
    let skippedUpdates = 0;
    const cleanUpdates = Array.isArray(entry.updates)
        ? entry.updates.filter(item => {
            if (validUpdateEntry(item)) return true;
            skippedUpdates++;
            return false;
        })
        : undefined;
    const cleanInternalNotes = Array.isArray(entry.internalNotes)
        ? entry.internalNotes.filter(item => {
            if (validUpdateEntry(item)) return true;
            skippedUpdates++;
            return false;
        })
        : undefined;
    const cleanStageHistory = Array.isArray(entry.stageHistory)
        ? entry.stageHistory.filter(item => {
            if (validStageEntry(item)) return true;
            skippedUpdates++;
            return false;
        })
        : undefined;
    const value = { ...entry };
    if (cleanUpdates !== undefined) value.updates = cleanUpdates;
    if (cleanInternalNotes !== undefined) value.internalNotes = cleanInternalNotes;
    if (cleanStageHistory !== undefined) value.stageHistory = cleanStageHistory;
    return { ok: true, value, skippedUpdates };
}

/**
 * Read and inspect workspace data from localStorage without ever overwriting
 * corrupted or unexpected data. Distinguishes missing, valid, partial, and
 * unrecoverable storage states.
 */
function readLocal() {
    let raw;
    try {
        raw = localStorage.getItem(storageKey);
    } catch {
        return {
            status: "corrupted",
            writable: false,
            submissions: [],
            reviews: {},
            skippedSubmissions: 0,
            skippedReviews: 0,
            error: "Browser storage could not be accessed.",
        };
    }

    if (raw === null) {
        return {
            status: "empty",
            writable: true,
            submissions: [],
            reviews: {},
            skippedSubmissions: 0,
            skippedReviews: 0,
            error: "",
        };
    }

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return {
            status: "corrupted",
            writable: false,
            submissions: [],
            reviews: {},
            skippedSubmissions: 0,
            skippedReviews: 0,
            error: "Saved workspace data in this browser is corrupted and could not be loaded. Existing storage was left untouched.",
        };
    }

    if (!isPlainObject(parsed)) {
        return {
            status: "corrupted",
            writable: false,
            submissions: [],
            reviews: {},
            skippedSubmissions: 0,
            skippedReviews: 0,
            error: "Saved workspace data has an unexpected format and could not be loaded. Existing storage was left untouched.",
        };
    }

    const keys = Object.keys(parsed);
    const hasSubmissions = Object.hasOwn(parsed, "submissions");
    const hasReviews = Object.hasOwn(parsed, "reviews");
    if (keys.length > 0 && !hasSubmissions && !hasReviews) {
        return {
            status: "corrupted",
            writable: false,
            submissions: [],
            reviews: {},
            skippedSubmissions: 0,
            skippedReviews: 0,
            error: "Saved workspace data has an unexpected structure. Existing storage was left untouched.",
        };
    }

    const badSubmissionsContainer = hasSubmissions && !Array.isArray(parsed.submissions);
    const badReviewsContainer = hasReviews && !isPlainObject(parsed.reviews);

    let skippedSubmissions = 0;
    const submissions = Array.isArray(parsed.submissions)
        ? parsed.submissions.filter(entry => {
            if (validSubmission(entry)) return true;
            skippedSubmissions++;
            return false;
        }).map(sanitizeSubmission)
        : [];

    let skippedReviews = 0;
    const reviews = {};
    if (isPlainObject(parsed.reviews)) {
        for (const [id, entry] of Object.entries(parsed.reviews)) {
            if (!id || typeof id !== "string") {
                skippedReviews++;
                continue;
            }
            const clean = sanitizeReview(entry);
            if (!clean.ok) {
                skippedReviews++;
                continue;
            }
            if (clean.skippedUpdates > 0) skippedReviews++;
            reviews[id] = clean.value;
        }
    }

    if (badSubmissionsContainer || badReviewsContainer) {
        return {
            status: "corrupted",
            writable: false,
            submissions,
            reviews,
            skippedSubmissions,
            skippedReviews,
            error: "Saved workspace data is partially malformed. Recoverable records are shown, and writes are blocked to prevent overwriting existing storage.",
        };
    }

    if (skippedSubmissions > 0 || skippedReviews > 0) {
        return {
            status: "partial",
            writable: true,
            submissions,
            reviews,
            skippedSubmissions,
            skippedReviews,
            error: "Some corrupted saved records were skipped while loading recoverable workspace data.",
        };
    }

    return {
        status: "ok",
        writable: true,
        submissions,
        reviews,
        skippedSubmissions: 0,
        skippedReviews: 0,
        error: "",
    };
}

export function readStorageState() {
    const { status, writable, skippedSubmissions, skippedReviews, error } = readLocal();
    return { status, writable, skippedSubmissions, skippedReviews, error };
}

function validMessage(entry) {
    return entry && typeof entry.id === "string" && typeof entry.sender === "string" &&
        typeof entry.text === "string" && !Number.isNaN(Date.parse(entry.receivedAt));
}

export async function readSeed() {
    const response = await fetch("./data/messages.json");
    if (!response.ok) throw new Error("Sample data could not be loaded.");
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.some(entry => !validMessage(entry))) {
        throw new Error("Sample data should contain complete messages.");
    }
    return rows.map(entry => ({
        ...entry,
        studentId: accounts.find(account => account.role === "Student" && account.name === entry.sender)?.id ?? "",
        subject: entry.text.split(/\r?\n/, 1)[0].slice(0, 78),
        location: "",
        channel: "Imported message",
    }));
}

function persist(data) {
    try {
        localStorage.setItem(storageKey, JSON.stringify(data));
    } catch (error) {
        const isQuota = error?.name === "QuotaExceededError"
            || error?.name === "NS_ERROR_DOM_QUOTA_REACHED"
            || error?.code === 22
            || error?.code === 1014
            || /quota|storage/i.test(String(error?.message ?? ""));
        if (isQuota) throw new Error(STORAGE_FULL_PHOTO_ERROR);
        throw error;
    }
}

export function allRequests(seed) {
    const saved = readLocal();
    return [...saved.submissions, ...seed].map(entry => ({
        ...entry,
        review: {
            category: "",
            priority: "",
            team: "",
            handoff: "",
            status: "new",
            updates: [],
            internalNotes: [],
            stageHistory: [],
            ...saved.reviews[entry.id],
        },
    }));
}

export function submitRequest({ reporter, subject, location, locationDetails = null, photo = null, text }, actor) {
    const saved = readLocal();
    if (!saved.writable) throw new Error(saved.error);
    let cleanPhoto = null;
    if (photo !== null && photo !== undefined) {
        if (typeof photo?.dataUrl === "string" && photo.dataUrl.length > HARD_MAX_DATA_URL_BYTES) {
            throw new Error(STORAGE_FULL_PHOTO_ERROR);
        }
        cleanPhoto = sanitizePhotoRecord(photo);
        if (!cleanPhoto) throw new Error(PHOTO_TYPE_ERROR);
    }
    const id = "REQ-" + crypto.randomUUID().slice(0, 8).toUpperCase();
    const staff = actor.role === "Staff";
    const request = {
        id, subject, location, text, sender: staff ? reporter : actor.name,
        ...(isPlainObject(locationDetails) ? { locationDetails } : {}),
        ...(cleanPhoto ? { photo: cleanPhoto } : {}),
        studentId: staff ? (accounts.find(account => account.role === "Student" &&
            account.name.toLowerCase() === reporter.toLowerCase())?.id ?? "") : actor.id,
        channel: staff ? "Desk intake" : "Student portal",
        receivedAt: new Date().toISOString(),
    };
    persist({ submissions: [request, ...saved.submissions], reviews: saved.reviews });
    return id;
}

/**
 * Validate triage review fields against status-specific workflow requirements.
 */
export function validateReview(changes) {
    if (!changes || typeof changes !== "object") {
        return { ok: false, field: "status", message: "Review details are missing." };
    }
    const status = String(changes.status ?? "");
    const category = String(changes.category ?? "");
    const priority = String(changes.priority ?? "");
    const team = String(changes.team ?? "");
    const handoff = String(changes.handoff ?? "").trim();

    if (!Object.hasOwn(statuses, status)) {
        return { ok: false, field: "status", message: "Choose a valid status." };
    }
    if (category && !Object.hasOwn(categories, category)) {
        return { ok: false, field: "category", message: "Choose a valid category." };
    }
    if (priority && !Object.hasOwn(availablePriorities, priority)) {
        return { ok: false, field: "priority", message: "Choose a valid priority." };
    }
    if (team && !Object.hasOwn(teams, team)) {
        return { ok: false, field: "team", message: "Choose a valid receiving team." };
    }
    if (handoff.length > 600) {
        return { ok: false, field: "handoff", message: "Team handoff must be 600 characters or fewer." };
    }

    if (status === "assigned") {
        const missing = [];
        if (!category) missing.push(["category", "category"]);
        if (!priority) missing.push(["priority", "priority"]);
        if (!team) missing.push(["team", "receiving team"]);
        if (!handoff) missing.push(["handoff", "team handoff"]);
        if (missing.length) {
            return {
                ok: false,
                field: missing[0][0],
                message: `Before marking a request as Assigned, provide: ${missing.map(([, label]) => label).join(", ")}.`,
            };
        }
    }

    if (status === "active") {
        const missing = [];
        if (!team) missing.push(["team", "receiving team"]);
        if (!handoff) missing.push(["handoff", "team handoff"]);
        if (missing.length) {
            return {
                ok: false,
                field: missing[0][0],
                message: `Before setting status to In progress, provide: ${missing.map(([, label]) => label).join(", ")}.`,
            };
        }
    }

    return { ok: true, value: { ...changes, status, category, priority, team, handoff } };
}

export function saveReview(id, changes, actor) {
    if (actor?.role !== "Staff") throw new Error("Only desk staff can update a request.");
    if (!id || typeof id !== "string") throw new Error("Invalid request ID.");
    const saved = readLocal();
    if (!saved.writable) throw new Error(saved.error);
    const previous = saved.reviews[id] ?? {};
    const merged = { category: "", priority: "", team: "", handoff: "", status: "new", ...previous, ...changes };
    const result = validateReview(merged);
    if (!result.ok) throw new Error(result.message);

    // Record real transition timestamps cleanly without inventing unrecorded past stages.
    const nowIso = new Date().toISOString();
    const existingHistory = Array.isArray(previous.stageHistory) ? [...previous.stageHistory] : [];
    const hasReviewSignal = Boolean(result.value.category || result.value.priority || result.value.team || result.value.status !== "new");
    if (hasReviewSignal && !existingHistory.some(item => item.stage === "reviewed")) {
        existingHistory.push({ stage: "reviewed", status: result.value.status, at: nowIso });
    }
    if (result.value.status !== "new" && (previous.status !== result.value.status || !existingHistory.some(item => item.stage === result.value.status))) {
        existingHistory.push({ stage: result.value.status, status: result.value.status, at: nowIso });
    }

    persist({
        submissions: saved.submissions,
        reviews: { ...saved.reviews, [id]: { ...result.value, stageHistory: existingHistory } },
    });
}

export function addInternalNote(id, text, actor) {
    if (actor?.role !== "Staff") throw new Error("Only desk staff can save internal notes.");
    if (!id || typeof id !== "string") throw new Error("Invalid request ID.");
    const noteText = String(text ?? "").trim();
    if (!noteText) throw new Error("Enter an internal note before saving.");
    const saved = readLocal();
    if (!saved.writable) throw new Error(saved.error);
    const previous = saved.reviews[id] ?? {};
    const note = { text: noteText, author: actor.name, at: new Date().toISOString() };
    persist({
        submissions: saved.submissions,
        reviews: { ...saved.reviews, [id]: { ...previous, internalNotes: [...(previous.internalNotes ?? []), note] } },
    });
}

export function sendUpdate(id, text, actor) {
    if (actor?.role !== "Staff") throw new Error("Only desk staff can send updates.");
    if (!id || typeof id !== "string") throw new Error("Invalid request ID.");
    const reply = String(text ?? "").trim();
    if (!reply) throw new Error("Enter an update before sending.");
    const saved = readLocal();
    if (!saved.writable) throw new Error(saved.error);
    const previous = saved.reviews[id] ?? {};
    const update = { text: reply, author: actor.name, at: new Date().toISOString() };
    persist({
        submissions: saved.submissions,
        reviews: { ...saved.reviews, [id]: { ...previous, updates: [...(previous.updates ?? []), update] } },
    });
}

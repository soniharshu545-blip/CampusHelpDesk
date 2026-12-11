import { findRegisteredLocation } from "./campus-locations.js";
import {
    cleanText, isPlainObject, makeId, requireSignedIn, requireStaff, safeReadStorage, safeWriteStorage, scrubContactPII,
} from "./storage-utils.js";

export const EXCHANGE_STORAGE_KEY = "campus-helpdesk-exchange-v1";

export const HELP_EXCHANGE_CATEGORIES = [
    "Academic Help",
    "Study Materials",
    "Borrowing Items",
    "Campus Guidance",
    "Event Assistance",
    "General Help",
];

export const HELP_EXCHANGE_STATUSES = {
    open: "Open",
    in_progress: "Matched / In Progress",
    completed: "Completed",
    suspended: "Suspended by Staff",
};

const MAX_OPEN_REQUESTS_PER_STUDENT = 5;

function validOffer(o) {
    return isPlainObject(o)
        && typeof o.id === "string" && o.id.trim().length > 0
        && typeof o.helperId === "string" && o.helperId.trim().length > 0
        && typeof o.message === "string" && o.message.trim().length > 0
        && ["pending", "accepted", "declined"].includes(o.status)
        && typeof o.at === "string" && !Number.isNaN(Date.parse(o.at));
}

function validReport(r) {
    return isPlainObject(r)
        && typeof r.reporterId === "string" && r.reporterId.trim().length > 0
        && typeof r.reason === "string" && r.reason.trim().length > 0
        && typeof r.at === "string" && !Number.isNaN(Date.parse(r.at));
}

function validExchangeItem(entry) {
    return isPlainObject(entry)
        && typeof entry.id === "string" && entry.id.trim().length > 0
        && typeof entry.title === "string" && entry.title.trim().length > 0
        && HELP_EXCHANGE_CATEGORIES.includes(entry.category)
        && Object.hasOwn(HELP_EXCHANGE_STATUSES, entry.status)
        && typeof entry.createdAt === "string" && !Number.isNaN(Date.parse(entry.createdAt));
}

function sanitizeExchangeItem(entry) {
    const locReg = findRegisteredLocation(entry.location);
    return {
        id: cleanText(entry.id, 40),
        title: scrubContactPII(cleanText(entry.title, 120)),
        category: entry.category,
        description: scrubContactPII(cleanText(entry.description, 800)),
        location: locReg ? `${locReg.label} (${locReg.building})` : cleanText(entry.location, 120),
        locationCode: cleanText(entry.locationCode || locReg?.code || "", 40),
        ownerId: cleanText(entry.ownerId, 40),
        status: entry.status,
        hidden: Boolean(entry.hidden),
        moderationNote: cleanText(entry.moderationNote, 240),
        offers: Array.isArray(entry.offers)
            ? entry.offers.filter(validOffer).map(o => ({
                id: cleanText(o.id, 40),
                helperId: cleanText(o.helperId, 40),
                message: scrubContactPII(cleanText(o.message, 400)),
                status: o.status,
                at: o.at,
            }))
            : [],
        reports: Array.isArray(entry.reports)
            ? entry.reports.filter(validReport).map(r => ({
                reporterId: cleanText(r.reporterId, 40),
                reason: scrubContactPII(cleanText(r.reason, 240)),
                at: r.at,
            }))
            : [],
        feedback: isPlainObject(entry.feedback) && cleanText(entry.feedback.comment, 400)
            ? {
                rating: Number.isInteger(entry.feedback.rating) ? Math.max(1, Math.min(5, entry.feedback.rating)) : 5,
                comment: scrubContactPII(cleanText(entry.feedback.comment, 400)),
                at: typeof entry.feedback.at === "string" && !Number.isNaN(Date.parse(entry.feedback.at)) ? entry.feedback.at : "",
            }
            : null,
        createdAt: entry.createdAt,
        updatedAt: typeof entry.updatedAt === "string" && !Number.isNaN(Date.parse(entry.updatedAt)) ? entry.updatedAt : entry.createdAt,
        completedAt: typeof entry.completedAt === "string" && !Number.isNaN(Date.parse(entry.completedAt)) ? entry.completedAt : "",
    };
}

const emptyExchangeData = () => ({ requests: [] });

function sanitizeExchangePayload(parsed) {
    if (!Object.hasOwn(parsed, "requests") || !Array.isArray(parsed.requests)) {
        return {
            status: "corrupted",
            writable: false,
            data: emptyExchangeData(),
            skippedCount: 0,
            error: "Saved Help Exchange data has an unexpected structure. Existing storage was left untouched.",
        };
    }
    let skippedCount = 0;
    const requests = [];
    for (const row of parsed.requests) {
        if (validExchangeItem(row)) requests.push(sanitizeExchangeItem(row));
        else skippedCount++;
    }
    return {
        status: skippedCount > 0 ? "partial" : "ok",
        writable: true,
        data: { requests },
        skippedCount,
        error: skippedCount > 0 ? "Some malformed Help Exchange entries were skipped safely." : "",
    };
}

export function readExchangeStorageState() {
    return safeReadStorage(EXCHANGE_STORAGE_KEY, emptyExchangeData, sanitizeExchangePayload, "Help Exchange data");
}

function saveExchangeData(data) {
    safeWriteStorage(
        EXCHANGE_STORAGE_KEY,
        data,
        "Storage is full. Help request or offer could not be saved, and existing data remains untouched.",
    );
}

function presentItemForActor(item, actor) {
    const isStaff = actor?.role === "Staff";
    const isOwner = Boolean(actor?.id && item.ownerId === actor.id);
    const hasMyOffer = Boolean(actor?.id && item.offers.some(o => o.helperId === actor.id));
    const hasReported = Boolean(actor?.id && item.reports.some(r => r.reporterId === actor.id));

    // Only owner & staff see offers list; individual offerer always sees their own offer status without leaking helper IDs.
    const visibleOffers = item.offers
        .filter(o => isStaff || isOwner || (actor?.id && o.helperId === actor.id))
        .map((o, i) => ({
            id: o.id,
            alias: o.helperId === actor?.id ? "Your offer" : `Campus peer #${i + 1}`,
            message: o.message,
            status: o.status,
            isMine: Boolean(actor?.id && o.helperId === actor.id),
            at: o.at,
        }));

    return {
        id: item.id,
        title: item.title,
        category: item.category,
        description: item.description,
        location: item.location,
        locationCode: item.locationCode,
        status: item.status,
        statusLabel: HELP_EXCHANGE_STATUSES[item.status],
        hidden: item.hidden,
        isOwner,
        hasMyOffer,
        hasReported,
        offerCount: item.offers.filter(o => o.status !== "declined").length,
        offers: visibleOffers,
        reportCount: item.reports.length,
        reports: isStaff ? item.reports.map(r => ({ reason: r.reason, at: r.at })) : [],
        moderationNote: isStaff ? item.moderationNote : "",
        feedback: item.feedback,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        completedAt: item.completedAt,
    };
}

export function listHelpExchangeForActor(actor, { query = "", category = "all", status = "active", reportedOnly = false } = {}) {
    const state = readExchangeStorageState();
    const isStaff = actor?.role === "Staff";
    const q = cleanText(query, 120).toLowerCase();

    const visible = state.data.requests
        .filter(item => {
            if (isStaff) return !reportedOnly || item.reports.length > 0 || item.hidden || item.status === "suspended";
            return !item.hidden && item.status !== "suspended";
        })
        .filter(item => category === "all" || item.category === category)
        .filter(item => {
            if (status === "all") return true;
            if (status === "active") return item.status === "open" || item.status === "in_progress";
            return item.status === status;
        })
        .filter(item => {
            if (!q) return true;
            return [item.id, item.title, item.category, item.description, item.location].join(" ").toLowerCase().includes(q);
        })
        .map(item => presentItemForActor(item, actor))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return {
        storageState: { status: state.status, writable: state.writable, skippedCount: state.skippedCount, error: state.error },
        requests: visible,
    };
}

export function createHelpExchangeRequest({ title, category, description, location = "" }, actor, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in before posting a peer help request.");
    const state = readExchangeStorageState();
    if (!state.writable) throw new Error(state.error);

    const cleanTitle = scrubContactPII(cleanText(title, 120));
    if (!cleanTitle) throw new Error("Enter a concise help request title.");
    if (!HELP_EXCHANGE_CATEGORIES.includes(category)) throw new Error("Choose a valid Help Exchange category.");
    const cleanDesc = scrubContactPII(cleanText(description, 800));
    if (!cleanDesc) throw new Error("Describe what peer help you need without personal phone/email contacts.");

    const openMine = state.data.requests.filter(r => r.ownerId === actor.id && !r.hidden && ["open", "in_progress"].includes(r.status));
    if (openMine.some(r => r.title.toLowerCase() === cleanTitle.toLowerCase())) {
        throw new Error("You already have an open Help Exchange request with the same title.");
    }
    if (openMine.length >= MAX_OPEN_REQUESTS_PER_STUDENT) {
        throw new Error(`Limit reached: at most ${MAX_OPEN_REQUESTS_PER_STUDENT} active Help Exchange requests at a time.`);
    }

    const regLoc = findRegisteredLocation(location);
    const nowIso = new Date(nowMs).toISOString();
    const record = {
        id: makeId("HLP"),
        title: cleanTitle,
        category,
        description: cleanDesc,
        location: regLoc ? `${regLoc.label} (${regLoc.building})` : cleanText(location, 120),
        locationCode: regLoc?.code ?? "",
        ownerId: actor.id,
        status: "open",
        hidden: false,
        moderationNote: "",
        offers: [],
        reports: [],
        feedback: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: "",
    };

    saveExchangeData({ requests: [record, ...state.data.requests] });
    return record.id;
}

export function offerHelpOnExchange(requestId, { message }, actor, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in before offering peer assistance.");
    const state = readExchangeStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.requests.findIndex(r => r.id === requestId);
    if (idx < 0) throw new Error("Help request not found.");
    const item = state.data.requests[idx];
    if (item.hidden || item.status !== "open") {
        throw new Error("This help request is not open for new offers.");
    }
    if (item.ownerId === actor.id) {
        throw new Error("You cannot offer help on your own request.");
    }
    if (item.offers.some(o => o.helperId === actor.id)) {
        throw new Error("You have already sent an assistance offer for this request.");
    }

    const cleanMsg = scrubContactPII(cleanText(message, 400));
    if (!cleanMsg) throw new Error("Enter an in-app note describing how you can help.");

    const nowIso = new Date(nowMs).toISOString();
    const updated = {
        ...item,
        offers: [...item.offers, { id: makeId("OFR"), helperId: actor.id, message: cleanMsg, status: "pending", at: nowIso }],
        updatedAt: nowIso,
    };
    const nextList = [...state.data.requests];
    nextList[idx] = updated;
    saveExchangeData({ requests: nextList });
    return presentItemForActor(updated, actor);
}

export function respondToHelpOffer(requestId, offerId, decision, actor, nowMs = Date.now()) {
    requireSignedIn(actor);
    if (!["accept", "decline"].includes(decision)) throw new Error("Choose accept or decline.");
    const state = readExchangeStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.requests.findIndex(r => r.id === requestId);
    if (idx < 0) throw new Error("Help request not found.");
    const item = state.data.requests[idx];
    if (item.ownerId !== actor.id && actor.role !== "Staff") {
        throw new Error("Only the student who posted this request can accept or decline offers.");
    }
    if (item.hidden || item.status === "suspended" || item.status === "completed") {
        throw new Error("Cannot modify offers on a closed or suspended request.");
    }
    if (!item.offers.some(o => o.id === offerId)) throw new Error("Offer not found.");

    const nowIso = new Date(nowMs).toISOString();
    const nextOffers = item.offers.map(o => {
        if (o.id === offerId) return { ...o, status: decision === "accept" ? "accepted" : "declined" };
        return decision === "accept" && o.status === "pending" ? { ...o, status: "declined" } : o;
    });

    const updated = {
        ...item,
        status: decision === "accept" ? "in_progress" : item.status,
        offers: nextOffers,
        updatedAt: nowIso,
    };
    const nextList = [...state.data.requests];
    nextList[idx] = updated;
    saveExchangeData({ requests: nextList });
    return presentItemForActor(updated, actor);
}

export function completeHelpExchangeRequest(requestId, { rating = 5, comment = "" }, actor, nowMs = Date.now()) {
    requireSignedIn(actor);
    const state = readExchangeStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.requests.findIndex(r => r.id === requestId);
    if (idx < 0) throw new Error("Help request not found.");
    const item = state.data.requests[idx];
    if (item.ownerId !== actor.id) {
        throw new Error("Only the request owner can mark peer assistance as completed.");
    }
    if (item.status !== "in_progress") {
        throw new Error("Accept an assistance offer before marking this request completed.");
    }

    const cleanComment = scrubContactPII(cleanText(comment, 400));
    const safeRating = Number.isFinite(Number(rating)) ? Math.max(1, Math.min(5, Math.round(Number(rating)))) : 5;
    const nowIso = new Date(nowMs).toISOString();

    const updated = {
        ...item,
        status: "completed",
        feedback: cleanComment ? { rating: safeRating, comment: cleanComment, at: nowIso } : { rating: safeRating, comment: "Completed smoothly.", at: nowIso },
        completedAt: nowIso,
        updatedAt: nowIso,
    };
    const nextList = [...state.data.requests];
    nextList[idx] = updated;
    saveExchangeData({ requests: nextList });
    return presentItemForActor(updated, actor);
}

export function reportHelpExchangeAbuse(requestId, { reason }, actor, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in before reporting inappropriate content.");
    const cleanReason = scrubContactPII(cleanText(reason, 240));
    if (!cleanReason) throw new Error("Describe why this listing or interaction is being reported.");

    const state = readExchangeStorageState();
    if (!state.writable) throw new Error(state.error);
    const idx = state.data.requests.findIndex(r => r.id === requestId);
    if (idx < 0) throw new Error("Help request not found.");
    const item = state.data.requests[idx];

    if (item.reports.some(r => r.reporterId === actor.id)) {
        throw new Error("You have already reported this request for staff review.");
    }

    const nowIso = new Date(nowMs).toISOString();
    const updated = {
        ...item,
        reports: [...item.reports, { reporterId: actor.id, reason: cleanReason, at: nowIso }],
        updatedAt: nowIso,
    };
    const nextList = [...state.data.requests];
    nextList[idx] = updated;
    saveExchangeData({ requests: nextList });
    return presentItemForActor(updated, actor);
}

export function moderateHelpExchangeRequest(requestId, { action, note = "" }, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can moderate Help Exchange content.");
    if (!["hide", "unhide", "suspend", "dismiss_reports"].includes(action)) {
        throw new Error("Choose a valid moderation action.");
    }
    const state = readExchangeStorageState();
    if (!state.writable) throw new Error(state.error);
    const idx = state.data.requests.findIndex(r => r.id === requestId);
    if (idx < 0) throw new Error("Help request not found.");

    const current = state.data.requests[idx];
    const cleanNote = cleanText(note, 240);
    let updated = { ...current, updatedAt: new Date(nowMs).toISOString() };

    if (action === "hide") updated = { ...updated, hidden: true, moderationNote: cleanNote || "Hidden by staff moderation" };
    else if (action === "unhide") updated = { ...updated, hidden: false, moderationNote: cleanNote };
    else if (action === "suspend") updated = { ...updated, hidden: true, status: "suspended", moderationNote: cleanNote || "Suspended for policy violation" };
    else if (action === "dismiss_reports") updated = { ...updated, reports: [], moderationNote: cleanNote || "Reports reviewed cleanly" };

    const nextList = [...state.data.requests];
    nextList[idx] = updated;
    saveExchangeData({ requests: nextList });
    return presentItemForActor(updated, actor);
}

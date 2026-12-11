import { findRegisteredLocation, noticeTargetDirectory } from "./campus-locations.js";

export const NOTICES_STORAGE_KEY = "campus-helpdesk-notices-v1";

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validNoticeRecord(entry) {
    return isPlainObject(entry)
        && typeof entry.id === "string" && entry.id.trim().length > 0
        && typeof entry.title === "string" && entry.title.trim().length > 0
        && typeof entry.message === "string" && entry.message.trim().length > 0
        && typeof entry.publishedAt === "string" && !Number.isNaN(Date.parse(entry.publishedAt))
        && typeof entry.updatedAt === "string" && !Number.isNaN(Date.parse(entry.updatedAt))
        && ["active", "expired"].includes(entry.status);
}

function sanitizeNoticeRecord(entry) {
    return {
        id: entry.id.trim(),
        title: entry.title.trim(),
        message: entry.message.trim(),
        targetScope: ["campus", "building", "location"].includes(entry.targetScope) ? entry.targetScope : "campus",
        targetLabel: typeof entry.targetLabel === "string" && entry.targetLabel.trim() ? entry.targetLabel.trim() : "Campus-wide",
        targetCode: typeof entry.targetCode === "string" ? entry.targetCode.trim() : "",
        status: entry.status,
        sourceFindingId: typeof entry.sourceFindingId === "string" ? entry.sourceFindingId.trim() : "",
        fromIntelligence: Boolean(entry.fromIntelligence),
        publishedAt: entry.publishedAt,
        updatedAt: entry.updatedAt,
        expiresAt: typeof entry.expiresAt === "string" && entry.expiresAt && !Number.isNaN(Date.parse(entry.expiresAt))
            ? entry.expiresAt
            : "",
    };
}

/**
 * Safely inspect Campus Notice Radar storage without ever overwriting corrupted payloads.
 */
export function readNoticeStorageState() {
    let raw;
    try {
        raw = localStorage.getItem(NOTICES_STORAGE_KEY);
    } catch {
        return { status: "corrupted", writable: false, notices: [], skippedCount: 0, error: "Notice storage could not be accessed." };
    }
    if (raw === null) {
        return { status: "empty", writable: true, notices: [], skippedCount: 0, error: "" };
    }

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return {
            status: "corrupted",
            writable: false,
            notices: [],
            skippedCount: 0,
            error: "Saved notices data in this browser is corrupted. Existing storage was left untouched.",
        };
    }

    if (!isPlainObject(parsed) || !Array.isArray(parsed.notices)) {
        return {
            status: "corrupted",
            writable: false,
            notices: [],
            skippedCount: 0,
            error: "Saved notices storage has an unexpected structure. Existing storage was left untouched.",
        };
    }

    const notices = [];
    let skippedCount = 0;
    for (const row of parsed.notices) {
        if (validNoticeRecord(row)) notices.push(sanitizeNoticeRecord(row));
        else skippedCount++;
    }

    return {
        status: skippedCount > 0 ? "partial" : "ok",
        writable: true,
        notices,
        skippedCount,
        error: skippedCount > 0 ? "Some corrupted notice entries were skipped safely." : "",
    };
}

function persistNotices(notices) {
    localStorage.setItem(NOTICES_STORAGE_KEY, JSON.stringify({ notices }));
}

export function isNoticeExpired(notice, nowMs = Date.now()) {
    if (!notice) return true;
    if (notice.status === "expired") return true;
    if (notice.expiresAt) {
        const expMs = Date.parse(notice.expiresAt);
        if (!Number.isNaN(expMs) && expMs <= nowMs) return true;
    }
    return false;
}

export function listNotices({ includeExpired = false, query = "", target = "" } = {}, nowMs = Date.now()) {
    const state = readNoticeStorageState();
    const q = String(query ?? "").trim().toLowerCase();
    const t = String(target ?? "").trim().toLowerCase();

    return state.notices
        .map(item => ({
            ...item,
            effectiveStatus: isNoticeExpired(item, nowMs) ? "expired" : "active",
        }))
        .filter(item => includeExpired || item.effectiveStatus === "active")
        .filter(item => {
            if (t && t !== "all") {
                const matchTarget = item.targetLabel.toLowerCase().includes(t) || item.targetCode.toLowerCase() === t;
                if (!matchTarget) return false;
            }
            if (!q) return true;
            return [item.id, item.title, item.message, item.targetLabel, item.targetCode].join(" ").toLowerCase().includes(q);
        })
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

function resolveTarget(targetInput) {
    const clean = String(targetInput ?? "").trim();
    if (!clean || clean.toLowerCase() === "campus-wide" || clean.toLowerCase() === "campus") {
        return { targetScope: "campus", targetLabel: "Campus-wide", targetCode: "" };
    }
    const loc = findRegisteredLocation(clean);
    if (loc) {
        return { targetScope: "location", targetLabel: loc.label, targetCode: loc.code };
    }
    const { zones } = noticeTargetDirectory();
    const matchedZone = zones.find(z => z.toLowerCase() === clean.toLowerCase());
    if (matchedZone) {
        return { targetScope: "building", targetLabel: matchedZone, targetCode: "" };
    }
    return { targetScope: "building", targetLabel: clean.slice(0, 100), targetCode: "" };
}

function validateNoticeFields({ title, message, expiresAt, fromIntelligence, approved }) {
    const cleanTitle = String(title ?? "").trim();
    const cleanMessage = String(message ?? "").trim();
    if (!cleanTitle || cleanTitle.length > 120) {
        throw new Error("Enter a concise notice title (1 to 120 characters).");
    }
    if (!cleanMessage || cleanMessage.length > 1500) {
        throw new Error("Enter the notice message (1 to 1500 characters).");
    }
    if (fromIntelligence && approved !== true) {
        throw new Error("Manual staff approval is required before publishing a notice drafted from intelligence findings.");
    }
    let normalizedExpiresAt = "";
    if (expiresAt) {
        const parsed = Date.parse(expiresAt);
        if (Number.isNaN(parsed)) throw new Error("Choose a valid expiry date and time.");
        normalizedExpiresAt = new Date(parsed).toISOString();
    }
    return { cleanTitle, cleanMessage, normalizedExpiresAt };
}

export function createNotice(input, actor) {
    if (actor?.role !== "Staff") throw new Error("Only helpdesk staff can publish campus notices.");
    const state = readNoticeStorageState();
    if (!state.writable) throw new Error(state.error);

    const { cleanTitle, cleanMessage, normalizedExpiresAt } = validateNoticeFields(input ?? {});
    const targetInfo = resolveTarget(input?.target);
    const nowIso = new Date().toISOString();
    const id = "NTC-" + crypto.randomUUID().slice(0, 8).toUpperCase();

    const record = {
        id,
        title: cleanTitle,
        message: cleanMessage,
        ...targetInfo,
        status: normalizedExpiresAt && Date.parse(normalizedExpiresAt) <= Date.now() ? "expired" : "active",
        sourceFindingId: String(input?.sourceFindingId ?? "").trim(),
        fromIntelligence: Boolean(input?.fromIntelligence),
        publishedAt: nowIso,
        updatedAt: nowIso,
        expiresAt: normalizedExpiresAt,
    };

    persistNotices([record, ...state.notices]);
    return record;
}

export function updateNotice(id, changes, actor) {
    if (actor?.role !== "Staff") throw new Error("Only helpdesk staff can edit campus notices.");
    const state = readNoticeStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.notices.findIndex(n => n.id === id);
    if (idx < 0) throw new Error("Notice could not be found.");

    const existing = state.notices[idx];
    const { cleanTitle, cleanMessage, normalizedExpiresAt } = validateNoticeFields({
        title: changes?.title ?? existing.title,
        message: changes?.message ?? existing.message,
        expiresAt: changes?.expiresAt !== undefined ? changes.expiresAt : existing.expiresAt,
        fromIntelligence: existing.fromIntelligence,
        approved: true,
    });
    const targetInfo = changes?.target !== undefined
        ? resolveTarget(changes.target)
        : { targetScope: existing.targetScope, targetLabel: existing.targetLabel, targetCode: existing.targetCode };
    const nextStatus = ["active", "expired"].includes(changes?.status) ? changes.status : existing.status;

    const updated = {
        ...existing,
        title: cleanTitle,
        message: cleanMessage,
        ...targetInfo,
        status: nextStatus,
        expiresAt: normalizedExpiresAt,
        updatedAt: new Date().toISOString(),
    };

    const next = [...state.notices];
    next[idx] = updated;
    persistNotices(next);
    return updated;
}

export function expireNotice(id, actor) {
    return updateNotice(id, { status: "expired" }, actor);
}

/**
 * Convert an intelligence finding (correlated incident, ripple cluster, or Pulse finding)
 * into a pre-filled editable notice draft. Staff must manually review & check approval before publishing.
 */
export function buildNoticeDraftFromFinding(finding) {
    if (!finding || typeof finding !== "object") {
        return {
            title: "",
            message: "",
            target: "Campus-wide",
            sourceFindingId: "",
            fromIntelligence: true,
            approved: false,
        };
    }

    const locations = finding.distinctLocations?.length
        ? finding.distinctLocations.join(", ")
        : (finding.zones?.length ? finding.zones.join(", ") : (finding.locationLabel || finding.location || finding.zone || "Campus-wide"));
    const primaryTarget = finding.distinctLocations?.length === 1
        ? finding.distinctLocations[0]
        : (finding.zones?.[0] || finding.locationLabel || finding.location || finding.zone || "Campus-wide");

    const sourceId = String(finding.incidentId || finding.label || finding.subDomain || "INTEL").trim();
    const subjectLabel = finding.title || finding.symptomLabel || finding.label || "Service advisory";

    let summaryBody;
    if (finding.recommendations?.[0]) {
        const recText = typeof finding.recommendations[0] === "string"
            ? finding.recommendations[0]
            : finding.recommendations[0].text;
        summaryBody = `Campus teams are checking reported ${String(finding.subDomain || finding.category || "campus service").replace(/_/g, " ")} issues affecting ${locations}. Next step under review: ${recText}`;
    } else if (finding.recommendedCheck) {
        summaryBody = `Helpdesk teams are investigating multiple reports regarding ${finding.symptomLabel || "campus services"} (${locations}). Suggested inspection in progress: ${finding.recommendedCheck}`;
    } else if (finding.suggestion) {
        summaryBody = `Planned maintenance check regarding ${finding.locationLabel || finding.location || "campus facilities"}: ${finding.suggestion}`;
    } else {
        summaryBody = `Helpdesk staff are reviewing reported campus issues affecting ${locations}. Updates will follow once confirmed.`;
    }

    return {
        title: `Advisory: ${String(subjectLabel).slice(0, 96)}`,
        message: `${summaryBody} Please confirm updates with official helpdesk notices.`,
        target: primaryTarget,
        sourceFindingId: sourceId,
        fromIntelligence: true,
        approved: false,
    };
}

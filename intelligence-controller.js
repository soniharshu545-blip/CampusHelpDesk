import { allRequests, readStorageState } from "./store.js";
import { detectRippleEffects } from "./ripple.js";
import { analyzeCampusPulse } from "./campus-pulse.js";
import { detectSilentCrises } from "./silent-crisis.js";
import { recommendResolution } from "./smart-resolution.js";
import { analyzeCampusIntelligence } from "./campus-intelligence.js";

const MS_PER_HOUR = 60 * 60 * 1000;
const MAX_RESOLUTION_BATCH = 20;

function isPlainRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sanitizeTicketList(rawList) {
    if (!Array.isArray(rawList)) {
        return { valid: [], malformedCount: rawList == null ? 0 : 1 };
    }
    const valid = [];
    let malformedCount = 0;

    for (const item of rawList) {
        if (!isPlainRecord(item)) {
            malformedCount++;
            continue;
        }
        const id = typeof item.id === "string" ? item.id.trim() : "";
        const subject = typeof item.subject === "string" ? item.subject.trim() : "";
        const text = typeof item.text === "string" ? item.text.trim() : "";
        if (!id || (!subject && !text)) {
            malformedCount++;
            continue;
        }
        const review = isPlainRecord(item.review) ? item.review : {};
        valid.push({
            ...item,
            id,
            subject,
            location: typeof item.location === "string" ? item.location.trim() : "",
            text,
            sender: typeof item.sender === "string" ? item.sender : "",
            studentId: typeof item.studentId === "string" ? item.studentId : "",
            receivedAt: typeof item.receivedAt === "string" ? item.receivedAt : "",
            review: {
                category: typeof review.category === "string" ? review.category : "",
                priority: typeof review.priority === "string" ? review.priority : "",
                team: typeof review.team === "string" ? review.team : "",
                handoff: typeof review.handoff === "string" ? review.handoff : "",
                status: typeof review.status === "string" && review.status ? review.status : "new",
                updates: Array.isArray(review.updates) ? review.updates : [],
            },
        });
    }

    return { valid, malformedCount };
}

function loadStoreTickets(seed, explicitRequests) {
    const storageState = readStorageState();
    if (explicitRequests !== null && explicitRequests !== undefined) {
        const sanitized = sanitizeTicketList(explicitRequests);
        return {
            tickets: sanitized.valid,
            malformedCount: sanitized.malformedCount,
            storageState,
        };
    }

    const cleanSeed = Array.isArray(seed)
        ? seed.filter(item => isPlainRecord(item))
        : [];
    const malformedSeedCount = Array.isArray(seed) ? (seed.length - cleanSeed.length) : (seed == null ? 0 : 1);
    const merged = allRequests(cleanSeed);
    const sanitized = sanitizeTicketList(merged);
    return {
        tickets: sanitized.valid,
        malformedCount: malformedSeedCount + sanitized.malformedCount,
        storageState,
    };
}

/**
 * Resolve a safe deterministic reference clock for time-sensitive modules.
 * Prevents future-dated demo seed timestamps (e.g. 2027-01-12) from artificially
 * aging brand-new live student complaints, while still evaluating pure demo-seed
 * timelines coherently before any live complaint exists.
 */
export function resolveControllerReferenceTime(requests, explicitNow = null) {
    const wallNowMs = Date.now();
    if (explicitNow !== undefined && explicitNow !== null && explicitNow !== "") {
        const parsed = typeof explicitNow === "number" ? explicitNow : Date.parse(explicitNow);
        if (!Number.isNaN(parsed)) {
            return {
                referenceMs: parsed,
                referenceIso: new Date(parsed).toISOString(),
                timelineMode: "explicit",
                futureRecordCount: 0,
                liveRecordCount: 0,
                warning: "",
            };
        }
    }

    let minMs = Infinity;
    let maxMs = -Infinity;
    let futureRecordCount = 0;
    let liveRecordCount = 0;

    if (Array.isArray(requests)) {
        for (const req of requests) {
            const rMs = Date.parse(req?.receivedAt ?? "");
            if (!Number.isNaN(rMs)) {
                if (rMs < minMs) minMs = rMs;
                if (rMs > maxMs) maxMs = rMs;
                if (rMs > wallNowMs + MS_PER_HOUR) futureRecordCount++;
                else liveRecordCount++;
            }
            const updates = Array.isArray(req?.review?.updates) ? req.review.updates : [];
            for (const upd of updates) {
                const uMs = Date.parse(upd?.at ?? "");
                if (!Number.isNaN(uMs)) {
                    if (uMs < minMs) minMs = uMs;
                    if (uMs > maxMs) maxMs = uMs;
                }
            }
        }
    }

    if (futureRecordCount > 0 && liveRecordCount === 0 && Number.isFinite(maxMs)) {
        return {
            referenceMs: maxMs,
            referenceIso: new Date(maxMs).toISOString(),
            timelineMode: "demo-seed-timeline",
            futureRecordCount,
            liveRecordCount,
            warning: `All ${futureRecordCount} timed record(s) carry demo dates ahead of system clock; evaluating against latest dataset timestamp.`,
        };
    }

    if (futureRecordCount > 0 && liveRecordCount > 0) {
        return {
            referenceMs: wallNowMs,
            referenceIso: new Date(wallNowMs).toISOString(),
            timelineMode: "mixed-live-and-future-seed",
            futureRecordCount,
            liveRecordCount,
            warning: `${futureRecordCount} demo seed record(s) carry timestamps ahead of current clock; live submissions are anchored to current time to prevent false aging.`,
        };
    }

    return {
        referenceMs: wallNowMs,
        referenceIso: new Date(wallNowMs).toISOString(),
        timelineMode: "wall-clock",
        futureRecordCount,
        liveRecordCount,
        warning: "",
    };
}

function hasDocumentedResolvedEvidence(tickets) {
    for (const t of tickets) {
        if (String(t?.review?.status ?? "").toLowerCase() !== "resolved") continue;
        const hasHandoff = Boolean(String(t?.review?.handoff ?? "").trim());
        const updates = Array.isArray(t?.review?.updates) ? t.review.updates : [];
        const hasUpdateText = updates.some(u => Boolean(String(u?.text ?? "").trim()));
        if (hasHandoff || hasUpdateText) return true;
    }
    return false;
}

function selectResolutionCandidateIds(tickets, { targetTicketId, rippleIncidents, silentCrises, campusPulse }) {
    const activeById = new Map();
    for (const t of tickets) {
        if (String(t.review?.status ?? "new").toLowerCase() !== "resolved") {
            activeById.set(t.id, t);
        }
    }
    const orderedIds = [];
    const pushIfActive = id => {
        if (id && activeById.has(id) && !orderedIds.includes(id)) {
            orderedIds.push(id);
        }
    };

    pushIfActive(targetTicketId);
    for (const alert of silentCrises?.alerts ?? []) pushIfActive(alert.ticketId);
    for (const inc of rippleIncidents ?? []) {
        for (const tid of inc.ticketIds ?? []) {
            pushIfActive(tid);
            break;
        }
    }
    for (const rec of campusPulse?.recurringProblems ?? []) {
        for (const tid of rec.ticketIds ?? []) pushIfActive(tid);
    }
    for (const hot of campusPulse?.hotspots ?? []) {
        for (const tid of hot.ticketIds ?? []) pushIfActive(tid);
    }
    for (const ris of campusPulse?.risingIssues ?? []) {
        for (const tid of ris.ticketIds ?? []) pushIfActive(tid);
    }

    return orderedIds.slice(0, MAX_RESOLUTION_BATCH);
}

function unauthorizedResult(storageState = null) {
    return {
        authorized: false,
        status: "unauthorized",
        verified: false,
        advisoryOnly: true,
        generatedAt: new Date().toISOString(),
        referenceTime: null,
        timelineMode: null,
        storageState,
        cacheHit: false,
        summary: {
            totalTicketsAnalyzed: 0,
            activeTicketCount: 0,
            historicalResolvedCount: 0,
            correlatedIncidentCount: 0,
            uniqueActiveTicketCount: 0,
            rippleCount: 0,
            silentCrisisCount: 0,
            recurringCount: 0,
            hotspotCount: 0,
            risingCount: 0,
            maintenanceSuggestionCount: 0,
            resolutionHintsCount: 0,
            contributingModules: [],
        },
        correlatedIntelligence: null,
        modules: {
            ripple: [],
            campusPulse: null,
            silentCrisis: null,
            smartResolution: {
                targetTicketId: null,
                availableOpenTicketIds: [],
                byTicketId: {},
                activeRecommendation: null,
            },
        },
        historicalSeparation: {
            activeTicketIds: [],
            historicalTicketIds: [],
            overlapRemovedCount: 0,
        },
        dataQuality: {
            missingTimestampCount: 0,
            missingLocationCount: 0,
            malformedRecordCount: 0,
            sufficientForRecurrence: false,
            sufficientForTrends: false,
            sufficientForHotspots: false,
            storageStatus: storageState?.status ?? "unknown",
            warnings: [],
        },
        reason: "Campus Intelligence is restricted to helpdesk staff.",
    };
}

/**
 * Execute the full five-module intelligence pipeline once in deterministic order,
 * avoiding duplicate work and keeping active tickets separated from historical ones.
 */
export function runCampusIntelligence({
    seed = [],
    requests = null,
    actor = null,
    targetTicketId = null,
    options = {},
} = {}) {
    if (actor?.role !== "Staff") {
        return unauthorizedResult();
    }

    const { tickets, malformedCount, storageState } = loadStoreTickets(seed, requests);
    const timeInfo = resolveControllerReferenceTime(tickets, options.now);

    const activeTicketMap = new Map();
    const resolvedIdSet = new Set();
    for (const t of tickets) {
        if (String(t.review?.status ?? "new").toLowerCase() === "resolved") {
            resolvedIdSet.add(t.id);
        } else {
            activeTicketMap.set(t.id, t);
        }
    }

    // Stage 1: Compute Ripple Effect, Campus Pulse, and Silent Crisis once each.
    const rippleIncidents = detectRippleEffects(tickets, options.rippleOptions ?? {});
    const campusPulse = analyzeCampusPulse(tickets, {
        referenceDate: timeInfo.referenceIso,
        ...(options.pulseOptions ?? {}),
    });
    const silentCrises = detectSilentCrises(tickets, {
        now: timeInfo.referenceIso,
        ...(options.crisisOptions ?? {}),
    });

    // Stage 2: Compute Smart Resolution once per selected/priority active candidate when resolved history exists.
    const resolutionById = {};
    const evidenceAvailable = hasDocumentedResolvedEvidence(tickets);
    if (evidenceAvailable) {
        const candidateIds = selectResolutionCandidateIds(tickets, {
            targetTicketId,
            rippleIncidents,
            silentCrises,
            campusPulse,
        });
        for (const tid of candidateIds) {
            const ticketObj = activeTicketMap.get(tid);
            if (!ticketObj || Object.hasOwn(resolutionById, tid)) continue;
            resolutionById[tid] = recommendResolution(ticketObj, tickets);
        }
    } else if (targetTicketId && activeTicketMap.has(targetTicketId)) {
        resolutionById[targetTicketId] = recommendResolution(activeTicketMap.get(targetTicketId), tickets);
    }

    // Stage 3: Correlate upstream outputs via Campus Incident Intelligence without recomputing Stage 1 modules.
    const correlatedIntelligence = analyzeCampusIntelligence(tickets, {
        now: timeInfo.referenceIso,
        moduleOutputs: {
            rippleIncidents,
            campusPulse,
            silentCrises,
            resolutionHints: resolutionById,
        },
    });

    // Enforce strict separation between active and historical resolved ticket IDs.
    const activeSet = new Set();
    const historicalSet = new Set(resolvedIdSet);
    let overlapRemovedCount = 0;

    const recordActive = id => {
        if (!id) return;
        const key = String(id);
        if (historicalSet.has(key)) {
            overlapRemovedCount++;
            return;
        }
        activeSet.add(key);
    };
    const recordHistorical = id => {
        if (!id) return;
        historicalSet.add(String(id));
    };

    for (const inc of correlatedIntelligence.incidents ?? []) {
        for (const tid of inc.historicalTicketIds ?? []) recordHistorical(tid);
        for (const tid of inc.activeTicketIds ?? []) recordActive(tid);
    }
    for (const inc of rippleIncidents) {
        for (const tid of inc.ticketIds ?? []) recordActive(tid);
    }
    for (const alert of silentCrises.alerts ?? []) {
        recordActive(alert.ticketId);
        for (const relId of alert.relatedTicketIds ?? []) recordActive(relId);
        for (const priorId of alert.priorResolvedTicketIds ?? []) recordHistorical(priorId);
    }
    for (const hint of Object.values(resolutionById)) {
        for (const ev of hint?.documentedEvidence ?? []) {
            if (ev?.ticketId) recordHistorical(ev.ticketId);
        }
    }

    const warningSet = new Set();
    for (const w of campusPulse?.dataQuality?.warnings ?? []) warningSet.add(w);
    for (const w of silentCrises?.dataQuality?.warnings ?? []) warningSet.add(w);
    if (timeInfo.warning) warningSet.add(timeInfo.warning);
    if (malformedCount > 0) {
        warningSet.add(`${malformedCount} malformed or incomplete record(s) were safely excluded.`);
    }
    if (storageState?.error) {
        warningSet.add(storageState.error);
    }

    const resolvedTargetId = targetTicketId && activeTicketMap.has(targetTicketId) ? targetTicketId : null;
    const resolutionHintsCount = Object.values(resolutionById).filter(h => h?.hasRecommendation).length;

    return {
        authorized: true,
        status: correlatedIntelligence.status,
        verified: false,
        advisoryOnly: true,
        generatedAt: new Date().toISOString(),
        referenceTime: timeInfo.referenceIso,
        timelineMode: timeInfo.timelineMode,
        storageState,
        cacheHit: false,
        summary: {
            totalTicketsAnalyzed: tickets.length,
            activeTicketCount: activeTicketMap.size,
            historicalResolvedCount: resolvedIdSet.size,
            correlatedIncidentCount: correlatedIntelligence.summary.correlatedIncidentCount,
            uniqueActiveTicketCount: correlatedIntelligence.summary.uniqueActiveTicketCount,
            rippleCount: rippleIncidents.length,
            silentCrisisCount: silentCrises.alerts.length,
            recurringCount: campusPulse.summary.recurringCount,
            hotspotCount: campusPulse.summary.hotspotCount,
            risingCount: campusPulse.summary.risingCount,
            maintenanceSuggestionCount: campusPulse.summary.suggestionCount,
            resolutionHintsCount,
            contributingModules: correlatedIntelligence.summary.contributingModules,
        },
        correlatedIntelligence,
        modules: {
            ripple: rippleIncidents,
            campusPulse,
            silentCrisis: silentCrises,
            smartResolution: {
                targetTicketId: resolvedTargetId,
                availableOpenTicketIds: [...activeTicketMap.keys()],
                byTicketId: resolutionById,
                activeRecommendation: resolvedTargetId ? (resolutionById[resolvedTargetId] ?? null) : null,
            },
        },
        historicalSeparation: {
            activeTicketIds: [...activeSet],
            historicalTicketIds: [...historicalSet],
            overlapRemovedCount,
        },
        dataQuality: {
            missingTimestampCount: Math.max(
                campusPulse?.dataQuality?.missingTimestampCount ?? 0,
                silentCrises?.dataQuality?.missingTimestampCount ?? 0,
            ),
            missingLocationCount: campusPulse?.dataQuality?.missingLocationCount ?? 0,
            malformedRecordCount: malformedCount,
            sufficientForRecurrence: Boolean(campusPulse?.dataQuality?.sufficientForRecurrence),
            sufficientForTrends: Boolean(campusPulse?.dataQuality?.sufficientForTrends),
            sufficientForHotspots: Boolean(campusPulse?.dataQuality?.sufficientForHotspots),
            storageStatus: storageState?.status ?? "unknown",
            warnings: [...warningSet],
        },
        reason: correlatedIntelligence.reason,
    };
}

function buildTicketFingerprint(tickets, storageState, targetTicketId, actor, nowOpt) {
    const ticketParts = tickets.map(t => {
        const rev = t.review ?? {};
        const updCount = Array.isArray(rev.updates) ? rev.updates.length : 0;
        const lastUpdAt = updCount > 0 ? (rev.updates[updCount - 1]?.at ?? "") : "";
        return `${t.id}:${rev.status}:${rev.category}:${rev.priority}:${rev.team}:${rev.handoff?.length ?? 0}:${updCount}:${lastUpdAt}`;
    });
    return JSON.stringify([
        actor?.id ?? "",
        actor?.role ?? "",
        targetTicketId ?? "",
        nowOpt ?? "",
        storageState?.status ?? "",
        ticketParts,
    ]);
}

/**
 * Stateful, lazy, staff-only controller for the Helpdesk workspace.
 * Avoids redundant multi-module passes unless underlying store data changes.
 */
export function createIntelligenceController({ getSeed = () => [], getActor = () => null } = {}) {
    let lastFingerprint = null;
    let lastResult = null;
    const perTicketResolutionCache = new Map();

    function clear() {
        lastFingerprint = null;
        lastResult = null;
        perTicketResolutionCache.clear();
    }

    function invalidate() {
        lastFingerprint = null;
        perTicketResolutionCache.clear();
    }

    function evaluate({ targetTicketId = null, requests = null, options = {} } = {}) {
        const actor = getActor();
        if (actor?.role !== "Staff") {
            clear();
            return unauthorizedResult();
        }

        const seed = getSeed();
        const { tickets, storageState } = loadStoreTickets(seed, requests);
        const fingerprint = buildTicketFingerprint(tickets, storageState, targetTicketId, actor, options.now ?? null);

        if (lastFingerprint === fingerprint && lastResult) {
            return { ...lastResult, cacheHit: true };
        }

        const fresh = runCampusIntelligence({ seed, requests, actor, targetTicketId, options });
        lastFingerprint = fingerprint;
        lastResult = fresh;
        return fresh;
    }

    function getResolutionForTicket(ticketId, { requests = null } = {}) {
        const actor = getActor();
        if (actor?.role !== "Staff") {
            return { authorized: false, hasRecommendation: false, confidenceLevel: "insufficient", reason: "Staff access required." };
        }
        if (!ticketId) {
            return { authorized: true, hasRecommendation: false, confidenceLevel: "insufficient", reason: "No ticket selected." };
        }

        const seed = getSeed();
        const { tickets, storageState } = loadStoreTickets(seed, requests);
        const fingerprint = buildTicketFingerprint(tickets, storageState, ticketId, actor, null);
        if (perTicketResolutionCache.has(fingerprint)) {
            return { ...perTicketResolutionCache.get(fingerprint), cacheHit: true };
        }

        const target = tickets.find(t => t.id === ticketId);
        if (!target) {
            return { authorized: true, hasRecommendation: false, confidenceLevel: "insufficient", reason: "Ticket not found." };
        }
        const hint = recommendResolution(target, tickets);
        const result = { authorized: true, cacheHit: false, ...hint };
        perTicketResolutionCache.set(fingerprint, result);
        return result;
    }

    function getState() {
        return {
            hasCachedSnapshot: Boolean(lastResult),
            authorized: getActor()?.role === "Staff",
            lastStatus: lastResult?.status ?? null,
        };
    }

    return { evaluate, getResolutionForTicket, invalidate, clear, getState };
}

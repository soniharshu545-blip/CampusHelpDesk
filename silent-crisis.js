import { categoryFor, priorityFor } from "./rules.js";

const MS_PER_HOUR = 60 * 60 * 1000;

const EMERGENCY_HAZARD_PATTERNS = [
    /\b(?:fire\s+alarm|caught\s+fire|on\s+fire|fire\s+in\b|fire\s+broke\s+out|aag\s+lag)\b/,
    /\b(?:smell\s+(?:something\s+)?burnt|burning\s+smell|wires?\s+burning|burning\s+wires?)\b/,
    /\b(?:sparking|short[\s-]?circuit|electric\s+shock)\b/,
    /\bsmoke\s+(?:is\s+)?(?:coming|pouring|rising)\s+from\b/,
    /\b(?:socket|switchboard|panel|wire|wiring|equipment|charger|appliance)\b[^.!?\n]*\b(?:is\s+smoking|was\s+smoking|smoke)\b/,
    /\bsmell(?:ing)?\s+smoke\b/,
    /\b(?:vomiting|ulti|behosh|unconscious|fainted|fainting|bleeding|seizure|food\s+poisoning|ambulance|medical\s+emergency)\b/,
    /\b(?:getting|fell|falling|feeling)\s+sick\b[^.!?\n]*\b(?:mess|food|khana|water|paani|hostel|students|log)\b/,
    /\b(?:tabiyat\s+(?:zyada\s+)?kharab|serious(?:ly)?\s+(?:ill|sick)|hospitali[sz]ed|rushed\s+to\s+hospital)\b/,
    /\b(?:trapped\s+(?:in|inside)|(?:lift|elevator)\b[^.!?\n]*\b(?:trapped|stuck|phans\w*)|(?:trapped|stuck|phans\w*)\b[^.!?\n]*\b(?:lift|elevator))\b/,
];

const IGNORED_HOSTEL_PREFIXES = new Set([
    "the", "my", "our", "in", "at", "from", "this", "that", "a", "an", "hostel", "all",
]);

const ZONE_PATTERNS = [
    { key: "library", label: "Library", pattern: /\blibrary\b/i },
    { key: "computer_lab", label: "Computer Lab", pattern: /\bcomputer\s+lab(?:oratory)?\b/i },
    { key: "chemistry_lab", label: "Chemistry Lab", pattern: /\bchemistry\s+lab(?:oratory)?\b/i },
    { key: "electronics_lab", label: "Electronics Lab", pattern: /\belectronics\s+lab(?:oratory)?\b/i },
    { key: "physics_lab", label: "Physics Lab", pattern: /\bphysics\s+lab(?:oratory)?\b/i },
    { key: "common_room", label: "Common Room", pattern: /\bcommon\s+room\b/i },
    { key: "student_office", label: "Student Office", pattern: /\bstudent\s+office\b/i },
    { key: "mess", label: "Mess & Canteen", pattern: /\b(?:mess|canteen)\b/i },
    { key: "classroom", label: "Classrooms", pattern: /\bclassroom\b/i },
];

const TEAM_LABEL_FOR_CATEGORY = {
    network: "Network Services",
    residence: "Facilities & Hostel",
    accounts: "Accounts Office",
    student: "Student Services",
    lab: "Lab Support",
    exams: "Exam Cell",
};

function titleCase(word) {
    return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : "";
}

function classifyIssueSignature(lower, category) {
    if (/\b(?:fire|burnt|burning|aag)\b/.test(lower)) return "fire_hazard";
    if (/\b(?:sparking|smoke|smoking|short[\s-]?circuit|switchboard|socket)\b/.test(lower)) return "electrical_hazard";
    if (/\b(?:trapped|stuck|phans\w*)\b/.test(lower) && /\b(?:lift|elevator)\b/.test(lower)) return "lift_entrapment";
    if (/\b(?:vomiting|ulti|food\s+poisoning|sick|tabiyat|behosh|fainted)\b/.test(lower)) return "medical_illness";
    if (/\b(?:water(?:\s+supply)?|paani|water\s+cooler|cooler|tap|leak\w*|plumbing)\b/.test(lower)) return "water_plumbing";
    if (category === "network" || /\b(?:wi-?fi|internet|network|broadband|ethernet|router|lan)\b/.test(lower)) {
        return /\b(?:verification\s+code|2fa|guest|sponsor|login)\b/.test(lower) ? "wifi_auth" : "wifi_outage";
    }
    if (category === "accounts" || /\b(?:portal|account|fee|fees|receipt|scholarship)\b/.test(lower)) {
        return /\b(?:portal|account|locked|login)\b/.test(lower) ? "portal_access" : "fee_receipt";
    }
    if (category === "exams" || /\b(?:exam|hall\s+ticket|admit\s+card|timetable)\b/.test(lower)) {
        return /\b(?:hall\s+ticket|admit\s+card)\b/.test(lower) ? "hall_ticket" : "exam_schedule";
    }
    if (category === "student" || /\b(?:id\s+card|bus\s+pass|bonafide|student\s+office)\b/.test(lower)) {
        return /\b(?:printer|ribbon)\b/.test(lower) ? "id_card_printer" : "student_service";
    }
    if (category === "lab" || /\b(?:lab|laboratory|workstation)\b/.test(lower)) return "lab_issue";
    return category === "other" ? "general" : category;
}

function extractLocation(location, subject, text) {
    const source = [location, text, subject].filter(Boolean).join(" ").trim();
    if (!source) return { locationKey: null, locationLabel: "", roomKey: null, isGenericHostel: false };

    let zoneKey = null;
    let zoneLabel = "";
    let isGenericHostel = false;

    const hostelMatch = source.match(/\b(?:([a-z]+)\s+)?hostel\b/i);
    if (hostelMatch) {
        const prefix = hostelMatch[1]?.toLowerCase();
        if (prefix && !IGNORED_HOSTEL_PREFIXES.has(prefix)) {
            zoneKey = `${prefix}_hostel`;
            zoneLabel = `${titleCase(prefix)} Hostel`;
        } else {
            zoneKey = "hostel";
            zoneLabel = "Hostel";
            isGenericHostel = true;
        }
    }

    if (!zoneKey) {
        for (const item of ZONE_PATTERNS) {
            if (item.pattern.test(source)) {
                zoneKey = item.key;
                zoneLabel = item.label;
                break;
            }
        }
    }

    let roomKey = null;
    let roomLabel = "";
    const roomMatch = source.match(/\b(?:room|lab(?:oratory)?)[-:\s]+([a-z]?\d{2,4}[a-z]?)\b/i);
    if (roomMatch) {
        const prefix = /\blab/i.test(roomMatch[0]) ? "lab" : "room";
        const code = roomMatch[1].toLowerCase();
        roomKey = `${prefix}_${code}`;
        roomLabel = `${titleCase(prefix)} ${code.toUpperCase()}`;
    } else {
        const alphaCode = source.match(/\b([a-z]\d{3}[a-z]?)\b/i);
        if (alphaCode) {
            const code = alphaCode[1].toLowerCase();
            roomKey = `room_${code}`;
            roomLabel = `Room ${code.toUpperCase()}`;
        } else {
            const deskMatch = source.match(/\bdesk\s*(\d+)\b/i);
            if (deskMatch) {
                roomKey = `desk_${deskMatch[1]}`;
                roomLabel = `Desk ${deskMatch[1]}`;
            }
        }
    }

    if (!zoneKey && !roomKey) return { locationKey: null, locationLabel: "", roomKey: null, isGenericHostel: false };
    if (!zoneKey && roomKey) {
        return {
            locationKey: roomKey,
            locationLabel: roomLabel,
            roomKey,
            isGenericHostel: false,
        };
    }
    if (zoneKey && roomKey) {
        return {
            locationKey: `${zoneKey}:${roomKey}`,
            locationLabel: `${zoneLabel} ${roomLabel}`,
            roomKey,
            isGenericHostel,
        };
    }
    return { locationKey: zoneKey, locationLabel: zoneLabel, roomKey: null, isGenericHostel };
}

function isEmergencyHazardText(lower) {
    return EMERGENCY_HAZARD_PATTERNS.some(pattern => pattern.test(lower));
}

function resolveReferenceTime(requests, explicitNow) {
    if (explicitNow !== undefined && explicitNow !== null) {
        const parsed = typeof explicitNow === "number" ? explicitNow : Date.parse(explicitNow);
        if (!Number.isNaN(parsed)) return parsed;
    }
    let maxMs = -Infinity;
    for (const req of requests) {
        if (!req || typeof req !== "object") continue;
        const rMs = Date.parse(req.receivedAt ?? "");
        if (!Number.isNaN(rMs) && rMs > maxMs) maxMs = rMs;
        const updates = Array.isArray(req.review?.updates) ? req.review.updates : [];
        for (const u of updates) {
            const uMs = Date.parse(u?.at ?? "");
            if (!Number.isNaN(uMs) && uMs > maxMs) maxMs = uMs;
        }
    }
    return Number.isFinite(maxMs) ? maxMs : null;
}

/**
 * Compute privacy-safe lifecycle and severity metrics for a single ticket.
 */
export function computeTicketMetrics(ticket, referenceMs = null) {
    if (!ticket || typeof ticket !== "object") return null;

    const subject = typeof ticket.subject === "string" ? ticket.subject.trim() : "";
    const location = typeof ticket.location === "string" ? ticket.location.trim() : "";
    const text = typeof ticket.text === "string" ? ticket.text.trim() : "";
    const combined = [subject, location, text].filter(Boolean).join(" ").trim();
    if (!combined && !ticket.id) return null;

    const status = String(ticket.review?.status ?? ticket.status ?? "new").toLowerCase();
    const validStatuses = new Set(["new", "assigned", "active", "waiting", "resolved"]);
    const normalizedStatus = validStatuses.has(status) ? status : "new";

    const reviewCategory = String(ticket.review?.category ?? "").toLowerCase();
    const effectiveCategory = reviewCategory || categoryFor(combined);

    const reviewPriority = String(ticket.review?.priority ?? "").toLowerCase();
    const inferredPriority = priorityFor(combined);
    const emergencyMismatch = inferredPriority === "high" && reviewPriority !== "high";
    const effectivePriority = (reviewPriority === "high" || inferredPriority === "high")
        ? "high"
        : (["medium", "low"].includes(reviewPriority) ? reviewPriority : inferredPriority);

    const lower = combined.toLowerCase();
    const isEmergencyHazard = inferredPriority === "high" && isEmergencyHazardText(lower);

    const receivedMsRaw = Date.parse(ticket.receivedAt ?? "");
    const hasValidTime = !Number.isNaN(receivedMsRaw);
    const receivedMs = hasValidTime ? receivedMsRaw : null;

    const updates = Array.isArray(ticket.review?.updates) ? ticket.review.updates : [];
    let latestUpdateMs = null;
    for (const upd of updates) {
        const uMs = Date.parse(upd?.at ?? "");
        if (!Number.isNaN(uMs) && (latestUpdateMs === null || uMs > latestUpdateMs)) {
            latestUpdateMs = uMs;
        }
    }

    let ageHours = null;
    let hoursSinceLastUpdate = null;
    if (hasValidTime && referenceMs !== null) {
        const lastActivityMs = latestUpdateMs !== null ? Math.max(receivedMs, latestUpdateMs) : receivedMs;
        ageHours = Math.max(0, Number(((referenceMs - receivedMs) / MS_PER_HOUR).toFixed(2)));
        hoursSinceLastUpdate = Math.max(0, Number(((referenceMs - lastActivityMs) / MS_PER_HOUR).toFixed(2)));
    }

    const loc = extractLocation(location, subject, text);
    const issueKey = classifyIssueSignature(lower, effectiveCategory);

    return {
        ticketId: String(ticket.id ?? ""),
        category: effectiveCategory,
        issueKey,
        status: normalizedStatus,
        team: String(ticket.review?.team ?? ""),
        reviewPriority,
        inferredPriority,
        effectivePriority,
        emergencyMismatch,
        isEmergencyHazard,
        hasValidTime,
        receivedMs,
        ageHours,
        hoursSinceLastUpdate,
        updateCount: updates.length,
        ...loc,
    };
}

function mergeGenericHostelKeys(metricsList) {
    const namedRoomMap = new Map();
    for (const m of metricsList) {
        if (!m.isGenericHostel && m.locationKey?.includes("_hostel:") && m.roomKey) {
            namedRoomMap.set(m.roomKey, { locationKey: m.locationKey, locationLabel: m.locationLabel });
        }
    }
    for (const m of metricsList) {
        if (m.isGenericHostel && m.roomKey && namedRoomMap.has(m.roomKey)) {
            const target = namedRoomMap.get(m.roomKey);
            m.locationKey = target.locationKey;
            m.locationLabel = target.locationLabel;
        }
    }
}

/**
 * Identify post-resolution bounce-backs and concurrent unresolved duplicates per ticket.
 */
export function buildRepeatContext(metricsList) {
    const bySignature = new Map();
    for (const m of metricsList) {
        const canMatch = Boolean(m.locationKey) || m.issueKey === "portal_access" || m.issueKey === "hall_ticket";
        if (!canMatch) continue;
        const sig = `${m.locationKey ?? "central"}::${m.issueKey}`;
        if (!bySignature.has(sig)) bySignature.set(sig, []);
        bySignature.get(sig).push(m);
    }

    const contextMap = new Map();
    for (const group of bySignature.values()) {
        const resolvedItems = group.filter(m => m.status === "resolved");
        const activeItems = group.filter(m => m.status !== "resolved");

        activeItems.sort((a, b) => {
            if (a.receivedMs !== null && b.receivedMs !== null) return a.receivedMs - b.receivedMs;
            if (a.receivedMs !== null) return -1;
            if (b.receivedMs !== null) return 1;
            return a.ticketId.localeCompare(b.ticketId);
        });

        for (let i = 0; i < activeItems.length; i++) {
            const item = activeItems[i];
            const priorResolvedTicketIds = resolvedItems
                .filter(res => item.receivedMs === null || res.receivedMs === null || res.receivedMs <= item.receivedMs)
                .map(res => res.ticketId);

            const concurrentPeers = activeItems.filter(other => other.ticketId !== item.ticketId).map(other => other.ticketId);
            const isPrimaryInCluster = i === 0;
            contextMap.set(item.ticketId, {
                priorResolvedTicketIds,
                relatedTicketIds: concurrentPeers,
                relatedDuplicateCount: concurrentPeers.length,
                isDuplicateSecondary: !isPrimaryInCluster && Boolean(item.locationKey),
            });
        }
    }
    return contextMap;
}

function waitingGraceHours(priority) {
    if (priority === "high") return 48;
    if (priority === "medium") return 120;
    return 168;
}

function triageSlaHours(priority) {
    if (priority === "high") return 0.5;
    if (priority === "medium") return 12;
    return 48;
}

function activeStagnationHours(priority) {
    if (priority === "high") return 4;
    if (priority === "medium") return 24;
    return 72;
}

function assignedNoUpdateSlaHours(priority) {
    if (priority === "high") return 2;
    if (priority === "medium") return 18;
    return 72;
}

/**
 * Compute deterministic 0-100 neglect risk score, alert types, reasons, and recommended action.
 */
export function scoreNeglectRisk(metrics, repeatContext = {}) {
    if (!metrics || metrics.status === "resolved") return null;

    const {
        effectivePriority,
        isEmergencyHazard,
        emergencyMismatch,
        status,
        ageHours,
        hoursSinceLastUpdate,
        updateCount,
        category,
        locationLabel,
    } = metrics;

    const priorResolvedTicketIds = repeatContext.priorResolvedTicketIds ?? [];
    const relatedTicketIds = repeatContext.relatedTicketIds ?? [];
    const relatedDuplicateCount = repeatContext.relatedDuplicateCount ?? 0;

    // 1. Severity (0-35)
    let severity = 5;
    if (isEmergencyHazard) severity = 35;
    else if (effectivePriority === "high") severity = 30;
    else if (effectivePriority === "medium") severity = 15;

    // 2. Ticket Age (0-25)
    let age = 0;
    if (ageHours !== null) {
        if (effectivePriority === "high") {
            if (ageHours >= 12) age = 25;
            else if (ageHours >= 4) age = 18;
            else if (ageHours >= 1) age = 10;
            else if (ageHours >= 0.5) age = 6;
        } else if (effectivePriority === "medium") {
            if (ageHours >= 48) age = 25;
            else if (ageHours >= 24) age = 18;
            else if (ageHours >= 12) age = 10;
        } else {
            if (ageHours >= 120) age = 25;
            else if (ageHours >= 72) age = 16;
            else if (ageHours >= 48) age = 8;
        }
    }

    // 3. Time Since Last Update (0-20)
    let staleness = 0;
    const waitGrace = waitingGraceHours(effectivePriority);
    if (hoursSinceLastUpdate !== null) {
        if (status === "waiting") {
            staleness = hoursSinceLastUpdate >= waitGrace ? 10 : 0;
        } else if (effectivePriority === "high") {
            if (hoursSinceLastUpdate >= 8) staleness = 20;
            else if (hoursSinceLastUpdate >= 4) staleness = 15;
            else if (hoursSinceLastUpdate >= 2) staleness = 10;
            else if (hoursSinceLastUpdate >= 1) staleness = 5;
        } else if (effectivePriority === "medium") {
            if (hoursSinceLastUpdate >= 48) staleness = 20;
            else if (hoursSinceLastUpdate >= 24) staleness = 15;
            else if (hoursSinceLastUpdate >= 12) staleness = 8;
        } else {
            if (hoursSinceLastUpdate >= 96) staleness = 20;
            else if (hoursSinceLastUpdate >= 72) staleness = 14;
            else if (hoursSinceLastUpdate >= 48) staleness = 6;
        }
    }

    // 4. Status Stagnation Penalty (0-10)
    let statusPenalty = 0;
    const triageSla = triageSlaHours(effectivePriority);
    const activeSla = activeStagnationHours(effectivePriority);
    const assignedSla = assignedNoUpdateSlaHours(effectivePriority);

    if (hoursSinceLastUpdate !== null) {
        if (status === "new" && ageHours >= triageSla) statusPenalty = 10;
        else if (status === "assigned" && updateCount === 0 && hoursSinceLastUpdate >= assignedSla) statusPenalty = 7;
        else if ((status === "assigned" || status === "active") && hoursSinceLastUpdate >= activeSla) statusPenalty = 5;
        else if (status === "waiting" && hoursSinceLastUpdate >= waitGrace) statusPenalty = 3;
    }

    // 5. Repeat / Post-Resolution Factor (0-10)
    let repeatFactor = 0;
    if (priorResolvedTicketIds.length > 0) repeatFactor = 10;
    else if (relatedDuplicateCount >= 1) repeatFactor = 5;

    const neglectScore = Math.min(100, severity + age + staleness + statusPenalty + repeatFactor);
    const riskLevel = neglectScore >= 75
        ? "critical"
        : (neglectScore >= 55 ? "high" : (neglectScore >= 35 ? "moderate" : "low"));

    // Alert type triggers & human-readable reasons
    const alertTypes = [];
    const reasons = [];

    if (
        effectivePriority === "high"
        && status !== "waiting"
        && ((status === "new" && ageHours !== null && ageHours >= triageSla)
            || (ageHours !== null && ageHours >= 4)
            || (hoursSinceLastUpdate !== null && hoursSinceLastUpdate >= 4))
    ) {
        alertTypes.push("unresolved_crisis");
        reasons.push(
            `High-severity ${isEmergencyHazard ? "emergency" : "priority"} complaint remains unresolved in status "${status}" for ${ageHours}h.`,
        );
    }

    const assignedUnupdated = status === "assigned" && updateCount === 0 && hoursSinceLastUpdate !== null && hoursSinceLastUpdate >= assignedSla;
    if (emergencyMismatch || assignedUnupdated || (effectivePriority === "high" && relatedDuplicateCount >= 1)) {
        alertTypes.push("escalation_needed");
        if (emergencyMismatch) {
            reasons.push("Review priority is unset or lower than inferred high-severity indicators.");
        }
        if (assignedUnupdated) {
            reasons.push(`Assigned ${hoursSinceLastUpdate}h ago with no staff update sent yet.`);
        }
        if (effectivePriority === "high" && relatedDuplicateCount >= 1) {
            reasons.push(`Multiple unresolved reports (${relatedDuplicateCount + 1} total) indicate concurrent student impact.`);
        }
    }

    const isDormantWaiting = status === "waiting" && hoursSinceLastUpdate !== null && hoursSinceLastUpdate >= waitGrace;
    const isStalledActive = status !== "waiting" && hoursSinceLastUpdate !== null && (
        (status === "new" && ageHours >= triageSla)
        || ((status === "assigned" || status === "active") && hoursSinceLastUpdate >= activeSla)
    );
    if (isDormantWaiting || isStalledActive) {
        alertTypes.push("stagnation");
        if (isDormantWaiting) {
            reasons.push(`Dormant in "Waiting on student" for ${hoursSinceLastUpdate}h without follow-up.`);
        } else {
            reasons.push(`No staff update or progress recorded for ${hoursSinceLastUpdate}h (status: ${status}).`);
        }
    }

    if (priorResolvedTicketIds.length > 0) {
        alertTypes.push("repeated_failure");
        const locNote = locationLabel ? ` at ${locationLabel}` : "";
        reasons.push(`Similar issue${locNote} returned after prior resolved ticket(s): ${priorResolvedTicketIds.join(", ")}.`);
    }

    if (!metrics.hasValidTime) {
        reasons.push("Missing or invalid timestamp — age and staleness were not scored.");
    }

    if (neglectScore < 35 && alertTypes.length === 0) return null;

    const teamName = TEAM_LABEL_FOR_CATEGORY[category] ?? "responsible campus team";
    let recommendedAction;
    if (alertTypes.includes("unresolved_crisis")) {
        recommendedAction = `Escalate immediately to ${teamName}, verify safety/resolution status, and send a student update.`;
    } else if (alertTypes.includes("repeated_failure")) {
        recommendedAction = `Review prior resolved ticket (${priorResolvedTicketIds[0]}) with ${teamName} to verify why the issue recurred before closing again.`;
    } else if (isDormantWaiting) {
        recommendedAction = "Check whether the student replied through another channel or send a polite follow-up before closing.";
    } else {
        recommendedAction = `Review ticket triage with ${teamName} and post a status update to resolve stagnation.`;
    }

    return {
        ticketId: metrics.ticketId,
        category,
        effectivePriority,
        status,
        location: locationLabel,
        ageHours,
        hoursSinceLastUpdate,
        updateCount,
        neglectScore,
        riskLevel,
        alertTypes,
        scoreBreakdown: {
            severity,
            age,
            staleness,
            statusPenalty,
            repeatFactor,
        },
        relatedTicketIds,
        priorResolvedTicketIds,
        reasons,
        recommendedAction,
        verified: false,
    };
}

/**
 * Detect unresolved crises, escalated emergencies, stagnating tickets, and
 * post-resolution failures across a Campus Helpdesk request list.
 */
export function detectSilentCrises(requests, options = {}) {
    if (!Array.isArray(requests) || !requests.length) {
        return {
            alerts: [],
            dataQuality: {
                totalRequests: 0,
                activeRequests: 0,
                resolvedRequests: 0,
                missingTimestampCount: 0,
                consolidatedDuplicates: 0,
                referenceTime: null,
                warnings: ["No complaint array provided."],
            },
        };
    }

    const referenceMs = resolveReferenceTime(requests, options.now);
    const metricsList = [];
    let resolvedRequests = 0;
    let missingTimestampCount = 0;

    for (const req of requests) {
        const metrics = computeTicketMetrics(req, referenceMs);
        if (!metrics) continue;
        if (!metrics.hasValidTime) missingTimestampCount++;
        if (metrics.status === "resolved") resolvedRequests++;
        metricsList.push(metrics);
    }

    mergeGenericHostelKeys(metricsList);
    const repeatMap = buildRepeatContext(metricsList);

    const alerts = [];
    let consolidatedDuplicates = 0;

    for (const metrics of metricsList) {
        if (metrics.status === "resolved") continue;
        const repeatCtx = repeatMap.get(metrics.ticketId) ?? {};
        if (repeatCtx.isDuplicateSecondary) {
            consolidatedDuplicates++;
            continue;
        }
        const alert = scoreNeglectRisk(metrics, repeatCtx);
        if (alert) alerts.push(alert);
    }

    alerts.sort((a, b) => b.neglectScore - a.neglectScore || (b.ageHours ?? -1) - (a.ageHours ?? -1));

    const warnings = [];
    if (missingTimestampCount > 0) {
        warnings.push(`${missingTimestampCount} ticket(s) lacked valid timestamps and were excluded from age/staleness scoring.`);
    }

    return {
        alerts,
        dataQuality: {
            totalRequests: requests.length,
            activeRequests: metricsList.length - resolvedRequests,
            resolvedRequests,
            missingTimestampCount,
            consolidatedDuplicates,
            referenceTime: referenceMs !== null ? new Date(referenceMs).toISOString() : null,
            warnings,
        },
    };
}

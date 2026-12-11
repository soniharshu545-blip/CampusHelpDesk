import { detectRippleEffects } from "./ripple.js";
import { analyzeCampusPulse } from "./campus-pulse.js";
import { detectSilentCrises } from "./silent-crisis.js";
import { recommendResolution } from "./smart-resolution.js";

const RIPPLE_SUBDOMAIN_MAP = {
    network_outage: { subDomain: "wifi_network", category: "network" },
    network_auth: { subDomain: "wifi_network", category: "network" },
    water_outage: { subDomain: "water", category: "residence" },
    power_electrical: { subDomain: "electricity", category: "residence" },
    portal_outage: { subDomain: "portal_accounts", category: "accounts" },
    mess_illness: { subDomain: "hostel_mess", category: "residence" },
    exam_systemic: { subDomain: "academics_exams", category: "exams" },
};

const SUBDOMAIN_LABELS = {
    wifi_network: "Wi-Fi & Network",
    water: "Water Supply & Plumbing",
    electricity: "Electricity & Fixtures",
    hostel_mess: "Hostel & Mess",
    labs_equipment: "Labs & Equipment",
    portal_accounts: "Accounts & Portals",
    academics_exams: "Examinations",
    student_services: "Student Services",
    other: "General Campus Services",
};

const CATEGORY_DEFAULT_SUBDOMAIN = {
    network: "wifi_network",
    residence: "hostel_mess",
    accounts: "portal_accounts",
    student: "student_services",
    lab: "labs_equipment",
    exams: "academics_exams",
    other: "other",
};

const SAFE_WORDS = new Set([
    "campus", "hostel", "room", "network", "wifi", "water", "cooler", "mess", "food",
    "student", "staff", "desk", "office", "card", "exam", "portal", "accounts", "labs",
    "facilities", "services", "team", "helpdesk", "router", "printer", "ribbon", "ticket",
    "library", "computer", "lab", "neelkanth", "ground", "floor", "second",
]);

function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scrubPiiText(text, requests) {
    let clean = String(text ?? "");
    if (!clean || !Array.isArray(requests) || !requests.length) return clean;
    const studentTokens = new Set();
    const staffTokens = new Set();

    for (const req of requests) {
        if (!req || typeof req !== "object") continue;
        if (typeof req.studentId === "string" && req.studentId.trim().length >= 3) {
            studentTokens.add(req.studentId.trim());
        }
        if (typeof req.sender === "string" && req.sender.trim()) {
            const full = req.sender.trim();
            studentTokens.add(full);
            for (const part of full.split(/\s+/)) {
                if (part.length >= 3 && !SAFE_WORDS.has(part.toLowerCase())) studentTokens.add(part);
            }
        }
        const updates = Array.isArray(req.review?.updates) ? req.review.updates : [];
        for (const u of updates) {
            if (typeof u?.author === "string" && u.author.trim()) {
                const author = u.author.trim();
                staffTokens.add(author);
                for (const part of author.split(/\s+/)) {
                    if (part.length >= 3 && !SAFE_WORDS.has(part.toLowerCase())) staffTokens.add(part);
                }
            }
        }
    }

    for (const tok of [...studentTokens].sort((a, b) => b.length - a.length)) {
        clean = clean.replace(new RegExp(`\\b${escapeRegExp(tok)}\\b`, "gi"), "[student]");
    }
    for (const tok of [...staffTokens].sort((a, b) => b.length - a.length)) {
        clean = clean.replace(new RegExp(`\\b${escapeRegExp(tok)}\\b`, "gi"), "[staff]");
    }
    return clean;
}

function extractRoomTokens(labelList) {
    const rooms = new Set();
    for (const raw of labelList) {
        if (!raw) continue;
        const str = String(raw).toLowerCase();
        for (const m of str.matchAll(/\b(?:room|lab|desk)\s*([a-z]?\d{1,4}[a-z]?)\b/gi)) {
            rooms.add(`${m[0].split(/\s+/)[0]}_${m[1].toLowerCase()}`);
        }
        for (const m of str.matchAll(/\b([a-z]\d{3}[a-z]?)\b/gi)) {
            rooms.add(`room_${m[1].toLowerCase()}`);
        }
    }
    return rooms;
}

function normalizeLocationName(label) {
    return String(label ?? "").trim().replace(/\s+/g, " ");
}

function inferZoneFromLocation(label) {
    const str = String(label ?? "");
    const hostelMatch = str.match(/\b(?:([a-z]+)\s+)?hostel\b/i);
    if (hostelMatch) {
        const prefix = hostelMatch[1]?.toLowerCase();
        if (prefix && !["the", "my", "our", "in", "at", "hostel"].includes(prefix)) {
            return `${prefix[0].toUpperCase()}${prefix.slice(1)} Hostel`;
        }
        return "Hostel";
    }
    if (/\blibrary\b/i.test(str)) return "Library";
    if (/\bcomputer\s+lab/i.test(str)) return "Computer Lab";
    if (/\bchemistry\s+lab/i.test(str)) return "Chemistry Lab";
    if (/\belectronics\s+lab/i.test(str)) return "Electronics Lab";
    if (/\bphysics\s+lab/i.test(str)) return "Physics Lab";
    if (/\bstudent\s+office\b/i.test(str)) return "Student Office";
    if (/\bmess\b/i.test(str)) return "Mess & Canteen";
    if (/\bcommon\s+room\b/i.test(str)) return "Common Room";
    if (/\bclassroom/i.test(str)) return "Classrooms";
    return "";
}

function inferSubDomainFromAlert(alert, requestById) {
    const raw = requestById.get(alert.ticketId);
    const text = [raw?.subject, raw?.location, raw?.text, ...(alert.reasons ?? []), alert.location]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
    if (/\b(?:water|paani|cooler|tap|leak|plumbing)\b/.test(text)) return "water";
    if (/\b(?:power|electricity|bijli|switchboard|socket|sparking|smoke|fan|pankha|breaker)\b/.test(text)) {
        return alert.category === "lab" || /\blab\b/.test(text) ? "labs_equipment" : "electricity";
    }
    if (/\b(?:wi-?fi|internet|network|router|lan|dhcp)\b/.test(text)) return "wifi_network";
    if (/\b(?:portal|account|fee|fees|receipt|scholarship)\b/.test(text)) return "portal_accounts";
    if (/\b(?:exam|hall\s+ticket|admit\s+card|timetable)\b/.test(text)) return "academics_exams";
    if (/\b(?:id\s+card|bus\s+pass|printer|ribbon|student\s+office)\b/.test(text)) return "student_services";
    if (/\b(?:lab|laboratory|workstation|fire)\b/.test(text) && alert.category === "lab") return "labs_equipment";
    return CATEGORY_DEFAULT_SUBDOMAIN[alert.category] ?? "other";
}

function toSet(arr) {
    return new Set(Array.isArray(arr) ? arr.filter(Boolean).map(String) : []);
}

function intersectSets(setA, setB) {
    const out = [];
    for (const item of setA) if (setB.has(item)) out.push(item);
    return out;
}

/**
 * Normalize outputs from Ripple, Campus Pulse, and Silent Crisis into typed signals,
 * keeping active ticket IDs strictly separated from historical resolved ticket IDs.
 */
export function normalizeModuleSignals({ rippleIncidents = [], campusPulse = null, silentCrises = null }, requests = []) {
    const requestById = new Map();
    if (Array.isArray(requests)) {
        for (const r of requests) {
            if (r && typeof r === "object" && r.id) requestById.set(String(r.id), r);
        }
    }

    const signals = [];

    if (Array.isArray(rippleIncidents)) {
        for (const inc of rippleIncidents) {
            if (!inc || typeof inc !== "object") continue;
            const mapped = RIPPLE_SUBDOMAIN_MAP[inc.symptomKey] ?? {
                subDomain: CATEGORY_DEFAULT_SUBDOMAIN[inc.category] ?? "other",
                category: inc.category ?? "other",
            };
            const locations = (Array.isArray(inc.distinctLocations) ? inc.distinctLocations : []).map(normalizeLocationName).filter(Boolean);
            const zones = (Array.isArray(inc.zones) ? inc.zones : []).map(normalizeLocationName).filter(Boolean);
            signals.push({
                sourceModule: "ripple",
                signalType: "ripple_incident",
                isBroadBridgeOnly: false,
                isMultiLocationRipple: true,
                category: mapped.category,
                subDomain: mapped.subDomain,
                symptomKey: inc.symptomKey ?? null,
                activeTicketIds: toSet(inc.ticketIds),
                historicalTicketIds: new Set(),
                locations: new Set(locations),
                zones: new Set(zones),
                rooms: extractRoomTokens(locations),
                confidenceLabel: String(inc.confidence ?? "moderate").toLowerCase(),
                numericConfidence: null,
                neglectScore: 0,
                severityHint: inc.symptomKey === "mess_illness" || inc.symptomKey === "power_electrical" ? "critical" : "high",
                scope: inc.scope ?? "multi-zone",
                raw: inc,
            });
        }
    }

    if (campusPulse && typeof campusPulse === "object") {
        const recurring = Array.isArray(campusPulse.recurringProblems) ? campusPulse.recurringProblems : [];
        for (const rec of recurring) {
            if (!rec || typeof rec !== "object") continue;
            const loc = normalizeLocationName(rec.location);
            const zone = normalizeLocationName(rec.zone || inferZoneFromLocation(loc));
            const locs = loc ? [loc] : [];
            const activeIds = new Set();
            const histIds = new Set();
            for (const tid of rec.ticketIds ?? []) {
                const req = requestById.get(String(tid));
                if (req && String(req.review?.status ?? "").toLowerCase() === "resolved") histIds.add(String(tid));
                else activeIds.add(String(tid));
            }
            // If no raw requests map was provided and all tickets were resolved, still keep recurring IDs trackable cleanly.
            if (activeIds.size === 0 && histIds.size === 0 && Array.isArray(rec.ticketIds)) {
                for (const tid of rec.ticketIds) activeIds.add(String(tid));
            }
            signals.push({
                sourceModule: "campus_pulse",
                signalType: "pulse_recurring",
                isBroadBridgeOnly: false,
                isMultiLocationRipple: false,
                category: rec.category ?? "other",
                subDomain: rec.subDomain ?? CATEGORY_DEFAULT_SUBDOMAIN[rec.category] ?? "other",
                symptomKey: rec.issueKey ?? null,
                activeTicketIds: activeIds,
                historicalTicketIds: histIds,
                locations: new Set(locs),
                zones: new Set(zone ? [zone] : []),
                rooms: extractRoomTokens(locs),
                confidenceLabel: String(rec.confidence ?? "moderate").toLowerCase(),
                numericConfidence: null,
                neglectScore: 0,
                severityHint: rec.unresolvedCount > 0 ? "medium" : "low",
                raw: rec,
            });
        }

        const hotspots = Array.isArray(campusPulse.hotspots) ? campusPulse.hotspots : [];
        for (const spot of hotspots) {
            if (!spot || typeof spot !== "object") continue;
            const loc = normalizeLocationName(spot.locationLabel);
            const zone = spot.level === "zone" ? loc : inferZoneFromLocation(loc);
            const subList = (spot.topSubDomains ?? []).map(s => s.subDomain).filter(Boolean);
            const primarySub = subList[0] ?? "other";
            const primaryCat = spot.topCategories?.[0]?.category ?? "other";
            const activeIds = new Set();
            const histIds = new Set();
            for (const tid of spot.ticketIds ?? []) {
                const req = requestById.get(String(tid));
                if (req && String(req.review?.status ?? "").toLowerCase() === "resolved") histIds.add(String(tid));
                else activeIds.add(String(tid));
            }
            const isZoneWideMultiSub = spot.level === "zone" && subList.length > 1;
            signals.push({
                sourceModule: "campus_pulse",
                signalType: "pulse_hotspot",
                isBroadBridgeOnly: isZoneWideMultiSub,
                isMultiLocationRipple: false,
                category: primaryCat,
                subDomain: primarySub,
                allowedSubDomains: new Set(subList),
                symptomKey: null,
                activeTicketIds: activeIds,
                historicalTicketIds: histIds,
                locations: new Set(loc ? [loc] : []),
                zones: new Set(zone ? [zone] : []),
                rooms: extractRoomTokens(loc ? [loc] : []),
                confidenceLabel: String(spot.confidence ?? "moderate").toLowerCase(),
                numericConfidence: null,
                neglectScore: 0,
                severityHint: "medium",
                raw: spot,
            });
        }

        const rising = Array.isArray(campusPulse.risingIssues) ? campusPulse.risingIssues : [];
        for (const item of rising) {
            if (!item || typeof item !== "object") continue;
            const isLoc = item.kind === "location";
            const isCat = item.kind === "category";
            const subDomain = item.kind === "subDomain"
                ? item.key
                : (isCat ? (CATEGORY_DEFAULT_SUBDOMAIN[item.key] ?? "other") : "other");
            const category = isCat ? item.key : "other";
            const loc = isLoc ? normalizeLocationName(item.label) : "";
            const zone = isLoc ? (inferZoneFromLocation(loc) || loc) : "";
            signals.push({
                sourceModule: "campus_pulse",
                signalType: "pulse_rising",
                isBroadBridgeOnly: isCat || isLoc,
                isMultiLocationRipple: false,
                category,
                subDomain,
                symptomKey: null,
                activeTicketIds: toSet(item.ticketIds),
                historicalTicketIds: new Set(),
                locations: new Set(loc ? [loc] : []),
                zones: new Set(zone ? [zone] : []),
                rooms: extractRoomTokens(loc ? [loc] : []),
                confidenceLabel: "moderate",
                numericConfidence: null,
                neglectScore: 0,
                severityHint: "medium",
                raw: item,
            });
        }
    }

    if (silentCrises && typeof silentCrises === "object") {
        const alerts = Array.isArray(silentCrises.alerts) ? silentCrises.alerts : [];
        for (const alert of alerts) {
            if (!alert || typeof alert !== "object" || !alert.ticketId) continue;
            const activeIds = new Set([String(alert.ticketId), ...(alert.relatedTicketIds ?? []).map(String)]);
            const histIds = toSet(alert.priorResolvedTicketIds);
            const loc = normalizeLocationName(alert.location);
            const zone = inferZoneFromLocation(loc);
            const subDomain = alert.subDomain ?? inferSubDomainFromAlert(alert, requestById);
            signals.push({
                sourceModule: "silent_crisis",
                signalType: "crisis_alert",
                isBroadBridgeOnly: false,
                isMultiLocationRipple: false,
                category: alert.category ?? "other",
                subDomain,
                symptomKey: null,
                activeTicketIds: activeIds,
                historicalTicketIds: histIds,
                locations: new Set(loc ? [loc] : []),
                zones: new Set(zone ? [zone] : []),
                rooms: extractRoomTokens(loc ? [loc] : []),
                confidenceLabel: String(alert.riskLevel ?? "moderate").toLowerCase(),
                numericConfidence: null,
                neglectScore: Number(alert.neglectScore ?? 0),
                severityHint: alert.riskLevel === "critical" ? "critical" : (alert.effectivePriority === "high" ? "high" : "medium"),
                raw: alert,
            });
        }
    }

    return signals;
}

function areSubDomainsCompatible(group, signal) {
    if (group.subDomain === signal.subDomain) {
        if (group.symptomKey && signal.symptomKey && group.symptomKey !== signal.symptomKey) {
            // Keep distinct network_outage vs network_auth apart even though both map to wifi_network.
            if (
                (group.symptomKey === "network_outage" && signal.symptomKey === "network_auth")
                || (group.symptomKey === "network_auth" && signal.symptomKey === "network_outage")
            ) {
                return false;
            }
        }
        return true;
    }

    // Lab electrical hazards can align between electricity and labs_equipment when sharing ticket/room.
    const pair = new Set([group.subDomain, signal.subDomain]);
    if (pair.has("electricity") && pair.has("labs_equipment")) {
        const sharedTicket = intersectSets(group.activeTicketIds, signal.activeTicketIds).length > 0;
        const sharedRoom = intersectSets(group.rooms, signal.rooms).length > 0;
        return sharedTicket || sharedRoom;
    }

    return false;
}

function areLocationsCompatible(group, signal) {
    if (group.hasRipple || signal.isMultiLocationRipple) {
        const sharesTicket = intersectSets(group.activeTicketIds, signal.activeTicketIds).length > 0;
        const sharesLoc = intersectSets(group.locations, signal.locations).length > 0;
        const sharesZone = intersectSets(group.zones, signal.zones).length > 0;
        const sharesRoom = intersectSets(group.rooms, signal.rooms).length > 0;
        return sharesTicket || sharesLoc || sharesZone || sharesRoom;
    }

    if (group.rooms.size > 0 && signal.rooms.size > 0) {
        return intersectSets(group.rooms, signal.rooms).length > 0;
    }

    const sharesTicket = intersectSets(group.activeTicketIds, signal.activeTicketIds).length > 0;
    const sharesLoc = intersectSets(group.locations, signal.locations).length > 0;
    const sharesZone = intersectSets(group.zones, signal.zones).length > 0;
    if (group.zones.size > 0 && signal.zones.size > 0 && !sharesZone && !sharesLoc && !sharesTicket) {
        return false;
    }

    return sharesTicket || sharesLoc || (sharesZone && group.rooms.size === 0 && signal.rooms.size === 0);
}

function createGroupFromSignal(signal) {
    return {
        category: signal.category,
        subDomain: signal.subDomain,
        symptomKey: signal.symptomKey,
        hasRipple: signal.isMultiLocationRipple,
        signals: [signal],
        activeTicketIds: new Set(signal.activeTicketIds),
        historicalTicketIds: new Set(signal.historicalTicketIds),
        locations: new Set(signal.locations),
        zones: new Set(signal.zones),
        rooms: new Set(signal.rooms),
        resolutionHint: null,
    };
}

function addSignalToGroup(group, signal) {
    group.signals.push(signal);
    if (signal.isMultiLocationRipple) group.hasRipple = true;
    if (!group.symptomKey && signal.symptomKey) group.symptomKey = signal.symptomKey;
    if (group.category === "other" && signal.category !== "other") group.category = signal.category;
    for (const id of signal.activeTicketIds) group.activeTicketIds.add(id);
    for (const id of signal.historicalTicketIds) group.historicalTicketIds.add(id);
    for (const loc of signal.locations) group.locations.add(loc);
    for (const z of signal.zones) group.zones.add(z);
    for (const rm of signal.rooms) group.rooms.add(rm);
}

/**
 * Group compatible signals into deduplicated incident clusters while preventing
 * broad hotspots or unrelated sub-domains from conflating separate campus problems.
 */
export function correlateIncidentGroups(signals) {
    const primarySignals = signals.filter(s => !s.isBroadBridgeOnly);
    const broadSignals = signals.filter(s => s.isBroadBridgeOnly);
    const groups = [];

    for (const sig of primarySignals) {
        let targetGroup = null;
        for (const group of groups) {
            if (!areSubDomainsCompatible(group, sig)) continue;
            if (!areLocationsCompatible(group, sig)) continue;

            const sharesTicket = intersectSets(group.activeTicketIds, sig.activeTicketIds).length > 0;
            const sharesLocation = intersectSets(group.locations, sig.locations).length > 0
                || intersectSets(group.rooms, sig.rooms).length > 0
                || (sig.isMultiLocationRipple && intersectSets(group.zones, sig.zones).length > 0)
                || (group.hasRipple && intersectSets(group.zones, sig.zones).length > 0);
            if (sharesTicket || sharesLocation) {
                targetGroup = group;
                break;
            }
        }

        if (targetGroup) addSignalToGroup(targetGroup, sig);
        else groups.push(createGroupFromSignal(sig));
    }

    // Attach broad zone hotspots or category/location rising signals without bridging separate sub-domain groups.
    for (const broad of broadSignals) {
        const matched = [];
        for (const group of groups) {
            const subOk = broad.allowedSubDomains
                ? broad.allowedSubDomains.has(group.subDomain)
                : (broad.subDomain !== "other" ? broad.subDomain === group.subDomain : broad.category === group.category);
            if (!subOk) continue;

            const locOk = intersectSets(group.zones, broad.zones).length > 0
                || intersectSets(group.locations, broad.locations).length > 0
                || intersectSets(group.activeTicketIds, broad.activeTicketIds).length > 0
                || (broad.zones.size === 0 && broad.locations.size === 0);
            if (locOk) matched.push(group);
        }

        if (matched.length > 0) {
            for (const g of matched) {
                g.signals.push(broad);
                // Only add active tickets belonging to this group's domain/locations if broad signal was subDomain-specific.
                if (broad.subDomain === g.subDomain && !broad.allowedSubDomains) {
                    for (const id of broad.activeTicketIds) g.activeTicketIds.add(id);
                }
            }
        } else if (broad.signalType === "pulse_hotspot" || broad.signalType === "pulse_rising") {
            groups.push(createGroupFromSignal(broad));
        }
    }

    // Deduplicate active ticket IDs against historical IDs so no resolved historical ticket is counted as active.
    for (const g of groups) {
        for (const hId of g.historicalTicketIds) {
            g.activeTicketIds.delete(hId);
        }
    }

    return groups;
}

function attachResolutionHints(groups, requests, precomputedHints = {}) {
    if (!groups.length) return;
    const requestById = new Map();
    if (Array.isArray(requests)) {
        for (const r of requests) {
            if (r && typeof r === "object" && r.id) requestById.set(String(r.id), r);
        }
    }

    for (const group of groups) {
        let hint = null;
        for (const tid of group.activeTicketIds) {
            if (precomputedHints && precomputedHints[tid]?.hasRecommendation) {
                hint = precomputedHints[tid];
                break;
            }
        }

        if (!hint && requestById.size > 0 && group.activeTicketIds.size > 0) {
            // Select highest-priority/neglect representative active ticket lazily once per group.
            const crisisSig = group.signals
                .filter(s => s.signalType === "crisis_alert")
                .sort((a, b) => b.neglectScore - a.neglectScore)[0];
            const repId = crisisSig?.raw?.ticketId ?? [...group.activeTicketIds][0];
            const repTicket = requestById.get(repId);
            if (repTicket) {
                const candidateHint = recommendResolution(repTicket, requests);
                if (candidateHint?.hasRecommendation) hint = candidateHint;
            }
        }

        if (hint && hint.hasRecommendation) {
            group.resolutionHint = hint;
            for (const ev of hint.documentedEvidence ?? []) {
                if (ev.ticketId) group.historicalTicketIds.add(String(ev.ticketId));
            }
        }
    }
}

function scorePriority(group, requests) {
    const requestById = new Map();
    if (Array.isArray(requests)) {
        for (const r of requests) if (r?.id) requestById.set(String(r.id), r);
    }

    let maxSeverity = 6;
    let hasCritical = false;
    let hasHigh = false;
    let hasMedium = false;
    let maxNeglectScore = 0;
    let unresolvedCount = 0;

    for (const tid of group.activeTicketIds) {
        const req = requestById.get(tid);
        if (!req || String(req.review?.status ?? "new").toLowerCase() !== "resolved") {
            unresolvedCount++;
        }
    }

    let rippleScope = null;
    let pulseRecurringConfidence = null;
    let hasRising = false;
    let hasBounceBack = false;

    for (const sig of group.signals) {
        if (sig.severityHint === "critical") hasCritical = true;
        else if (sig.severityHint === "high") hasHigh = true;
        else if (sig.severityHint === "medium") hasMedium = true;

        if (sig.signalType === "crisis_alert") {
            maxNeglectScore = Math.max(maxNeglectScore, sig.neglectScore);
            if (sig.raw?.priorResolvedTicketIds?.length) hasBounceBack = true;
        }
        if (sig.signalType === "ripple_incident") rippleScope = sig.scope;
        if (sig.signalType === "pulse_recurring") pulseRecurringConfidence = sig.confidenceLabel;
        if (sig.signalType === "pulse_rising") hasRising = true;
    }

    if (hasCritical) maxSeverity = 30;
    else if (hasHigh) maxSeverity = 24;
    else if (hasMedium) maxSeverity = 14;

    let spatialSpread = 5;
    if (rippleScope === "multi-zone") spatialSpread = group.zones.size >= 3 ? 20 : 16;
    else if (rippleScope === "building-wide" || group.signals.some(s => s.signalType === "pulse_hotspot" && s.raw?.level === "zone")) spatialSpread = 14;
    else if (group.locations.size > 0) spatialSpread = 8;

    const unresolvedNeglect = Math.min(25, Math.min(12, unresolvedCount * 3) + Math.round(maxNeglectScore * 0.13));

    let recurrencePersistence = 0;
    if (hasBounceBack) recurrencePersistence += 10;
    if (pulseRecurringConfidence === "high") recurrencePersistence += 15;
    else if (pulseRecurringConfidence === "moderate") recurrencePersistence += 10;
    else if (pulseRecurringConfidence === "low") recurrencePersistence += 5;
    if (hasRising) recurrencePersistence += 8;
    recurrencePersistence = Math.min(15, recurrencePersistence);

    const activeModules = new Set(group.signals.map(s => s.sourceModule));
    const evidenceQuality = activeModules.size >= 3 ? 10 : (activeModules.size === 2 ? 6 : 3);

    const priorityScore = Math.min(100, maxSeverity + spatialSpread + unresolvedNeglect + recurrencePersistence + evidenceQuality);
    const priorityLevel = priorityScore >= 75
        ? "critical"
        : (priorityScore >= 55 ? "high" : (priorityScore >= 35 ? "moderate" : "low"));

    return {
        priorityScore,
        priorityLevel,
        unresolvedCount,
        priorityBreakdown: {
            severity: maxSeverity,
            spatialSpread,
            unresolvedNeglect,
            recurrencePersistence,
            evidenceQuality,
        },
    };
}

function normalizeConfidenceValue(label, numericScore = null) {
    if (typeof numericScore === "number" && !Number.isNaN(numericScore)) {
        return Math.max(0, Math.min(1, numericScore / 100));
    }
    if (label === "high" || label === "critical") return 1.0;
    if (label === "moderate") return 0.7;
    if (label === "low" || label === "early") return 0.4;
    return 0.5;
}

function scoreCombinedConfidence(group, dataQualityFlags) {
    const moduleConfidences = {};
    const perModuleScores = new Map();
    const conflicts = [];

    for (const sig of group.signals) {
        if (sig.sourceModule === "ripple") {
            moduleConfidences.ripple = { confidence: sig.raw.confidence ?? sig.confidenceLabel };
            perModuleScores.set("ripple", Math.max(perModuleScores.get("ripple") ?? 0, normalizeConfidenceValue(sig.confidenceLabel)));
        } else if (sig.sourceModule === "campus_pulse") {
            moduleConfidences.campusPulse = moduleConfidences.campusPulse ?? {};
            if (sig.signalType === "pulse_recurring") moduleConfidences.campusPulse.recurringConfidence = sig.raw.confidence;
            if (sig.signalType === "pulse_hotspot") moduleConfidences.campusPulse.hotspotConfidence = sig.raw.confidence;
            if (sig.signalType === "pulse_rising") moduleConfidences.campusPulse.rising = true;
            perModuleScores.set("campus_pulse", Math.max(perModuleScores.get("campus_pulse") ?? 0, normalizeConfidenceValue(sig.confidenceLabel)));
        } else if (sig.sourceModule === "silent_crisis") {
            const prevMax = moduleConfidences.silentCrisis?.maxNeglectScore ?? -1;
            if (sig.neglectScore >= prevMax) {
                moduleConfidences.silentCrisis = {
                    maxNeglectScore: sig.neglectScore,
                    riskLevel: sig.raw.riskLevel,
                };
            }
            perModuleScores.set("silent_crisis", Math.max(perModuleScores.get("silent_crisis") ?? 0, normalizeConfidenceValue(sig.confidenceLabel, sig.neglectScore)));
        }
    }

    if (group.resolutionHint) {
        moduleConfidences.smartResolution = {
            confidenceScore: group.resolutionHint.confidenceScore,
            confidenceLevel: group.resolutionHint.confidenceLevel,
        };
        perModuleScores.set("smart_resolution", normalizeConfidenceValue(group.resolutionHint.confidenceLevel, group.resolutionHint.confidenceScore));

        // Detect module / evidence conflicts
        const contested = group.resolutionHint.resolutionPatterns?.some(p => p.contestedCount > 0);
        if (contested) {
            conflicts.push("Smart Resolution notes at least one prior match recurred after resolution (contested stability).");
        }
        const patterns = group.resolutionHint.resolutionPatterns ?? [];
        const uniqueTeams = new Set(patterns.map(p => p.team).filter(Boolean));
        if (uniqueTeams.size > 1) {
            conflicts.push(`Historical resolutions diverge across receiving teams (${[...uniqueTeams].join(" vs ")}).`);
        }
    }

    if (moduleConfidences.ripple?.confidence === "high" && dataQualityFlags.pulseInsufficientTrends) {
        conflicts.push("Ripple detected an acute multi-location spike, while Campus Pulse lacks multi-day history to confirm whether it is chronic.");
    }

    const avgBase = perModuleScores.size > 0
        ? [...perModuleScores.values()].reduce((a, b) => a + b, 0) / perModuleScores.size
        : 0;
    const baseConfidence = Math.round(avgBase * 55);

    const distinctModulesCount = perModuleScores.size;
    const corroboration = distinctModulesCount >= 3 ? 25 : (distinctModulesCount === 2 ? 15 : 5);

    let dataQualityScore = 20;
    if (dataQualityFlags.hasMissingData) dataQualityScore -= 5;
    if (dataQualityFlags.pulseInsufficientTrends && moduleConfidences.campusPulse) dataQualityScore -= 5;
    if (conflicts.length > 0) dataQualityScore -= Math.min(10, conflicts.length * 5);
    dataQualityScore = Math.max(0, dataQualityScore);

    const combinedConfidenceScore = Math.min(100, baseConfidence + corroboration + dataQualityScore);
    const combinedConfidenceLevel = combinedConfidenceScore >= 75
        ? "high"
        : (combinedConfidenceScore >= 50 ? "moderate" : "low");

    const moduleNames = [...perModuleScores.keys()];
    const conflictNote = conflicts.length ? ` Uncertainty noted: ${conflicts.join(" ")}` : "";

    return {
        combinedConfidenceScore,
        combinedConfidenceLevel,
        confidenceBreakdown: { baseConfidence, corroboration, dataQualityScore },
        confidenceExplanation: `Supported by ${distinctModulesCount} module(s) (${moduleNames.join(", ")}) with ${combinedConfidenceLevel} combined confidence.${conflictNote}`,
        moduleConfidences,
        conflicts,
    };
}

function buildEvidenceAndRecommendations(group, requests) {
    const evidenceTrail = [];
    const recommendations = [];
    const seenRecs = new Set();

    const addRec = text => {
        const clean = scrubPiiText(text, requests).trim();
        if (clean && !seenRecs.has(clean)) {
            seenRecs.add(clean);
            recommendations.push(clean);
        }
    };

    for (const sig of group.signals) {
        if (sig.sourceModule === "ripple") {
            evidenceTrail.push({
                module: "ripple",
                findingType: sig.raw.scope ?? "multi-zone",
                confidence: sig.raw.confidence,
                ticketIds: [...sig.activeTicketIds],
                summary: scrubPiiText(sig.raw.explanation, requests),
            });
            addRec(`${sig.raw.recommendedCheck} (Ripple hypothesis — unverified).`);
        } else if (sig.sourceModule === "campus_pulse") {
            evidenceTrail.push({
                module: "campus_pulse",
                findingType: sig.signalType,
                confidence: sig.raw.confidence ?? sig.confidenceLabel,
                ticketIds: [...sig.activeTicketIds, ...sig.historicalTicketIds],
                summary: scrubPiiText(sig.raw.explanation, requests),
            });
        } else if (sig.sourceModule === "silent_crisis") {
            evidenceTrail.push({
                module: "silent_crisis",
                findingType: (sig.raw.alertTypes ?? []).join(", ") || "neglect_alert",
                confidence: `${sig.raw.riskLevel} (score ${sig.neglectScore})`,
                ticketIds: [...sig.activeTicketIds],
                summary: scrubPiiText((sig.raw.reasons ?? []).join(" "), requests),
            });
            addRec(`${sig.raw.recommendedAction} (Ticket ${sig.raw.ticketId} — advisory).`);
        }
    }

    if (group.resolutionHint) {
        const hint = group.resolutionHint;
        evidenceTrail.push({
            module: "smart_resolution",
            findingType: "resolution_guidance",
            confidence: `${hint.confidenceLevel} (${hint.confidenceScore})`,
            ticketIds: (hint.documentedEvidence ?? []).map(e => e.ticketId),
            summary: scrubPiiText(hint.inferredRecommendation?.summary ?? hint.reason, requests),
        });
        addRec(`${hint.inferredRecommendation.candidateHandoffBasis}`);
    }

    if (!recommendations.length) {
        addRec("Review supporting evidence trail and inspect affected locations before assigning or closing tickets.");
    }

    return { evidenceTrail, recommendations };
}

/**
 * Correlate findings across Ripple Effect Detector, Campus Pulse, Silent Crisis Detector,
 * and Smart Resolution Intelligence into unified, deduplicated, advisory incidents.
 */
export function analyzeCampusIntelligence(requests = [], options = {}) {
    const validRequests = Array.isArray(requests) ? requests.filter(r => r && typeof r === "object") : [];
    const provided = options.moduleOutputs;

    const rippleIncidents = provided
        ? (provided.rippleIncidents ?? [])
        : detectRippleEffects(validRequests, options.rippleOptions ?? {});

    const campusPulse = provided
        ? (provided.campusPulse ?? null)
        : analyzeCampusPulse(validRequests, options.pulseOptions ?? {});

    const silentCrises = provided
        ? (provided.silentCrises ?? null)
        : detectSilentCrises(validRequests, options.crisisOptions ?? { now: options.now });

    const resolutionHints = provided?.resolutionHints ?? {};

    const signals = normalizeModuleSignals({ rippleIncidents, campusPulse, silentCrises }, validRequests);
    const groups = correlateIncidentGroups(signals);
    attachResolutionHints(groups, validRequests, resolutionHints);

    const dataQualityFlags = {
        hasMissingData: Boolean(
            (campusPulse?.dataQuality?.missingTimestampCount ?? 0) > 0
            || (campusPulse?.dataQuality?.missingLocationCount ?? 0) > 0
            || (silentCrises?.dataQuality?.missingTimestampCount ?? 0) > 0,
        ),
        pulseInsufficientTrends: Boolean(campusPulse?.dataQuality && !campusPulse.dataQuality.sufficientForTrends),
    };

    const incidents = [];
    const globalActiveTickets = new Set();
    const globalModules = new Set();

    let idx = 1;
    for (const group of groups) {
        const priority = scorePriority(group, validRequests);
        const confidence = scoreCombinedConfidence(group, dataQualityFlags);
        const { evidenceTrail, recommendations } = buildEvidenceAndRecommendations(group, validRequests);

        // Skip weak isolated noise below both priority and confidence floors when no active crisis or ripple exists.
        const hasStrongSignal = group.hasRipple
            || group.signals.some(s => s.signalType === "crisis_alert")
            || group.signals.length >= 2;
        if (!hasStrongSignal && priority.priorityScore < 35 && confidence.combinedConfidenceScore < 50) {
            continue;
        }

        const activeTicketIds = [...group.activeTicketIds];
        const historicalTicketIds = [...group.historicalTicketIds];
        const distinctLocations = [...group.locations];
        const zones = [...group.zones];

        for (const tid of activeTicketIds) globalActiveTickets.add(tid);
        for (const mod of Object.keys(confidence.moduleConfidences)) {
            globalModules.add(mod === "campusPulse" ? "campus_pulse" : (mod === "silentCrisis" ? "silent_crisis" : (mod === "smartResolution" ? "smart_resolution" : mod)));
        }

        const subLabel = SUBDOMAIN_LABELS[group.subDomain] ?? group.subDomain;
        const areaText = zones.length
            ? zones.join(", ")
            : (distinctLocations.length ? distinctLocations.join(", ") : "campus-wide");

        incidents.push({
            incidentId: `INTEL-${group.subDomain.toUpperCase()}-${idx++}`,
            title: `Correlated ${subLabel} findings (${areaText})`,
            category: group.category,
            subDomain: group.subDomain,
            priorityScore: priority.priorityScore,
            priorityLevel: priority.priorityLevel,
            priorityBreakdown: priority.priorityBreakdown,
            combinedConfidenceScore: confidence.combinedConfidenceScore,
            combinedConfidenceLevel: confidence.combinedConfidenceLevel,
            confidenceBreakdown: confidence.confidenceBreakdown,
            confidenceExplanation: confidence.confidenceExplanation,
            moduleConfidences: confidence.moduleConfidences,
            conflicts: confidence.conflicts,
            activeTicketIds,
            unresolvedCount: priority.unresolvedCount,
            historicalTicketIds,
            distinctLocations,
            zones,
            evidenceTrail,
            recommendations,
            verified: false,
            advisoryOnly: true,
        });
    }

    incidents.sort((a, b) => b.priorityScore - a.priorityScore || b.combinedConfidenceScore - a.combinedConfidenceScore);

    if (!incidents.length) {
        return {
            status: "insufficient-evidence",
            summary: {
                correlatedIncidentCount: 0,
                uniqueActiveTicketCount: 0,
                contributingModules: [],
            },
            incidents: [],
            dataQuality: {
                pulse: campusPulse?.dataQuality ?? null,
                silentCrisis: silentCrises?.dataQuality ?? null,
            },
            reason: "Insufficient corroborating module findings to identify a correlated campus incident.",
        };
    }

    return {
        status: "correlated-incidents-detected",
        summary: {
            correlatedIncidentCount: incidents.length,
            uniqueActiveTicketCount: globalActiveTickets.size,
            contributingModules: [...globalModules],
        },
        incidents,
        dataQuality: {
            pulse: campusPulse?.dataQuality ?? null,
            silentCrisis: silentCrises?.dataQuality ?? null,
        },
        reason: `Correlated ${incidents.length} incident group(s) across ${globalModules.size} module(s).`,
    };
}

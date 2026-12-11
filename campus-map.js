import { REGISTERED_LOCATIONS, findRegisteredLocation } from "./campus-locations.js";
import { priorityFor } from "./rules.js";

export const MAP_LAYOUT_STORAGE_KEY = "campus-helpdesk-map-layout-v1";
export const FACILITY_STATUS_STORAGE_KEY = "campus-helpdesk-facility-status-v1";

export const MAP_GROUP_LABELS = {
    classroom: "Academic Blocks",
    hostel: "Hostels",
    lab: "Laboratories",
    library: "Library",
    facility: "Other Facilities",
};

export const FACILITY_DOMAINS = {
    wifi: "Wi-Fi",
    electricity: "Electricity",
    water: "Water",
    laboratories: "Laboratories",
    washrooms: "Washrooms",
    other: "Other facilities",
};

export const FACILITY_STATUS_STATES = {
    operational: "Operational",
    degraded: "Degraded / Partial",
    outage: "Outage reported",
    maintenance: "Under maintenance",
};

export const SCHEMATIC_CANVAS = {
    width: 960,
    height: 560,
    viewBox: "0 0 960 560",
    disclaimer: "Editable schematic map only — building positions are conceptual zones, not surveyed GPS or architectural floorplans.",
    storageNotice: "Complaint counts, confirmed statuses, and edited schematic positions are stored locally in this browser (localStorage) and are not shared across separate user browsers or real-time telemetry.",
};

export const SCHEMATIC_ZONES = [
    { id: "academic", label: "Academic Blocks & Classrooms", x: 35, y: 40, w: 300, h: 210, fill: "#eef2e8" },
    { id: "labs", label: "Laboratories & Science Block", x: 365, y: 40, w: 280, h: 210, fill: "#edf1f4" },
    { id: "library", label: "Central Library", x: 675, y: 40, w: 250, h: 210, fill: "#f2efe6" },
    { id: "hostels", label: "Hostels & Mess Zone", x: 35, y: 290, w: 505, h: 230, fill: "#f7f0e4" },
    { id: "facilities", label: "Admin & Student Facilities", x: 570, y: 290, w: 355, h: 230, fill: "#eef0ec" },
];

export const DEFAULT_SCHEMATIC_COORDS = {
    // Academic Blocks
    "CLS-A302": { x: 110, y: 115 },
    "CLS-B104": { x: 255, y: 115 },
    "CLS-SEM1": { x: 180, y: 195 },
    // Laboratories
    "LAB-C204": { x: 435, y: 110 },
    "LAB-C207": { x: 575, y: 110 },
    "LAB-COMP": { x: 435, y: 195 },
    "LAB-PHYS": { x: 575, y: 195 },
    // Library
    "LIB-MAIN": { x: 755, y: 120 },
    "LIB-READ": { x: 845, y: 195 },
    // Hostels
    "HST-NK217": { x: 115, y: 365 },
    "HST-NK305": { x: 255, y: 365 },
    "HST-LIFT": { x: 185, y: 465 },
    "HST-SAT101": { x: 390, y: 365 },
    "HST-VND101": { x: 485, y: 455 },
    "HST-MESS": { x: 345, y: 465 },
    // Other Facilities
    "FAC-COMM": { x: 650, y: 365 },
    "FAC-STU": { x: 830, y: 365 },
    "FAC-ACC": { x: 660, y: 465 },
    "FAC-CENT": { x: 830, y: 465 },
};

function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
}

function clampCoord(val, min, max) {
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return Math.round(Math.max(min, Math.min(max, n)));
}

/**
 * Safely inspect edited schematic map coordinates from browser localStorage
 * without ever overwriting corrupted payloads.
 */
export function readLayoutStorageState() {
    let raw;
    try {
        raw = localStorage.getItem(MAP_LAYOUT_STORAGE_KEY);
    } catch {
        return { status: "corrupted", writable: false, overrides: {}, error: "Map layout storage could not be accessed." };
    }
    if (raw === null) return { status: "empty", writable: true, overrides: {}, error: "" };

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return { status: "corrupted", writable: false, overrides: {}, error: "Saved map layout data is corrupted and was left untouched." };
    }
    if (!isPlainObject(parsed) || !isPlainObject(parsed.positions)) {
        return { status: "corrupted", writable: false, overrides: {}, error: "Saved map layout has an unexpected format and was left untouched." };
    }

    const overrides = {};
    let skipped = 0;
    for (const [code, coords] of Object.entries(parsed.positions)) {
        if (!findRegisteredLocation(code) || !isPlainObject(coords)) {
            skipped++;
            continue;
        }
        const x = clampCoord(coords.x, 40, SCHEMATIC_CANVAS.width - 40);
        const y = clampCoord(coords.y, 45, SCHEMATIC_CANVAS.height - 40);
        if (x === null || y === null) {
            skipped++;
            continue;
        }
        overrides[code.toUpperCase()] = { x, y };
    }

    return {
        status: skipped > 0 ? "partial" : "ok",
        writable: true,
        overrides,
        error: skipped > 0 ? "Some invalid map coordinates were skipped safely." : "",
    };
}

export function getMapPositions() {
    const { overrides } = readLayoutStorageState();
    const out = {};
    for (const loc of REGISTERED_LOCATIONS) {
        const def = DEFAULT_SCHEMATIC_COORDS[loc.code] ?? { x: 100, y: 100 };
        out[loc.code] = overrides[loc.code] ? { ...overrides[loc.code], edited: true } : { ...def, edited: false };
    }
    return out;
}

export function saveLocationPosition(code, { x, y }, actor) {
    if (actor?.role !== "Staff") throw new Error("Only helpdesk staff can update schematic map positions.");
    const loc = findRegisteredLocation(code);
    if (!loc) throw new Error("Unknown registered location code.");
    const state = readLayoutStorageState();
    if (!state.writable) throw new Error(state.error);

    const cx = clampCoord(x, 40, SCHEMATIC_CANVAS.width - 40);
    const cy = clampCoord(y, 45, SCHEMATIC_CANVAS.height - 40);
    if (cx === null || cy === null) throw new Error("Enter valid numeric X and Y schematic coordinates.");

    const next = { ...state.overrides, [loc.code]: { x: cx, y: cy } };
    localStorage.setItem(MAP_LAYOUT_STORAGE_KEY, JSON.stringify({ positions: next, updatedAt: new Date().toISOString() }));
    return { code: loc.code, x: cx, y: cy };
}

export function resetSchematicLayout(actor) {
    if (actor?.role !== "Staff") throw new Error("Only helpdesk staff can reset schematic map positions.");
    const state = readLayoutStorageState();
    if (!state.writable) throw new Error(state.error);
    localStorage.setItem(MAP_LAYOUT_STORAGE_KEY, JSON.stringify({ positions: {}, updatedAt: new Date().toISOString() }));
}

/**
 * Safely inspect staff-confirmed facility statuses from localStorage.
 * Unconfirmed facilities are never fabricated as "operational".
 */
export function readFacilityStatusState() {
    let raw;
    try {
        raw = localStorage.getItem(FACILITY_STATUS_STORAGE_KEY);
    } catch {
        return { status: "corrupted", writable: false, byLocation: {}, error: "Facility status storage could not be accessed." };
    }
    if (raw === null) return { status: "empty", writable: true, byLocation: {}, error: "" };

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return { status: "corrupted", writable: false, byLocation: {}, error: "Saved facility status data is corrupted and was left untouched." };
    }
    if (!isPlainObject(parsed) || !isPlainObject(parsed.byLocation)) {
        return { status: "corrupted", writable: false, byLocation: {}, error: "Saved facility status format is invalid and was left untouched." };
    }

    const byLocation = {};
    let skipped = 0;
    for (const [code, domains] of Object.entries(parsed.byLocation)) {
        if (!findRegisteredLocation(code) || !isPlainObject(domains)) {
            skipped++;
            continue;
        }
        const cleanDomains = {};
        for (const [domainKey, entry] of Object.entries(domains)) {
            if (
                Object.hasOwn(FACILITY_DOMAINS, domainKey)
                && isPlainObject(entry)
                && Object.hasOwn(FACILITY_STATUS_STATES, entry.status)
                && typeof entry.updatedAt === "string"
                && !Number.isNaN(Date.parse(entry.updatedAt))
            ) {
                cleanDomains[domainKey] = {
                    status: entry.status,
                    note: typeof entry.note === "string" ? entry.note.trim().slice(0, 180) : "",
                    updatedAt: entry.updatedAt,
                    confirmedByStaff: true,
                };
            } else {
                skipped++;
            }
        }
        if (Object.keys(cleanDomains).length) byLocation[code.toUpperCase()] = cleanDomains;
    }

    return {
        status: skipped > 0 ? "partial" : "ok",
        writable: true,
        byLocation,
        error: skipped > 0 ? "Some invalid facility status entries were skipped cleanly." : "",
    };
}

export function saveFacilityStatus(code, domainKey, { status, note = "" }, actor) {
    if (actor?.role !== "Staff") throw new Error("Only helpdesk staff can confirm facility statuses.");
    const loc = findRegisteredLocation(code);
    if (!loc) throw new Error("Choose a valid registered location.");
    if (!Object.hasOwn(FACILITY_DOMAINS, domainKey)) throw new Error("Choose a valid facility domain.");
    if (!Object.hasOwn(FACILITY_STATUS_STATES, status)) throw new Error("Choose a valid confirmed status.");

    const state = readFacilityStatusState();
    if (!state.writable) throw new Error(state.error);

    const existingLoc = state.byLocation[loc.code] ?? {};
    const entry = {
        status,
        note: String(note ?? "").trim().slice(0, 180),
        updatedAt: new Date().toISOString(),
        confirmedByStaff: true,
    };
    const nextByLoc = {
        ...state.byLocation,
        [loc.code]: { ...existingLoc, [domainKey]: entry },
    };
    localStorage.setItem(FACILITY_STATUS_STORAGE_KEY, JSON.stringify({ byLocation: nextByLoc }));
    return entry;
}

const LOCATION_TEXT_MATCHERS = [
    ["HST-NK217", /\b(?:neelkanth\s+hostel[^\n.]*\b217|room\s*217\b)/i],
    ["HST-NK305", /\b(?:neelkanth\s+hostel[^\n.]*\b305|room\s*305\b)/i],
    ["HST-LIFT", /\b(?:hostel\s+lift|lift\b[^\n.]*\bhostel)\b/i],
    ["HST-SAT101", /\bsatpura\b/i],
    ["HST-VND101", /\bvindhya\b/i],
    ["HST-MESS", /\b(?:mess|canteen)\b/i],
    ["LAB-C204", /\b(?:chemistry\s+lab|lab(?:oratory)?\s*c204|\bc204\b)/i],
    ["LAB-C207", /\b(?:electronics\s+lab|lab(?:oratory)?\s*c207|\bc207\b)/i],
    ["LAB-COMP", /\bcomputer\s+lab(?:oratory)?\b/i],
    ["LAB-PHYS", /\bphysics\s+lab(?:oratory)?\b/i],
    ["CLS-A302", /\b(?:room\s*a302|\ba302\b)/i],
    ["CLS-B104", /\b(?:classroom\s*b104|\bb104\b|classroom)\b/i],
    ["CLS-SEM1", /\bseminar\s+room\b/i],
    ["LIB-READ", /\breading\s+hall\b/i],
    ["LIB-MAIN", /\blibrary\b/i],
    ["FAC-COMM", /\bcommon\s+room\b/i],
    ["FAC-STU", /\bstudent\s+office\b/i],
    ["FAC-ACC", /\baccounts\s+office\b/i],
    ["FAC-CENT", /\bcentral\s+office\b/i],
];

export function matchTicketToRegisteredLocation(ticket) {
    if (!ticket || typeof ticket !== "object") return null;
    const explicit = findRegisteredLocation(ticket.location);
    if (explicit) return explicit;

    const combined = [ticket.location, ticket.subject, ticket.text].filter(Boolean).join(" ");
    if (!combined.trim()) return null;
    for (const [code, pattern] of LOCATION_TEXT_MATCHERS) {
        if (pattern.test(combined)) {
            return findRegisteredLocation(code);
        }
    }
    return null;
}

const SENSITIVE_OR_PRIVATE_PATTERN = /\b(?:vomiting|ulti|behosh|unconscious|fainted|tabiyat|beemar|food\s+poisoning|id\s+card|father'?s\s+name|spelling|scholarship|refund|dues|challan|cupboard|lost\s+my|confidential)\b/i;

function isSensitiveComplaint(ticket) {
    const category = String(ticket?.review?.category ?? "").toLowerCase();
    if (category === "accounts" || category === "student") return true;
    const text = [ticket?.subject, ticket?.text].filter(Boolean).join(" ");
    return SENSITIVE_OR_PRIVATE_PATTERN.test(text);
}

function matchTextToLocationCodes(text) {
    const clean = String(text ?? "");
    if (!clean) return new Set();
    const matched = new Set();
    for (const loc of REGISTERED_LOCATIONS) {
        if (clean.toLowerCase().includes(loc.label.toLowerCase()) || clean.toLowerCase().includes(loc.code.toLowerCase())) {
            matched.add(loc.code);
        }
    }
    for (const [code, pattern] of LOCATION_TEXT_MATCHERS) {
        if (pattern.test(clean)) matched.add(code);
    }
    return matched;
}

function attachIntelligenceSignals(code, loc, intelligenceData, ticketLocMap) {
    if (!intelligenceData || !intelligenceData.authorized) return [];
    const signals = [];

    const addIfMatches = (textHint, ticketIds, payload) => {
        const textCodes = matchTextToLocationCodes(textHint);
        const ticketMatch = (ticketIds ?? []).some(id => ticketLocMap.get(id) === code);
        if (textCodes.has(code) || ticketMatch) signals.push(payload);
    };

    for (const r of intelligenceData.modules?.ripple ?? []) {
        const hint = [...(r.distinctLocations ?? []), ...(r.zones ?? [])].join(" ");
        addIfMatches(hint, r.ticketIds, {
            module: "Ripple Effect Detector",
            kind: "detected",
            verified: false,
            title: r.symptomLabel,
            detail: r.hypothesis,
            severity: r.confidence === "high" ? "high" : "moderate",
        });
    }

    const pulse = intelligenceData.modules?.campusPulse ?? {};
    for (const rec of pulse.recurringProblems ?? []) {
        addIfMatches(`${rec.location ?? ""} ${rec.zone ?? ""}`, rec.ticketIds, {
            module: "Campus Pulse (Recurring)",
            kind: "detected",
            verified: false,
            title: `${rec.subDomain.replace(/_/g, " ")} recurring`,
            detail: rec.explanation,
            severity: rec.confidence === "high" ? "high" : "moderate",
        });
    }
    for (const spot of pulse.hotspots ?? []) {
        addIfMatches(spot.locationLabel, spot.ticketIds, {
            module: "Campus Pulse (Hotspot)",
            kind: "detected",
            verified: false,
            title: `Location hotspot (${spot.episodeCount} episodes)`,
            detail: spot.explanation,
            severity: spot.confidence === "high" ? "high" : "moderate",
        });
    }
    for (const ris of pulse.risingIssues ?? []) {
        addIfMatches(ris.label, ris.ticketIds, {
            module: "Campus Pulse (Rising Trend)",
            kind: "detected",
            verified: false,
            title: `Rising frequency (${ris.baselineCount} -> ${ris.recentCount})`,
            detail: ris.explanation,
            severity: "moderate",
        });
    }

    for (const alert of intelligenceData.modules?.silentCrisis?.alerts ?? []) {
        addIfMatches(alert.location, [alert.ticketId, ...(alert.relatedTicketIds ?? [])], {
            module: "Silent Crisis Detector",
            kind: "detected",
            verified: false,
            title: `Neglect risk ${alert.neglectScore}/100 (${alert.riskLevel})`,
            detail: alert.recommendedAction,
            severity: alert.riskLevel,
            ticketId: alert.ticketId,
        });
    }

    for (const hint of Object.values(intelligenceData.modules?.smartResolution?.byTicketId ?? {})) {
        if (!hint?.hasRecommendation) continue;
        if (ticketLocMap.get(hint.ticketId) === code) {
            signals.push({
                module: "Smart Resolution Intelligence",
                kind: "detected",
                verified: false,
                title: `Historical precedent (${hint.confidenceScore}/100 confidence)`,
                detail: hint.inferredRecommendation?.summary || hint.reason,
                severity: "info",
                ticketId: hint.ticketId,
            });
        }
    }

    for (const inc of intelligenceData.correlatedIntelligence?.incidents ?? []) {
        const hint = [...(inc.distinctLocations ?? []), ...(inc.zones ?? [])].join(" ");
        addIfMatches(hint, inc.activeTicketIds, {
            module: "Campus Incident Intelligence",
            kind: "detected",
            verified: false,
            title: `${inc.title} (Priority ${inc.priorityScore}/100 · Confidence ${inc.combinedConfidenceScore}/100)`,
            detail: inc.recommendations?.[0] || inc.confidenceExplanation,
            severity: inc.priorityLevel,
        });
    }

    return signals;
}

/**
 * Build privacy-aware interactive Campus Map view model reusing store records,
 * Notice Radar announcements, registered locations, schematic coordinates,
 * confirmed staff facility statuses, and (for staff only) five intelligence modules.
 */
export function buildCampusMapModel({
    requests = [],
    dataAvailable = true,
    notices = [],
    isStaff = false,
    intelligenceData = null,
} = {}) {
    const positions = getMapPositions();
    const layoutState = readLayoutStorageState();
    const statusState = readFacilityStatusState();
    const list = Array.isArray(requests) ? requests : [];

    const ticketLocMap = new Map();
    const buckets = new Map();
    for (const loc of REGISTERED_LOCATIONS) {
        buckets.set(loc.code, {
            pending: 0,
            active: 0,
            critical: 0,
            resolved: 0,
            total: 0,
            sensitiveWithheld: 0,
            recurringFlag: false,
        });
    }

    let unmappedCount = 0;
    for (const req of list) {
        if (!req || typeof req !== "object") continue;
        const loc = matchTicketToRegisteredLocation(req);
        if (!loc) {
            unmappedCount++;
            continue;
        }
        if (req.id) ticketLocMap.set(String(req.id), loc.code);
        const bucket = buckets.get(loc.code);
        const sensitive = isSensitiveComplaint(req);

        // Students/public never receive aggregated room exposure for sensitive/personal complaints.
        if (!isStaff && sensitive) {
            bucket.sensitiveWithheld++;
            continue;
        }

        const status = String(req.review?.status ?? "new").toLowerCase();
        const combinedText = [req.subject, req.location, req.text].filter(Boolean).join(" ");
        const effPriority = String(req.review?.priority || priorityFor(combinedText)).toLowerCase();

        bucket.total++;
        if (status === "resolved") {
            bucket.resolved++;
        } else {
            if (status === "new") bucket.pending++;
            else bucket.active++;
            if (effPriority === "high") bucket.critical++;
        }
    }

    const activeNotices = Array.isArray(notices) ? notices : [];
    const locations = REGISTERED_LOCATIONS.map(loc => {
        const coords = positions[loc.code];
        const bucket = buckets.get(loc.code);
        const facilityDomains = statusState.byLocation[loc.code] ?? {};
        const confirmedEntries = Object.entries(facilityDomains);
        const hasConfirmedOutage = confirmedEntries.some(([, v]) => v.status === "outage");
        const hasConfirmedDegraded = confirmedEntries.some(([, v]) => v.status === "degraded" || v.status === "maintenance");

        const relevantNotices = activeNotices.filter(n => {
            if (n.targetCode && n.targetCode.toUpperCase() === loc.code) return true;
            if (n.targetScope === "building" && n.targetLabel.toLowerCase() === loc.building.toLowerCase()) return true;
            return n.targetScope === "campus";
        });

        const intelSignals = isStaff
            ? attachIntelligenceSignals(loc.code, loc, intelligenceData, ticketLocMap)
            : [];
        const hasRecurringPulse = isStaff && intelSignals.some(s => s.module.startsWith("Campus Pulse"));
        bucket.recurringFlag = hasRecurringPulse || (isStaff && bucket.total >= 3);

        // Coarse heatmap level only when shared local data is available.
        let heatLevel = "unavailable";
        if (dataAvailable) {
            if (bucket.critical > 0 || hasConfirmedOutage) heatLevel = "critical";
            else if (bucket.pending + bucket.active > 0 || hasConfirmedDegraded) heatLevel = "active";
            else if (bucket.resolved > 0) heatLevel = "resolved";
            else heatLevel = "clear";
        }

        return {
            ...loc,
            groupLabel: MAP_GROUP_LABELS[loc.type] ?? "Other Facilities",
            coords,
            dataAvailable,
            counts: dataAvailable
                ? {
                    pending: bucket.pending,
                    active: bucket.active,
                    critical: bucket.critical,
                    resolved: bucket.resolved,
                    total: bucket.total,
                    recurring: bucket.recurringFlag,
                }
                : null,
            heatLevel,
            facilityStatuses: facilityDomains,
            confirmedFacilityState: hasConfirmedOutage
                ? "outage"
                : (hasConfirmedDegraded ? "degraded" : (confirmedEntries.length ? "operational" : "unconfirmed")),
            notices: relevantNotices,
            intelligenceSignals: intelSignals,
        };
    });

    return {
        schematic: SCHEMATIC_CANVAS,
        zones: SCHEMATIC_ZONES,
        layoutState,
        statusState,
        dataAvailable,
        unmappedCount: isStaff ? unmappedCount : null,
        locations,
    };
}

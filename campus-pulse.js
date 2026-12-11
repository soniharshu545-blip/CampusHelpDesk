import { categories, categoryFor } from "./rules.js";

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const DEFAULT_EPISODE_GAP_MS = 12 * MS_PER_HOUR;

const CATEGORY_LABELS = Object.fromEntries(
    Object.entries(categories).map(([key, item]) => [key, item.label]),
);

const SUBDOMAIN_LABELS = {
    wifi_network: "Wi-Fi & Network",
    water: "Water Supply & Plumbing",
    electricity: "Electricity & Fixtures",
    hostel_mess: "Hostel & Mess",
    labs_equipment: "Labs & Equipment",
    portal_accounts: "Accounts & Portals",
    academics_exams: "Examinations",
    student_services: "Student Services",
    other: "Other",
};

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

const IST_DATE_FORMAT = new Intl.DateTimeFormat("en-CA", {
    year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Kolkata",
});

function toDayKey(ms) {
    return IST_DATE_FORMAT.format(new Date(ms));
}

function titleCase(word) {
    return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : "";
}

function classifyOperationalDetail(lower, category) {
    if (/\b(?:water(?:\s+supply)?|paani|water\s+cooler|cooler|tap|leak\w*|plumbing|pipe\w*|washroom|bathroom|toilet|drain)\b/.test(lower)) {
        const issueKey = /\bcooler\b/.test(lower)
            ? "water_cooler"
            : (/\b(?:tap|leak\w*|plumbing|pipe\w*|drain)\b/.test(lower) ? "plumbing_leak" : "water_supply");
        return { subDomain: "water", issueKey };
    }

    if (
        /\b(?:power\s+(?:outage|cut|failure|trip)|no\s+power|no\s+electricity|blackout|bijli|voltage|feeder|switchboard|socket|sparking|short[\s-]?circuit|lights?|fan|pankha|air\s+conditioner|geyser)\b/.test(lower)
        || (/\bsmoke\b/.test(lower) && /\b(?:switchboard|socket|electrical|panel|wiring)\b/.test(lower))
    ) {
        if (category === "lab" || /\blab(?:oratory)?\b/.test(lower)) {
            return { subDomain: "labs_equipment", issueKey: "lab_electrical" };
        }
        const issueKey = /\b(?:sparking|smoke|short[\s-]?circuit|switchboard|socket)\b/.test(lower)
            ? "electrical_hazard"
            : (/\b(?:fan|pankha|lights?|air\s+conditioner|geyser)\b/.test(lower) ? "fixture_electrical" : "power_outage");
        return { subDomain: "electricity", issueKey };
    }

    if (category === "network" || /\b(?:wi-?fi|internet|network|broadband|ethernet|router|lan|hotspot|connectivity)\b/.test(lower)) {
        const issueKey = /\b(?:verification\s+code|2fa|guest\s+(?:wi-?fi\s+)?pass(?:es)?|sponsor(?:'s)?\s+email|logged\s+into\s+wi-?fi\s+fine|captive\s+portal)\b/.test(lower)
            ? "wifi_auth"
            : "wifi_outage";
        return { subDomain: "wifi_network", issueKey };
    }

    if (category === "lab" || /\b(?:lab|laboratory|workstation|practical|microscope|oscilloscope|projector)\b/.test(lower)) {
        const issueKey = /\bprojector\b/.test(lower)
            ? "projector"
            : (/\b(?:access|batch|roster)\b/.test(lower) ? "lab_access" : "lab_equipment");
        return { subDomain: "labs_equipment", issueKey };
    }

    if (category === "accounts" || /\b(?:portal|account|fee|fees|receipt|scholarship|instalment|payment|refund|dues|challan)\b/.test(lower)) {
        const issueKey = /\b(?:portal|account|locked|login)\b/.test(lower) ? "portal_access" : "fee_receipt";
        return { subDomain: "portal_accounts", issueKey };
    }

    if (category === "exams" || /\b(?:exam|examination|hall\s+ticket|admit\s+card|timetable|roll\s+number|marksheet|revaluation|pariksha)\b/.test(lower)) {
        const issueKey = /\b(?:hall\s+ticket|admit\s+card)\b/.test(lower)
            ? "hall_ticket"
            : (/\b(?:timetable|room|seat)\b/.test(lower) ? "timetable_room" : "exam_form");
        return { subDomain: "academics_exams", issueKey };
    }

    if (category === "student" || /\b(?:id\s+card|student\s+office|bus\s+pass|bonafide|migration\s+certificate|transfer\s+certificate)\b/.test(lower)) {
        const issueKey = /\b(?:printer|ribbon)\b/.test(lower)
            ? "id_card_printer"
            : (/\bid\s+card\b/.test(lower) ? "id_card_record" : "student_docs");
        return { subDomain: "student_services", issueKey };
    }

    if (category === "residence" || /\b(?:hostel|mess|warden|laundry|lift|elevator|cupboard|khana)\b/.test(lower)) {
        const issueKey = /\b(?:vomiting|ulti|food\s+poisoning|sick|tabiyat)\b/.test(lower)
            ? "mess_illness"
            : (/\b(?:mess|menu|lunch|dinner|khana)\b/.test(lower)
                ? "mess_service"
                : (/\b(?:lift|elevator)\b/.test(lower) ? "lift" : (/\blaundry\b/.test(lower) ? "laundry" : "hostel_fixture")));
        return { subDomain: "hostel_mess", issueKey };
    }

    return { subDomain: "other", issueKey: "general" };
}

function extractLocationScope(location, subject, text) {
    const source = [location, text, subject].filter(Boolean).join(" ").trim();
    if (!source) {
        return {
            hasLocation: false,
            zoneKey: null, zoneLabel: "",
            floorKey: null, floorLabel: "",
            locationKey: null, locationLabel: "",
            roomKey: null, isGenericHostel: false,
        };
    }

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

    const floorMatch = source.match(/\b((?:ground|first|second|third|fourth|\d+(?:st|nd|rd|th))\s+floor)\b/i);
    let floorToken = null;
    let floorLabelPart = "";
    if (floorMatch) {
        const parts = floorMatch[1].replace(/\s+/g, " ").trim().split(" ");
        floorToken = parts.join("_").toLowerCase();
        floorLabelPart = `${titleCase(parts[0])} ${parts.slice(1).join(" ").toLowerCase()}`;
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

    if (!zoneKey && roomKey) {
        zoneKey = roomKey.startsWith("lab_") ? "academic_labs" : roomKey;
        zoneLabel = roomKey.startsWith("lab_") ? "Academic Labs" : roomLabel;
    }

    if (!zoneKey && !floorToken && !roomKey) {
        return {
            hasLocation: false,
            zoneKey: null, zoneLabel: "",
            floorKey: null, floorLabel: "",
            locationKey: null, locationLabel: "",
            roomKey: null, isGenericHostel: false,
        };
    }

    const floorKey = floorToken ? `${zoneKey ?? "campus"}:${floorToken}` : null;
    const floorLabel = floorToken ? `${zoneLabel ? zoneLabel + " " : ""}${floorLabelPart}` : "";

    let locationKey = zoneKey;
    let locationLabel = zoneLabel;
    if (roomKey) {
        locationKey = zoneKey && zoneKey !== roomKey ? `${zoneKey}:${roomKey}` : roomKey;
        locationLabel = zoneLabel && zoneLabel !== roomLabel ? `${zoneLabel} ${roomLabel}` : roomLabel;
    } else if (floorKey) {
        locationKey = floorKey;
        locationLabel = floorLabel;
    }

    return {
        hasLocation: Boolean(locationKey),
        zoneKey,
        zoneLabel,
        floorKey,
        floorLabel,
        locationKey,
        locationLabel,
        roomKey,
        isGenericHostel,
    };
}

function normalizeReporterKey(request) {
    const studentId = String(request?.studentId ?? "").trim().toLowerCase();
    if (studentId) return `id:${studentId}`;
    const sender = String(request?.sender ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    if (sender) return `sender:${sender}`;
    return `ticket:${String(request?.id ?? "")}`;
}

/**
 * Normalize requests safely without mutating inputs or failing on malformed records.
 */
export function normalizePulseRecords(requests, options = {}) {
    if (!Array.isArray(requests)) {
        return {
            records: [],
            referenceMs: null,
            dataQuality: {
                totalRequests: 0,
                validRecordCount: 0,
                validTimestampCount: 0,
                missingTimestampCount: 0,
                locatedCount: 0,
                missingLocationCount: 0,
                spanDays: 0,
                distinctCalendarDays: 0,
                sufficientForRecurrence: false,
                sufficientForTrends: false,
                sufficientForHotspots: false,
                warnings: ["No complaint array provided."],
            },
        };
    }

    const records = [];
    let validRecordCount = 0;
    let validTimestampCount = 0;
    let missingTimestampCount = 0;
    let locatedCount = 0;
    let missingLocationCount = 0;
    let minMs = Infinity;
    let maxMs = -Infinity;
    const daySet = new Set();

    for (const req of requests) {
        if (!req || typeof req !== "object") continue;
        const subject = typeof req.subject === "string" ? req.subject.trim() : "";
        const location = typeof req.location === "string" ? req.location.trim() : "";
        const text = typeof req.text === "string" ? req.text.trim() : "";
        const combined = [subject, location, text].filter(Boolean).join(" ").trim();
        if (!combined) continue;

        validRecordCount++;
        const parsedMs = Date.parse(req.receivedAt ?? "");
        const hasValidTime = !Number.isNaN(parsedMs);
        if (hasValidTime) {
            validTimestampCount++;
            if (parsedMs < minMs) minMs = parsedMs;
            if (parsedMs > maxMs) maxMs = parsedMs;
            daySet.add(toDayKey(parsedMs));
        } else {
            missingTimestampCount++;
        }

        const category = req.review?.category || categoryFor(combined);
        const { subDomain, issueKey } = classifyOperationalDetail(combined.toLowerCase(), category);
        const scope = extractLocationScope(location, subject, text);
        if (scope.hasLocation) locatedCount++;
        else missingLocationCount++;

        const status = String(req.review?.status ?? req.status ?? "new").toLowerCase();
        records.push({
            id: String(req.id ?? `ITEM-${validRecordCount}`),
            category,
            subDomain,
            issueKey,
            hasValidTime,
            receivedMs: hasValidTime ? parsedMs : null,
            dayKey: hasValidTime ? toDayKey(parsedMs) : null,
            resolved: status === "resolved",
            reporterKey: normalizeReporterKey(req),
            ...scope,
        });
    }

    // Merge generic "Hostel Room 217" with named "<Name> Hostel Room 217" when a named hostel exists for the same room.
    const namedRoomMap = new Map();
    for (const rec of records) {
        if (!rec.isGenericHostel && rec.zoneKey?.endsWith("_hostel") && rec.roomKey) {
            namedRoomMap.set(rec.roomKey, {
                zoneKey: rec.zoneKey,
                zoneLabel: rec.zoneLabel,
                locationKey: rec.locationKey,
                locationLabel: rec.locationLabel,
                floorKey: rec.floorKey && rec.floorKey.startsWith(rec.zoneKey) ? rec.floorKey : null,
            });
        }
    }
    for (const rec of records) {
        if (rec.isGenericHostel && rec.roomKey && namedRoomMap.has(rec.roomKey)) {
            const target = namedRoomMap.get(rec.roomKey);
            rec.zoneKey = target.zoneKey;
            rec.zoneLabel = target.zoneLabel;
            rec.locationKey = target.locationKey;
            rec.locationLabel = target.locationLabel;
        }
    }

    const explicitRef = options.referenceDate !== undefined ? Date.parse(options.referenceDate) : NaN;
    const referenceMs = !Number.isNaN(explicitRef)
        ? explicitRef
        : (validTimestampCount > 0 ? maxMs : null);

    const spanDays = validTimestampCount >= 2 ? Number(((maxMs - minMs) / MS_PER_DAY).toFixed(2)) : 0;
    const distinctLocationSet = new Set(records.filter(r => r.hasLocation).map(r => r.locationKey));
    const windowDays = options.windowDays ?? 7;

    const sufficientForRecurrence = validTimestampCount >= 2 && spanDays >= 2;
    const sufficientForTrends = validTimestampCount >= 8 && spanDays >= Math.min(windowDays, 4);
    const sufficientForHotspots = locatedCount >= 6 && distinctLocationSet.size >= 2;

    const warnings = [];
    if (missingTimestampCount > 0) {
        warnings.push(`${missingTimestampCount} record(s) lacked valid timestamps and were excluded from time-window trends.`);
    }
    if (missingLocationCount > 0) {
        warnings.push(`${missingLocationCount} record(s) lacked location details and were excluded from spatial hotspot rankings.`);
    }
    if (!sufficientForRecurrence) {
        warnings.push("Complaint history spans less than 2 days; multi-day recurring problem detection is suppressed.");
    }
    if (!sufficientForTrends) {
        warnings.push("Insufficient multi-day complaint volume/span for reliable trend or rising-issue detection.");
    }
    if (!sufficientForHotspots) {
        warnings.push("Fewer than 6 located complaints across 2+ locations; spatial hotspot analysis is suppressed.");
    }

    return {
        records,
        referenceMs,
        dataQuality: {
            totalRequests: requests.length,
            validRecordCount,
            validTimestampCount,
            missingTimestampCount,
            locatedCount,
            missingLocationCount,
            spanDays,
            distinctCalendarDays: daySet.size,
            sufficientForRecurrence,
            sufficientForTrends,
            sufficientForHotspots,
            warnings,
        },
    };
}

/**
 * Collapse duplicate reports for the same (locationKey, issueKey) within episodeGapMs (default 12h)
 * into consolidated incident episodes while preserving raw counts and resolved/unresolved tally.
 */
export function deduplicateEpisodes(records, episodeGapMs = DEFAULT_EPISODE_GAP_MS) {
    const dated = records.filter(r => r.hasValidTime);
    const groups = new Map();

    for (const rec of dated) {
        const groupKey = `${rec.locationKey ?? "unlocated"}::${rec.issueKey}`;
        if (!groups.has(groupKey)) groups.set(groupKey, []);
        groups.get(groupKey).push(rec);
    }

    const episodes = [];
    let counter = 1;
    for (const list of groups.values()) {
        list.sort((a, b) => a.receivedMs - b.receivedMs);
        let current = null;

        for (const rec of list) {
            if (!current || rec.receivedMs - current.startMs > episodeGapMs) {
                if (current) episodes.push(finalizeEpisode(current));
                current = {
                    episodeId: `EP-${counter++}`,
                    category: rec.category,
                    subDomain: rec.subDomain,
                    issueKey: rec.issueKey,
                    hasLocation: rec.hasLocation,
                    zoneKey: rec.zoneKey,
                    zoneLabel: rec.zoneLabel,
                    floorKey: rec.floorKey,
                    floorLabel: rec.floorLabel,
                    locationKey: rec.locationKey,
                    locationLabel: rec.locationLabel,
                    startMs: rec.receivedMs,
                    endMs: rec.receivedMs,
                    dayKeys: new Set([rec.dayKey]),
                    ticketIds: [rec.id],
                    reporterKeys: new Set([rec.reporterKey]),
                    resolvedCount: rec.resolved ? 1 : 0,
                    unresolvedCount: rec.resolved ? 0 : 1,
                    rawTicketCount: 1,
                };
            } else {
                current.endMs = Math.max(current.endMs, rec.receivedMs);
                current.dayKeys.add(rec.dayKey);
                current.ticketIds.push(rec.id);
                current.reporterKeys.add(rec.reporterKey);
                if (rec.resolved) current.resolvedCount++;
                else current.unresolvedCount++;
                current.rawTicketCount++;
            }
        }
        if (current) episodes.push(finalizeEpisode(current));
    }

    return episodes.sort((a, b) => a.startMs - b.startMs);
}

function finalizeEpisode(ep) {
    return {
        ...ep,
        dayKeys: [...ep.dayKeys],
        uniqueReporters: ep.reporterKeys.size,
        resolved: ep.unresolvedCount === 0,
    };
}

/**
 * Detect problems recurring at the same location/area over multiple days/weeks.
 */
export function detectRecurringProblems(episodes, dataQuality, options = {}) {
    if (!dataQuality?.sufficientForRecurrence) return [];

    const minEpisodes = options.minRecurringEpisodes ?? 3;
    const minDistinctDays = options.minRecurringDays ?? 2;
    const minSpanDays = options.minRecurringSpanDays ?? 2;

    const groups = new Map();
    for (const ep of episodes) {
        if (!ep.hasLocation) continue;
        const key = `${ep.locationKey}::${ep.issueKey}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(ep);
    }

    const findings = [];
    for (const list of groups.values()) {
        const daySet = new Set();
        const reporterSet = new Set();
        const ticketIds = [];
        let rawTicketCount = 0;
        let resolvedTickets = 0;
        let unresolvedTickets = 0;

        for (const ep of list) {
            for (const d of ep.dayKeys) daySet.add(d);
            for (const r of ep.reporterKeys) reporterSet.add(r);
            ticketIds.push(...ep.ticketIds);
            rawTicketCount += ep.rawTicketCount;
            resolvedTickets += ep.resolvedCount;
            unresolvedTickets += ep.unresolvedCount;
        }

        const firstMs = list[0].startMs;
        const lastMs = list[list.length - 1].endMs;
        const spanDays = Number(((lastMs - firstMs) / MS_PER_DAY).toFixed(2));
        const episodeCount = list.length;
        const distinctDays = daySet.size;

        if (distinctDays < minDistinctDays || spanDays < minSpanDays) continue;

        let confidence = null;
        if (episodeCount >= 4 && distinctDays >= 3 && spanDays >= 3) confidence = "high";
        else if (episodeCount >= minEpisodes && distinctDays >= minDistinctDays) confidence = "moderate";
        else if (episodeCount === 2 && spanDays >= 3) confidence = "low";
        else continue;

        const sample = list[0];
        const statusNote = `${resolvedTickets} resolved, ${unresolvedTickets} currently open`;
        findings.push({
            location: sample.locationLabel,
            zone: sample.zoneLabel,
            category: sample.category,
            categoryLabel: CATEGORY_LABELS[sample.category] ?? sample.category,
            subDomain: sample.subDomain,
            subDomainLabel: SUBDOMAIN_LABELS[sample.subDomain] ?? sample.subDomain,
            issueKey: sample.issueKey,
            episodeCount,
            rawTicketCount,
            distinctDays,
            estimatedUniqueReporters: reporterSet.size,
            resolvedCount: resolvedTickets,
            unresolvedCount: unresolvedTickets,
            firstSeen: new Date(firstMs).toISOString(),
            lastSeen: new Date(lastMs).toISOString(),
            spanDays,
            confidence,
            ticketIds,
            explanation: confidence === "low"
                ? `Early recurring signal: 2 separate ${SUBDOMAIN_LABELS[sample.subDomain]} episodes at ${sample.locationLabel} across ${spanDays} days (${statusNote}). Monitor before escalating.`
                : `${episodeCount} separate ${SUBDOMAIN_LABELS[sample.subDomain]} episodes (${rawTicketCount} total reports) at ${sample.locationLabel} across ${distinctDays} days over a ${spanDays}-day span (${statusNote}).`,
        });
    }

    const rank = { high: 3, moderate: 2, low: 1 };
    return findings.sort((a, b) => rank[b.confidence] - rank[a.confidence] || b.episodeCount - a.episodeCount);
}

function median(values) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function collectHotspotsAtLevel(locatedEpisodes, level, keyField, labelField) {
    const groups = new Map();
    let totalLevelEpisodes = 0;

    for (const ep of locatedEpisodes) {
        const key = ep[keyField];
        const label = ep[labelField];
        if (!key || !label) continue;
        if (level === "location" && key === ep.zoneKey && !ep.roomKey) continue;
        totalLevelEpisodes++;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(ep);
    }

    if (groups.size < 2 || totalLevelEpisodes === 0) return [];
    const peerCounts = [...groups.values()].map(list => list.length);
    const med = median(peerCounts);

    const hotspots = [];
    for (const [key, list] of groups.entries()) {
        const episodeCount = list.length;
        const sharePercent = Math.round((episodeCount / totalLevelEpisodes) * 100);
        const relativeFactor = Number((episodeCount / Math.max(med, 1)).toFixed(2));
        const issueSet = new Set(list.map(e => e.issueKey));
        const daySet = new Set(list.flatMap(e => e.dayKeys));

        const qualifies = level === "zone"
            ? (episodeCount >= 4 && (sharePercent >= 30 || relativeFactor >= 1.8))
            : (episodeCount >= 3 && (issueSet.size >= 2 || daySet.size >= 2 || relativeFactor >= 2.0));
        if (!qualifies) continue;

        let rawTicketCount = 0;
        let resolvedCount = 0;
        let unresolvedCount = 0;
        const ticketIds = [];
        const categoryCounts = new Map();
        const subDomainCounts = new Map();

        for (const ep of list) {
            rawTicketCount += ep.rawTicketCount;
            resolvedCount += ep.resolvedCount;
            unresolvedCount += ep.unresolvedCount;
            ticketIds.push(...ep.ticketIds);
            categoryCounts.set(ep.category, (categoryCounts.get(ep.category) ?? 0) + 1);
            subDomainCounts.set(ep.subDomain, (subDomainCounts.get(ep.subDomain) ?? 0) + 1);
        }

        const topCategories = [...categoryCounts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([cat, count]) => ({ category: cat, label: CATEGORY_LABELS[cat] ?? cat, episodes: count }));
        const topSubDomains = [...subDomainCounts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([sub, count]) => ({ subDomain: sub, label: SUBDOMAIN_LABELS[sub] ?? sub, episodes: count }));

        const confidence = (episodeCount >= 5 || relativeFactor >= 2.5) ? "high" : "moderate";
        const label = list[0][labelField];

        hotspots.push({
            level,
            locationKey: key,
            locationLabel: label,
            episodeCount,
            rawTicketCount,
            distinctDays: daySet.size,
            distinctIssueTypes: issueSet.size,
            sharePercent,
            relativeFactor,
            confidence,
            topCategories,
            topSubDomains,
            resolvedCount,
            unresolvedCount,
            ticketIds,
            explanation: `${label} accounts for ${episodeCount} complaint episodes (${rawTicketCount} total tickets, ${sharePercent}% of located ${level} episodes; ${relativeFactor}x median).`,
        });
    }

    return hotspots.sort((a, b) => b.episodeCount - a.episodeCount || b.sharePercent - a.sharePercent);
}

/**
 * Identify buildings/zones, floors, and rooms with concentrated complaint episodes.
 */
export function detectHotspots(episodes, dataQuality, options = {}) {
    if (!dataQuality?.sufficientForHotspots) return [];

    const maxDays = options.hotspotWindowDays ?? 30;
    const refMs = options.referenceMs ?? null;
    const scoped = refMs !== null
        ? episodes.filter(ep => refMs - ep.endMs <= maxDays * MS_PER_DAY)
        : episodes;
    const located = scoped.filter(ep => ep.hasLocation);
    if (!located.length) return [];

    return [
        ...collectHotspotsAtLevel(located, "zone", "zoneKey", "zoneLabel"),
        ...collectHotspotsAtLevel(located, "floor", "floorKey", "floorLabel"),
        ...collectHotspotsAtLevel(located, "location", "locationKey", "locationLabel"),
    ];
}

function summarizeTrendBucket(episodes, bucketKey, labelMap, recentStartMs, baselineStartMs, referenceMs, sufficient) {
    const groups = new Map();
    let totalRecentEpisodes = 0;

    for (const ep of episodes) {
        const key = ep[bucketKey];
        if (!groups.has(key)) {
            groups.set(key, { totalEpisodes: 0, totalTickets: 0, baselineCount: 0, recentCount: 0, recentDays: new Set(), recentTicketIds: [] });
        }
        const entry = groups.get(key);
        entry.totalEpisodes++;
        entry.totalTickets += ep.rawTicketCount;

        if (referenceMs !== null) {
            if (ep.startMs > recentStartMs && ep.startMs <= referenceMs) {
                entry.recentCount++;
                totalRecentEpisodes++;
                for (const d of ep.dayKeys) entry.recentDays.add(d);
                entry.recentTicketIds.push(...ep.ticketIds);
            } else if (ep.startMs > baselineStartMs && ep.startMs <= recentStartMs) {
                entry.baselineCount++;
            }
        }
    }

    const results = {};
    for (const [key, entry] of groups.entries()) {
        const delta = entry.recentCount - entry.baselineCount;
        const growthRatio = Number((entry.recentCount / Math.max(entry.baselineCount, 1)).toFixed(2));
        const recentDistinctDays = entry.recentDays.size;

        let direction = "insufficient-data";
        if (sufficient) {
            if (entry.recentCount >= 3 && delta >= 2 && growthRatio >= 1.5 && recentDistinctDays >= 2) {
                direction = "rising";
            } else if (entry.baselineCount >= 3 && delta <= -2 && entry.baselineCount / Math.max(entry.recentCount, 1) >= 1.5) {
                direction = "declining";
            } else {
                direction = "stable";
            }
        }

        results[key] = {
            key,
            label: labelMap[key] ?? key,
            totalEpisodes: entry.totalEpisodes,
            totalTickets: entry.totalTickets,
            baselineCount: entry.baselineCount,
            recentCount: entry.recentCount,
            delta,
            growthRatio,
            recentDistinctDays,
            shareOfRecentPercent: totalRecentEpisodes > 0 ? Math.round((entry.recentCount / totalRecentEpisodes) * 100) : 0,
            direction,
            recentTicketIds: entry.recentTicketIds,
        };
    }

    return results;
}

/**
 * Compute complaint trends for core categories and operational sub-domains.
 */
export function analyzeCategoryTrends(episodes, dataQuality, referenceMs, options = {}) {
    const windowDays = options.windowDays ?? 7;
    const windowMs = windowDays * MS_PER_DAY;
    const recentStartMs = referenceMs !== null ? referenceMs - windowMs : 0;
    const baselineStartMs = referenceMs !== null ? referenceMs - 2 * windowMs : 0;
    const sufficient = Boolean(dataQuality?.sufficientForTrends && referenceMs !== null);

    return {
        windowDays,
        sufficientForTrends: sufficient,
        categories: summarizeTrendBucket(episodes, "category", CATEGORY_LABELS, recentStartMs, baselineStartMs, referenceMs, sufficient),
        subDomains: summarizeTrendBucket(episodes, "subDomain", SUBDOMAIN_LABELS, recentStartMs, baselineStartMs, referenceMs, sufficient),
    };
}

/**
 * Identify categories, operational sub-domains, and locations with rising frequency.
 */
export function detectRisingIssues(episodes, categoryTrends, dataQuality, referenceMs, options = {}) {
    if (!dataQuality?.sufficientForTrends || referenceMs === null) return [];

    const windowDays = categoryTrends.windowDays ?? (options.windowDays ?? 7);
    const windowMs = windowDays * MS_PER_DAY;
    const recentStartMs = referenceMs - windowMs;
    const baselineStartMs = referenceMs - 2 * windowMs;

    const rising = [];

    for (const item of Object.values(categoryTrends.categories)) {
        if (item.direction === "rising") {
            rising.push({
                kind: "category",
                key: item.key,
                label: item.label,
                baselineCount: item.baselineCount,
                recentCount: item.recentCount,
                delta: item.delta,
                growthRatio: item.growthRatio,
                recentDistinctDays: item.recentDistinctDays,
                windowDays,
                ticketIds: item.recentTicketIds,
                explanation: `${item.label} complaints rose from ${item.baselineCount} episode(s) in the prior ${windowDays}d to ${item.recentCount} episodes across ${item.recentDistinctDays} days in the recent ${windowDays}d (+${item.delta}).`,
            });
        }
    }

    for (const item of Object.values(categoryTrends.subDomains)) {
        if (item.direction === "rising") {
            rising.push({
                kind: "subDomain",
                key: item.key,
                label: item.label,
                baselineCount: item.baselineCount,
                recentCount: item.recentCount,
                delta: item.delta,
                growthRatio: item.growthRatio,
                recentDistinctDays: item.recentDistinctDays,
                windowDays,
                ticketIds: item.recentTicketIds,
                explanation: `${item.label} issues rose from ${item.baselineCount} episode(s) in the prior ${windowDays}d to ${item.recentCount} episodes across ${item.recentDistinctDays} days in the recent ${windowDays}d (+${item.delta}).`,
            });
        }
    }

    // Location-level rising checks (zone + specific location)
    const locBuckets = new Map();
    for (const ep of episodes) {
        if (!ep.hasLocation) continue;
        for (const [key, label] of [[ep.zoneKey, ep.zoneLabel], [ep.locationKey, ep.locationLabel]]) {
            if (!key || !label) continue;
            if (!locBuckets.has(key)) {
                locBuckets.set(key, { key, label, baselineCount: 0, recentCount: 0, recentDays: new Set(), ticketIds: [] });
            }
            const b = locBuckets.get(key);
            if (ep.startMs > recentStartMs && ep.startMs <= referenceMs) {
                b.recentCount++;
                for (const d of ep.dayKeys) b.recentDays.add(d);
                b.ticketIds.push(...ep.ticketIds);
            } else if (ep.startMs > baselineStartMs && ep.startMs <= recentStartMs) {
                b.baselineCount++;
            }
        }
    }

    for (const b of locBuckets.values()) {
        const delta = b.recentCount - b.baselineCount;
        const growthRatio = Number((b.recentCount / Math.max(b.baselineCount, 1)).toFixed(2));
        const recentDistinctDays = b.recentDays.size;
        if (b.recentCount >= 3 && delta >= 2 && growthRatio >= 1.5 && recentDistinctDays >= 2) {
            rising.push({
                kind: "location",
                key: b.key,
                label: b.label,
                baselineCount: b.baselineCount,
                recentCount: b.recentCount,
                delta,
                growthRatio,
                recentDistinctDays,
                windowDays,
                ticketIds: [...new Set(b.ticketIds)],
                explanation: `Complaints at ${b.label} rose from ${b.baselineCount} episode(s) in the prior ${windowDays}d to ${b.recentCount} episodes across ${recentDistinctDays} days in the recent ${windowDays}d (+${delta}).`,
            });
        }
    }

    return rising.sort((a, b) => b.delta - a.delta || b.recentCount - a.recentCount);
}

function suggestionTextFor(subDomain, targetLabel, summaryLine) {
    switch (subDomain) {
    case "wifi_network":
        return `Evidence shows ${summaryLine} at ${targetLabel}. Consider scheduling a preventive inspection of the local access point, PoE switch port, and uplink cabling.`;
    case "water":
        return `Evidence shows ${summaryLine} at ${targetLabel}. Consider preventive inspection of the water supply valve, pipeline, booster pump, or cooler unit.`;
    case "electricity":
        return `Evidence shows ${summaryLine} at ${targetLabel}. Consider preventive electrical audit of switchboards, circuit breakers, and fixture load.`;
    case "labs_equipment":
        return `Evidence shows ${summaryLine} at ${targetLabel}. Consider auditing lab power sockets, workstations, and equipment before scheduled practical sessions.`;
    case "portal_accounts":
        return `Evidence shows ${summaryLine} for ${targetLabel}. Consider reviewing portal server capacity, authentication logs, and receipt generation workflows.`;
    case "academics_exams":
        return `Evidence shows ${summaryLine} for ${targetLabel}. Consider verifying Exam Cell portal synchronization and timetable/hall-ticket publishing ahead of deadlines.`;
    default:
        return `Evidence shows ${summaryLine} at ${targetLabel}. Consider scheduling a preventive maintenance review with the responsible campus team.`;
    }
}

/**
 * Generate non-assertive, evidence-backed preventive maintenance suggestions.
 */
export function buildMaintenanceSuggestions({ recurringProblems = [], hotspots = [], risingIssues = [] }) {
    const suggestions = [];
    const coveredTargets = new Set();

    for (const rec of recurringProblems) {
        if (rec.confidence === "low") continue;
        const dedupKey = `${rec.location.toLowerCase()}::${rec.subDomain}`;
        coveredTargets.add(dedupKey);
        const summary = `${rec.episodeCount} separate ${rec.subDomainLabel} episodes across ${rec.distinctDays} days (${rec.resolvedCount} resolved, ${rec.unresolvedCount} open)`;
        suggestions.push({
            source: "recurring",
            target: rec.location,
            subDomain: rec.subDomain,
            category: rec.category,
            confidence: rec.confidence,
            suggestion: suggestionTextFor(rec.subDomain, rec.location, summary),
            evidence: {
                episodeCount: rec.episodeCount,
                rawTicketCount: rec.rawTicketCount,
                distinctDays: rec.distinctDays,
                spanDays: rec.spanDays,
                resolvedCount: rec.resolvedCount,
                unresolvedCount: rec.unresolvedCount,
                ticketIds: rec.ticketIds,
            },
            verified: false,
        });
    }

    for (const spot of hotspots) {
        const primarySub = spot.topSubDomains[0]?.subDomain ?? "other";
        const primaryCat = spot.topCategories[0]?.category ?? "other";
        const dedupKey = `${spot.locationLabel.toLowerCase()}::${primarySub}`;
        if (coveredTargets.has(dedupKey)) continue;
        coveredTargets.add(dedupKey);
        const summary = `${spot.episodeCount} complaint episodes (${spot.sharePercent}% of located ${spot.level} traffic)`;
        suggestions.push({
            source: "hotspot",
            target: spot.locationLabel,
            subDomain: primarySub,
            category: primaryCat,
            confidence: spot.confidence,
            suggestion: suggestionTextFor(primarySub, spot.locationLabel, summary),
            evidence: {
                episodeCount: spot.episodeCount,
                rawTicketCount: spot.rawTicketCount,
                distinctDays: spot.distinctDays,
                sharePercent: spot.sharePercent,
                resolvedCount: spot.resolvedCount,
                unresolvedCount: spot.unresolvedCount,
                ticketIds: spot.ticketIds,
            },
            verified: false,
        });
    }

    for (const item of risingIssues) {
        if (item.kind === "category") continue;
        const dedupKey = `${item.label.toLowerCase()}::${item.key}`;
        if (coveredTargets.has(dedupKey)) continue;
        const subDomain = item.kind === "subDomain" ? item.key : "other";
        const summary = `volume rising from ${item.baselineCount} to ${item.recentCount} episodes in ${item.windowDays} days`;
        suggestions.push({
            source: "rising",
            target: item.label,
            subDomain,
            category: subDomain,
            confidence: "moderate",
            suggestion: suggestionTextFor(subDomain, item.label, summary),
            evidence: {
                baselineCount: item.baselineCount,
                recentCount: item.recentCount,
                delta: item.delta,
                growthRatio: item.growthRatio,
                recentDistinctDays: item.recentDistinctDays,
                windowDays: item.windowDays,
                ticketIds: item.ticketIds,
            },
            verified: false,
        });
    }

    return suggestions;
}

/**
 * Analyze longer-term Campus Helpdesk history for recurring problems, spatial hotspots,
 * category trends, rising issues, and preventive maintenance recommendations.
 */
export function analyzeCampusPulse(requests, options = {}) {
    const episodeGapMs = options.episodeGapMs ?? DEFAULT_EPISODE_GAP_MS;
    const { records, referenceMs, dataQuality } = normalizePulseRecords(requests, options);
    const episodes = deduplicateEpisodes(records, episodeGapMs);

    const recurringProblems = detectRecurringProblems(episodes, dataQuality, options);
    const hotspots = detectHotspots(episodes, dataQuality, { ...options, referenceMs });
    const categoryTrends = analyzeCategoryTrends(episodes, dataQuality, referenceMs, options);
    const risingIssues = detectRisingIssues(episodes, categoryTrends, dataQuality, referenceMs, options);
    const maintenanceSuggestions = buildMaintenanceSuggestions({ recurringProblems, hotspots, risingIssues });

    return {
        dataQuality,
        summary: {
            totalEpisodes: episodes.length,
            recurringCount: recurringProblems.length,
            hotspotCount: hotspots.length,
            risingCount: risingIssues.length,
            suggestionCount: maintenanceSuggestions.length,
        },
        recurringProblems,
        hotspots,
        categoryTrends,
        risingIssues,
        maintenanceSuggestions,
    };
}

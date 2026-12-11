import { categoryFor } from "./rules.js";

const MS_PER_HOUR = 60 * 60 * 1000;

const SYMPTOM_DEFINITIONS = {
    network_outage: {
        label: "Network / Wi-Fi connectivity outage",
        windowMs: 6 * MS_PER_HOUR,
        requiresLocations: true,
        multiZoneHypothesis: "Possible shared campus network backbone, core switch, DNS/DHCP, or ISP outage affecting multiple campus zones. Unverified hypothesis — verify core link and controller status before dispatching separate room visits.",
        buildingHypothesis: zone => `Possible building-level Wi-Fi controller, access switch, or uplink fault in ${zone}. Unverified hypothesis — inspect shared uplink/switch before checking individual rooms.`,
        recommendedCheck: "Verify core network/ISP status, campus Wi-Fi controller, and distribution switches before room-level troubleshooting.",
    },
    network_auth: {
        label: "Network login / authentication issue",
        windowMs: 6 * MS_PER_HOUR,
        requiresLocations: true,
        multiZoneHypothesis: "Possible shared campus Wi-Fi authentication server, captive portal, or guest-pass service disruption. Unverified hypothesis — inspect authentication services before reconfiguring individual devices.",
        buildingHypothesis: zone => `Possible shared Wi-Fi captive portal or local authentication issue in ${zone}. Unverified hypothesis — check captive portal reachability and RADIUS/auth logs.`,
        recommendedCheck: "Inspect Wi-Fi authentication server, captive portal service, and guest-pass configuration.",
    },
    water_outage: {
        label: "Water supply disruption",
        windowMs: 24 * MS_PER_HOUR,
        requiresLocations: true,
        multiZoneHypothesis: "Possible shared campus water main, booster pump, or supply line disruption across multiple zones. Unverified hypothesis — inspect main supply valves and pump status.",
        buildingHypothesis: zone => `Possible shared water pipeline, pump, or overhead tank disruption in ${zone}. Unverified hypothesis — inspect main building valve, tank level, and pump status.`,
        recommendedCheck: "Inspect main water supply valves, overhead tank levels, and booster pumps across affected areas.",
    },
    power_electrical: {
        label: "Electrical / power disruption",
        windowMs: 6 * MS_PER_HOUR,
        requiresLocations: true,
        multiZoneHypothesis: "Possible shared campus power feeder, substation trip, or voltage instability across multiple zones. Unverified hypothesis — coordinate with electrical maintenance and safety staff immediately.",
        buildingHypothesis: zone => `Possible shared floor/building distribution panel, breaker, or phase fault in ${zone}. Unverified hypothesis — isolate affected circuits if hazardous and inspect distribution panel.`,
        recommendedCheck: "Coordinate with electrical maintenance to inspect main distribution panels, breakers, and power supply.",
    },
    portal_outage: {
        label: "Campus portal service disruption",
        windowMs: 6 * MS_PER_HOUR,
        requiresLocations: false,
        multiZoneHypothesis: "Possible shared college/fees/student portal server, database, or login service outage. Unverified hypothesis — inspect portal service health and server logs.",
        buildingHypothesis: () => "Possible shared campus portal outage affecting multiple users. Unverified hypothesis — verify portal server health and authentication backend.",
        recommendedCheck: "Check portal web/application server status, login backend, and recent deployment or certificate changes.",
    },
    mess_illness: {
        label: "Potential food or water-related illness cluster",
        windowMs: 24 * MS_PER_HOUR,
        requiresLocations: true,
        multiZoneHypothesis: "Possible shared food or drinking-water contamination affecting students across multiple campus locations. Unverified hypothesis — prioritize student medical check and inspect source immediately.",
        buildingHypothesis: zone => `Possible shared food or drinking-water contamination linked to ${zone}. Unverified hypothesis — prioritize student medical check, warden alert, and water/food inspection.`,
        recommendedCheck: "Prioritize medical support for affected students and immediately inspect shared mess food/water sources.",
    },
    exam_systemic: {
        label: "Examination schedule / hall-ticket system issue",
        windowMs: 24 * MS_PER_HOUR,
        requiresLocations: false,
        multiZoneHypothesis: "Possible shared exam-portal publishing, hall-ticket generation, or timetable synchronization error affecting multiple students. Unverified hypothesis — verify Exam Cell portal records.",
        buildingHypothesis: () => "Possible shared examination record or timetable publishing discrepancy. Unverified hypothesis — verify master schedule and portal export with Exam Cell.",
        recommendedCheck: "Verify Exam Cell portal publishing status, hall-ticket batch generation, and official timetable records.",
    },
};

const PERSONAL_EXCLUSION_PATTERNS = [
    /\b(?:cupboard|locker|almirah)\b/,
    /\bkey\s+(?:no\s+longer\s+turns|stuck|lost)\b/,
    /\bid\s+card\b.*\b(?:photo|dark|spelling|typo|replacement|name)\b/,
    /\b(?:bus\s+pass|bonafide|migration\s+certificate|transfer\s+certificate)\b/,
    /\b(?:father'?s\s+name|typo|separate\s+entry)\b/,
    /\b(?:lost\s+my|umbrella|borrow\s+(?:two\s+)?chairs|courier|auditorium\s+for)\b/,
    /\b(?:menu\s+board|poha|upma|old\s+lunch\s+list|evening\s+batch)\b/,
    /\b(?:inventory\s+list|large\s+screen|smaller\s+workstation|mice)\b/,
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

function titleCase(word) {
    return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : "";
}

function classifySymptom(combinedLower) {
    if (!combinedLower) return null;
    if (PERSONAL_EXCLUSION_PATTERNS.some(pattern => pattern.test(combinedLower))) {
        return null;
    }

    if (
        /\b(?:vomiting|ulti|food\s+poisoning|behosh|unconscious|fainted)\b/.test(combinedLower)
        || (/\b(?:sick|ill|tabiyat|beemar)\b/.test(combinedLower)
            && /\b(?:mess|khana|food|water|paani|hostel)\b/.test(combinedLower)
            && !/\bwas\s+sick\s+yesterday\b/.test(combinedLower))
    ) {
        return "mess_illness";
    }

    if (
        /\b(?:power\s+(?:outage|cut|failure|trip)|no\s+power|no\s+electricity|blackout|bijli\s+(?:nahi|gayi|chali|cut)|voltage\s+(?:fluctuat\w*|drop|surge)|feeder\s+trip)\b/.test(combinedLower)
        || (/\b(?:sparking|smoke\s+(?:is\s+)?coming\s+from|short[\s-]?circuit)\b/.test(combinedLower)
            && /\b(?:switchboard|socket|panel|feeder|mains|wiring)\b/.test(combinedLower))
    ) {
        return "power_electrical";
    }

    if (/\b(?:verification\s+code|2fa|guest\s+(?:wi-?fi\s+)?pass(?:es)?|sponsor(?:'s)?\s+email|logged\s+into\s+wi-?fi\s+fine|captive\s+portal)\b/.test(combinedLower)
        || (/\b(?:wi-?fi|network)\b/.test(combinedLower) && /\b(?:login|sign\s+in)\b/.test(combinedLower) && /\b(?:email|account|password|sponsor|code)\b/.test(combinedLower))) {
        return "network_auth";
    }

    if (
        /\b(?:wi-?fi|internet|network|broadband|ethernet|router|lan|hotspot)\b/.test(combinedLower)
        && /\b(?:down|fail(?:ed|ure|ing)?|outage|disconnect\w*|slow|no\s+internet|nahi\s+chal\s+raha|not\s+working|unable\s+to\s+connect|won't\s+let\s+me\s+join|drops?|dropping|unavailable)\b/.test(combinedLower)
    ) {
        return "network_outage";
    }

    if (
        /\b(?:water(?:\s+supply)?|paani)\b/.test(combinedLower)
        && /\b(?:stop(?:ped)?|no\s+water|nahi\s+aa\s+raha|unavailable|cut|outage|shortage|not\s+coming|low\s+pressure|not\s+cooling|thanda\s+nahi)\b/.test(combinedLower)
    ) {
        return "water_outage";
    }

    if (
        /\b(?:portal|college\s+portal|fees\s+portal|exam\s+portal)\b/.test(combinedLower)
        && /\b(?:down|not\s+opening|not\s+working|unavailable|error|500|502|503|timeout|cannot\s+access|can't\s+access|button\s+gayab|not\s+generating|crash\w*)\b/.test(combinedLower)
    ) {
        return "portal_outage";
    }

    if (
        /\b(?:hall\s+ticket|admit\s+card|timetable|exam\s+(?:form|registration|portal))\b/.test(combinedLower)
        && /\b(?:missing\s+from\s+(?:the\s+)?portal|not\s+opening|clash|duplicate|unavailable)\b/.test(combinedLower)
    ) {
        return "exam_systemic";
    }

    return null;
}

function extractRoomToken(source) {
    const roomMatch = source.match(/\b(?:room|lab(?:oratory)?)[-:\s]+([a-z]?\d{2,4}[a-z]?)\b/i);
    if (roomMatch) {
        const prefix = /\blab/i.test(roomMatch[0]) ? "lab" : "room";
        const code = roomMatch[1].toLowerCase();
        return {
            key: `${prefix}_${code}`,
            label: `${titleCase(prefix)} ${code.toUpperCase()}`,
            isNumberedRoom: true,
        };
    }
    const alphaCode = source.match(/\b([a-z]\d{3}[a-z]?)\b/i);
    if (alphaCode) {
        const code = alphaCode[1].toLowerCase();
        return { key: `room_${code}`, label: `Room ${code.toUpperCase()}`, isNumberedRoom: true };
    }
    const floorMatch = source.match(/\b((?:ground|first|second|third|\d+(?:st|nd|rd|th))\s+floor)\b/i);
    if (floorMatch) {
        const label = floorMatch[1].replace(/\s+/g, " ").trim();
        return { key: label.toLowerCase().replace(/\s+/g, "_"), label: titleCase(label.split(" ")[0]) + " " + label.split(" ").slice(1).join(" "), isNumberedRoom: false };
    }
    const deskMatch = source.match(/\bdesk\s*(\d+)\b/i);
    if (deskMatch) {
        return { key: `desk_${deskMatch[1]}`, label: `Desk ${deskMatch[1]}`, isNumberedRoom: true };
    }
    return null;
}

function extractLocationScope(location, subject, text) {
    const source = [location, text, subject].filter(Boolean).join(" ").trim();
    if (!source) {
        return { zoneKey: "unknown", zoneLabel: "", locationKey: "unknown", locationLabel: "", roomKey: null, isGenericHostel: false };
    }

    let zoneKey = "unknown";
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

    if (zoneKey === "unknown") {
        for (const item of ZONE_PATTERNS) {
            if (item.pattern.test(source)) {
                zoneKey = item.key;
                zoneLabel = item.label;
                break;
            }
        }
    }

    const room = extractRoomToken(source);
    if (zoneKey === "unknown" && room) {
        const fallbackZone = room.key.startsWith("lab_") ? "academic_labs" : room.key;
        const fallbackZoneLabel = room.key.startsWith("lab_") ? "Academic Labs" : room.label;
        return {
            zoneKey: fallbackZone,
            zoneLabel: fallbackZoneLabel,
            locationKey: room.key,
            locationLabel: room.label,
            roomKey: room.isNumberedRoom ? room.key : null,
            isGenericHostel: false,
        };
    }

    if (zoneKey !== "unknown" && room) {
        return {
            zoneKey,
            zoneLabel,
            locationKey: `${zoneKey}:${room.key}`,
            locationLabel: `${zoneLabel} ${room.label}`,
            roomKey: room.isNumberedRoom ? room.key : null,
            isGenericHostel,
        };
    }

    if (zoneKey !== "unknown") {
        return {
            zoneKey,
            zoneLabel,
            locationKey: zoneKey,
            locationLabel: zoneLabel,
            roomKey: null,
            isGenericHostel,
        };
    }

    return { zoneKey: "unknown", zoneLabel: "", locationKey: "unknown", locationLabel: "", roomKey: null, isGenericHostel: false };
}

function extractClockCues(source) {
    const cues = new Set();
    for (const m of source.matchAll(/\b(\d{1,2}:\d{2})\b/g)) {
        const [h, min] = m[1].split(":");
        cues.add(`${Number(h)}:${min}`);
    }
    return [...cues];
}

function normalizeReporterKey(request) {
    const studentId = String(request?.studentId ?? "").trim().toLowerCase();
    if (studentId) return `id:${studentId}`;
    const sender = String(request?.sender ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    if (sender) return `sender:${sender}`;
    return `ticket:${String(request?.id ?? "")}`;
}

/**
 * Extract a privacy-safe, deterministic ripple profile from a single request.
 * Returns null for invalid, resolved, or non-systemic complaints.
 */
export function extractRippleProfile(request) {
    if (!request || typeof request !== "object") return null;
    const status = String(request.review?.status ?? request.status ?? "new").toLowerCase();
    if (status === "resolved") return null;

    const subject = typeof request.subject === "string" ? request.subject.trim() : "";
    const location = typeof request.location === "string" ? request.location.trim() : "";
    const text = typeof request.text === "string" ? request.text.trim() : "";
    const combined = [subject, location, text].filter(Boolean).join(" ").trim();
    if (!combined) return null;

    const symptomKey = classifySymptom(combined.toLowerCase());
    if (!symptomKey) return null;

    const receivedMs = Date.parse(request.receivedAt ?? "");
    if (Number.isNaN(receivedMs)) return null;

    const category = request.review?.category || categoryFor(combined);
    const scope = extractLocationScope(location, subject, text);

    return {
        id: String(request.id ?? ""),
        category,
        symptomKey,
        receivedMs,
        receivedIso: new Date(receivedMs).toISOString(),
        clockCues: extractClockCues(combined),
        reporterKey: normalizeReporterKey(request),
        ...scope,
    };
}

function clusterByTimeWindow(profiles, windowMs) {
    const sorted = [...profiles].sort((a, b) => a.receivedMs - b.receivedMs);
    const clusters = [];
    let current = [];
    let windowStart = 0;

    for (const profile of sorted) {
        if (!current.length) {
            current = [profile];
            windowStart = profile.receivedMs;
            continue;
        }
        if (profile.receivedMs - windowStart <= windowMs) {
            current.push(profile);
        } else {
            clusters.push(current);
            current = [profile];
            windowStart = profile.receivedMs;
        }
    }
    if (current.length) clusters.push(current);
    return clusters;
}

function canonicalLocationEntry(profile, cluster) {
    if (profile.locationKey === "unknown") return null;
    // Merge generic "Hostel Room 217" with named "<Name> Hostel Room 217" in the same cluster.
    if (profile.isGenericHostel && profile.roomKey) {
        const namedMatch = cluster.find(
            other => !other.isGenericHostel && other.zoneKey.endsWith("_hostel") && other.roomKey === profile.roomKey,
        );
        if (namedMatch) {
            return {
                locationKey: namedMatch.locationKey,
                locationLabel: namedMatch.locationLabel,
                zoneKey: namedMatch.zoneKey,
                zoneLabel: namedMatch.zoneLabel,
            };
        }
    }
    return {
        locationKey: profile.locationKey,
        locationLabel: profile.locationLabel,
        zoneKey: profile.zoneKey,
        zoneLabel: profile.zoneLabel,
    };
}

/**
 * Build a hedged, evidence-backed hypothesis object for a qualifying cluster.
 * Never asserts an unverified root cause or exposes student names/IDs.
 */
export function buildRippleHypothesis(symptomKey, cluster, index = 1) {
    const def = SYMPTOM_DEFINITIONS[symptomKey];
    if (!def || !Array.isArray(cluster) || !cluster.length) return null;

    const locationMap = new Map();
    const zoneMap = new Map();
    const reporters = new Set();
    const clockCues = new Set();
    const ticketIds = [];

    for (const item of cluster) {
        if (item.id) ticketIds.push(item.id);
        reporters.add(item.reporterKey);
        for (const cue of item.clockCues) clockCues.add(cue);

        const resolvedLoc = canonicalLocationEntry(item, cluster);
        if (resolvedLoc) {
            if (!locationMap.has(resolvedLoc.locationKey)) {
                locationMap.set(resolvedLoc.locationKey, resolvedLoc.locationLabel);
            }
            if (resolvedLoc.zoneKey !== "unknown" && !zoneMap.has(resolvedLoc.zoneKey)) {
                zoneMap.set(resolvedLoc.zoneKey, resolvedLoc.zoneLabel);
            }
        }
    }

    const distinctLocations = [...locationMap.values()];
    const zones = [...zoneMap.values()];
    const startMs = cluster[0].receivedMs;
    const endMs = cluster[cluster.length - 1].receivedMs;
    const spanMinutes = Math.round((endMs - startMs) / 60000);

    const scope = zones.length >= 2
        ? "multi-zone"
        : (distinctLocations.length >= 3 ? "building-wide" : "centralized");

    const confidence = (zones.length >= 3 || distinctLocations.length >= 4 || (reporters.size >= 4 && spanMinutes <= 120))
        ? "high"
        : "moderate";

    const hypothesis = scope === "multi-zone"
        ? def.multiZoneHypothesis
        : def.buildingHypothesis(zones[0] || "the affected area");

    const locText = distinctLocations.length
        ? `across ${distinctLocations.length} distinct locations (${distinctLocations.join(", ")})`
        : "with no specific room locations provided";
    const zoneText = zones.length >= 2 ? ` in ${zones.length} campus zones` : "";
    const timingText = spanMinutes > 0 ? ` within ${spanMinutes} minutes` : "";

    return {
        incidentId: `RIPPLE-${symptomKey.toUpperCase()}-${index}`,
        symptomKey,
        symptomLabel: def.label,
        category: cluster[0].category,
        scope,
        confidence,
        affectedCount: cluster.length,
        estimatedAffectedStudents: reporters.size,
        distinctLocations,
        zones,
        timeSpan: {
            start: new Date(startMs).toISOString(),
            end: new Date(endMs).toISOString(),
            spanMinutes,
            sharedClockCues: [...clockCues],
        },
        ticketIds,
        explanation: `${cluster.length} unresolved ${def.label.toLowerCase()} reports ${locText}${zoneText}${timingText}.`,
        hypothesis,
        recommendedCheck: def.recommendedCheck,
        verified: false,
    };
}

/**
 * Detect potential cross-location ripple incidents from a list of campus helpdesk requests.
 * Returns privacy-safe, advisory incident objects sorted by affected count and confidence.
 */
export function detectRippleEffects(requests, options = {}) {
    if (!Array.isArray(requests) || !requests.length) return [];

    const minComplaints = options.minComplaints ?? 3;
    const minLocations = options.minLocations ?? 3;
    const minReporters = options.minReporters ?? 2;

    const grouped = new Map();
    for (const req of requests) {
        const profile = extractRippleProfile(req);
        if (!profile) continue;
        if (!grouped.has(profile.symptomKey)) grouped.set(profile.symptomKey, []);
        grouped.get(profile.symptomKey).push(profile);
    }

    const incidents = [];
    for (const [symptomKey, profiles] of grouped.entries()) {
        const def = SYMPTOM_DEFINITIONS[symptomKey];
        if (!def) continue;
        const windowMs = options.windowMs ?? def.windowMs;
        const clusters = clusterByTimeWindow(profiles, windowMs);

        let clusterIndex = 1;
        for (const cluster of clusters) {
            if (cluster.length < minComplaints) continue;

            const uniqueReporters = new Set(cluster.map(item => item.reporterKey));
            if (uniqueReporters.size < minReporters) continue;

            const distinctLocations = new Set();
            for (const item of cluster) {
                const resolvedLoc = canonicalLocationEntry(item, cluster);
                if (resolvedLoc) distinctLocations.add(resolvedLoc.locationKey);
            }

            if (def.requiresLocations) {
                if (distinctLocations.size < minLocations) continue;
            } else if (distinctLocations.size < minLocations && uniqueReporters.size < 3) {
                continue;
            }

            const incident = buildRippleHypothesis(symptomKey, cluster, clusterIndex);
            if (incident) {
                incidents.push(incident);
                clusterIndex++;
            }
        }
    }

    return incidents.sort((a, b) => b.affectedCount - a.affectedCount || b.distinctLocations.length - a.distinctLocations.length);
}

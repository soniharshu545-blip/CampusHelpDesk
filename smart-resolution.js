import { categories, categoryFor } from "./rules.js";

const CATEGORY_LABELS = Object.fromEntries(
    Object.entries(categories).map(([key, item]) => [key, item.label]),
);

const STOPWORDS = new Set([
    "about", "after", "again", "also", "around", "because", "been", "before", "being", "between",
    "broken", "campus", "cannot", "check", "college", "complaint", "could", "desk", "doesn",
    "doing", "down", "during", "every", "fine", "floor", "from", "have", "having", "help",
    "here", "hostel", "issue", "just", "keep", "kept", "know", "last", "like", "made", "make",
    "many", "more", "morning", "much", "nahi", "need", "needs", "next", "only", "open", "other",
    "outside", "page", "please", "problem", "raha", "rahi", "report", "reported", "request",
    "right", "room", "same", "says", "second", "send", "shared", "should", "since", "slow",
    "some", "someone", "something", "started", "still", "stopped", "student", "students",
    "than", "that", "their", "them", "then", "there", "these", "they", "this", "time", "today",
    "tomorrow", "turning", "unable", "urgent", "very", "wala", "want", "were", "what", "when",
    "where", "which", "while", "will", "with", "work", "working", "works", "would", "yesterday",
    "your",
]);

const DOMAIN_SAFE_WORDS = new Set([
    "campus", "hostel", "room", "network", "wifi", "water", "cooler", "mess", "food",
    "student", "staff", "desk", "office", "card", "exam", "portal", "accounts", "labs",
    "facilities", "services", "team", "helpdesk", "router", "printer", "ribbon", "ticket",
]);

const CONCEPT_GROUPS = [
    ["wifi", /\b(?:wi-?fi|internet|network|broadband|ethernet|router|hotspot|lan|connectivity)\b/g],
    ["outage", /\b(?:down|disconnect\w*|no\s+internet|nahi\s+chal\s+raha|ruk\s+gaya|stopped|not\s+working|unavailable)\b/g],
    ["water", /\b(?:water(?:\s+supply)?|paani|water\s+cooler|cooler)\b/g],
    ["plumbing", /\b(?:tap|leak\w*|pipe\w*|plumbing|bathroom|washroom|toilet|drain)\b/g],
    ["mess_food", /\b(?:mess|khana|food|lunch|dinner|breakfast)\b/g],
    ["illness", /\b(?:vomiting|ulti|sick|tabiyat|beemar|behosh|unconscious|fainted|food\s+poisoning)\b/g],
    ["id_card", /\bid\s+card\b/g],
    ["printer", /\bprinter\b/g],
    ["ribbon", /\b(?:blue\s+)?ribbon\b/g],
    ["photo", /\b(?:photo|dark)\b/g],
    ["spelling", /\b(?:spelling|typo|name)\b/g],
    ["fire_hazard", /\b(?:fire(?:\s+alarm)?|burnt|burning|aag)\b/g],
    ["electrical_hazard", /\b(?:sparking|smoke|smoking|short[\s-]?circuit|switchboard|socket)\b/g],
    ["lift", /\b(?:lift|elevator|trapped|stuck|phans\w*)\b/g],
    ["fan", /\b(?:fan|pankha)\b/g],
    ["projector", /\bprojector\b/g],
    ["cupboard_key", /\b(?:cupboard|key)\b/g],
    ["hall_ticket", /\b(?:hall\s+ticket|admit\s+card)\b/g],
    ["timetable", /\b(?:timetable|schedule|clash)\b/g],
    ["portal_access", /\b(?:portal|account|locked|login|sign\s+in)\b/g],
    ["fees_receipt", /\b(?:fee|fees|receipt|instalment|scholarship|payment|refund|dues|challan|transfer)\b/g],
    ["bus_pass", /\bbus\s+pass\b/g],
];

const SYMPTOM_PATTERNS = [
    ["slow", /\bslow\b/],
    ["disconnecting", /\b(?:disconnect\w*|drops?|dropping|unstable)\b/],
    ["stopped", /\b(?:stopped|down|unavailable|nahi\s+chal\s+raha|nahi\s+aa\s+raha|ruk\s+gaya)\b/],
    ["typo", /\b(?:typo|spelling)\b/],
    ["not_opening", /\b(?:not\s+opening|locked|cannot\s+access|can't\s+access|error)\b/],
    ["ribbon_out", /\b(?:ribbon|ran\s+out)\b/],
    ["leaking", /\bleak\w*\b/],
    ["not_cooling", /\b(?:not\s+cooling|thanda\s+nahi)\b/],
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

const ACTION_THEME_RULES = [
    {
        key: "network_reset_ap",
        label: "Inspect / reset access point, router, or DHCP configuration",
        pattern: /\b(?:access\s+point|\bap\b|router|dhcp|re-?authenticat\w*|forget\s+network)\b/i,
    },
    {
        key: "network_auth_config",
        label: "Update Wi-Fi authentication, verification phone, or guest pass settings",
        pattern: /\b(?:2fa|verification|guest\s+pass|sponsor|captive\s+portal|mac\s+address|whitelist)\b/i,
    },
    {
        key: "water_plumbing_repair",
        label: "Inspect water supply valve, pipeline, booster pump, or cooler unit",
        pattern: /\b(?:valve|pipeline|pipe|pump|tank|cooler|compressor|filter|washer|tap|plumbing)\b/i,
    },
    {
        key: "electrical_isolation",
        label: "Isolate power circuit and inspect switchboard, breaker, or wiring",
        pattern: /\b(?:breaker|switchboard|socket|isolat\w*|mcb|fuse|wiring|phase)\b/i,
    },
    {
        key: "lab_roster_equipment",
        label: "Verify lab batch roster, hardware connections, or workstation setup",
        pattern: /\b(?:batch\s+list|roster|inventory|workstation|cable|display|equipment)\b/i,
    },
    {
        key: "portal_account_fix",
        label: "Verify account/ledger status and restore portal access or re-issue receipt",
        pattern: /\b(?:unlock\w*|password|portal|receipt|re-?issu\w*|split|instalment|ledger|refund)\b/i,
    },
    {
        key: "student_office_supply",
        label: "Replenish counter printer supplies or verify print/pass pickup record",
        pattern: /\b(?:ribbon|printer|reprint\w*|counter|slip|bus\s+pass|id\s+card)\b/i,
    },
];

const TEAM_NAMES = {
    network: "Network Services",
    facilities: "Facilities & Hostel",
    accounts: "Accounts Office",
    student: "Student Services",
    labs: "Lab Support",
    exams: "Exam Cell",
};

function titleCase(word) {
    return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : "";
}

function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function classifyIssueKey(lower, category) {
    if (/\b(?:fire|burnt|burning|aag)\b/.test(lower)) return "fire_hazard";
    if (/\b(?:sparking|smoke|smoking|short[\s-]?circuit|switchboard|socket)\b/.test(lower)) return "electrical_hazard";
    if (/\b(?:trapped|stuck|phans\w*)\b/.test(lower) && /\b(?:lift|elevator)\b/.test(lower)) return "lift_entrapment";
    if (/\b(?:vomiting|ulti|food\s+poisoning|sick|tabiyat|behosh|fainted)\b/.test(lower)) return "medical_illness";
    if (/\b(?:water(?:\s+supply)?|paani|water\s+cooler|cooler|tap|leak\w*|plumbing)\b/.test(lower)) {
        if (/\bcooler\b/.test(lower)) return "water_cooler";
        if (/\b(?:tap|leak\w*|plumbing)\b/.test(lower)) return "plumbing_leak";
        return "water_supply";
    }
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
        if (/\b(?:printer|ribbon)\b/.test(lower)) return "id_card_printer";
        if (/\bid\s+card\b/.test(lower)) return "id_card_record";
        return "student_service";
    }
    if (category === "lab" || /\b(?:lab|laboratory|workstation)\b/.test(lower)) return "lab_issue";
    if (category === "residence") {
        if (/\b(?:fan|pankha|projector|lights?|air\s+conditioner)\b/.test(lower)) return "room_fixture";
        if (/\bmess\b/.test(lower)) return "mess_service";
        return "hostel_facility";
    }
    return "general";
}

function extractLocation(location, subject, text) {
    const source = [location, text, subject].filter(Boolean).join(" ").trim();
    if (!source) {
        return { locationKey: null, locationLabel: "", zoneKey: null, zoneLabel: "", roomKey: null, isGenericHostel: false };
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

    if (!zoneKey && !roomKey) {
        return { locationKey: null, locationLabel: "", zoneKey: null, zoneLabel: "", roomKey: null, isGenericHostel: false };
    }
    if (!zoneKey && roomKey) {
        return {
            locationKey: roomKey,
            locationLabel: roomLabel,
            zoneKey: roomKey.startsWith("lab_") ? "academic_labs" : roomKey,
            zoneLabel: roomKey.startsWith("lab_") ? "Academic Labs" : roomLabel,
            roomKey,
            isGenericHostel: false,
        };
    }
    if (zoneKey && roomKey) {
        return {
            locationKey: `${zoneKey}:${roomKey}`,
            locationLabel: `${zoneLabel} ${roomLabel}`,
            zoneKey,
            zoneLabel,
            roomKey,
            isGenericHostel,
        };
    }
    return { locationKey: zoneKey, locationLabel: zoneLabel, zoneKey, zoneLabel, roomKey: null, isGenericHostel };
}

function buildProfile(ticket) {
    if (!ticket || typeof ticket !== "object") return null;
    const subject = typeof ticket.subject === "string" ? ticket.subject.trim() : "";
    const location = typeof ticket.location === "string" ? ticket.location.trim() : "";
    const text = typeof ticket.text === "string" ? ticket.text.trim() : "";
    const combined = [subject, location, text].filter(Boolean).join(" ").trim();
    if (!combined) return null;

    const lower = combined.toLowerCase();
    const category = String(ticket.review?.category || "").toLowerCase() || categoryFor(combined);
    const issueKey = classifyIssueKey(lower, category);

    const concepts = new Set();
    for (const [name, pattern] of CONCEPT_GROUPS) {
        pattern.lastIndex = 0;
        if (pattern.test(lower)) concepts.add(name);
    }

    const words = new Set();
    for (const token of lower.replace(/[^a-z0-9\s-]/g, " ").split(/\s+/)) {
        if (token.length >= 4 && !STOPWORDS.has(token)) words.add(token);
    }

    const symptoms = new Set();
    for (const [name, pattern] of SYMPTOM_PATTERNS) {
        if (pattern.test(lower)) symptoms.add(name);
    }

    const loc = extractLocation(location, subject, text);
    const parsedMs = Date.parse(ticket.receivedAt ?? "");
    const receivedMs = Number.isNaN(parsedMs) ? null : parsedMs;

    const updates = Array.isArray(ticket.review?.updates) ? ticket.review.updates : [];
    let latestActivityMs = receivedMs;
    for (const u of updates) {
        const uMs = Date.parse(u?.at ?? "");
        if (!Number.isNaN(uMs) && (latestActivityMs === null || uMs > latestActivityMs)) {
            latestActivityMs = uMs;
        }
    }

    return {
        id: String(ticket.id ?? ""),
        status: String(ticket.review?.status ?? ticket.status ?? "new").toLowerCase(),
        team: String(ticket.review?.team ?? ""),
        category,
        issueKey,
        concepts,
        words,
        symptoms,
        receivedMs,
        latestActivityMs,
        rawTicket: ticket,
        ...loc,
    };
}

function normalizeGenericHostelInProfiles(profiles) {
    const namedRoomMap = new Map();
    for (const p of profiles) {
        if (p && !p.isGenericHostel && p.zoneKey?.endsWith("_hostel") && p.roomKey) {
            namedRoomMap.set(p.roomKey, {
                zoneKey: p.zoneKey,
                zoneLabel: p.zoneLabel,
                locationKey: p.locationKey,
                locationLabel: p.locationLabel,
            });
        }
    }
    for (const p of profiles) {
        if (p && p.isGenericHostel && p.roomKey && namedRoomMap.has(p.roomKey)) {
            const match = namedRoomMap.get(p.roomKey);
            p.zoneKey = match.zoneKey;
            p.zoneLabel = match.zoneLabel;
            p.locationKey = match.locationKey;
            p.locationLabel = match.locationLabel;
        }
    }
}

function intersect(setA, setB) {
    return [...setA].filter(item => setB.has(item));
}

function jaccard(setA, setB) {
    if (!setA.size || !setB.size) return 0;
    let common = 0;
    for (const item of setA) {
        if (setB.has(item)) common++;
    }
    return common / (setA.size + setB.size - common);
}

/**
 * Scrub student/staff personal names and student IDs from resolution text excerpts.
 */
function sanitizeResolutionText(rawText, sourceTicket, targetTicket) {
    let clean = String(rawText ?? "").trim();
    if (!clean) return "";

    const studentTokens = new Set();
    const staffTokens = new Set();

    for (const t of [sourceTicket, targetTicket]) {
        if (!t || typeof t !== "object") continue;
        if (typeof t.studentId === "string" && t.studentId.trim().length >= 3) {
            studentTokens.add(t.studentId.trim());
        }
        if (typeof t.sender === "string" && t.sender.trim()) {
            const full = t.sender.trim();
            studentTokens.add(full);
            for (const part of full.split(/\s+/)) {
                if (part.length >= 3 && !DOMAIN_SAFE_WORDS.has(part.toLowerCase())) {
                    studentTokens.add(part);
                }
            }
        }
        const updates = Array.isArray(t.review?.updates) ? t.review.updates : [];
        for (const u of updates) {
            if (typeof u?.author === "string" && u.author.trim()) {
                const author = u.author.trim();
                staffTokens.add(author);
                for (const part of author.split(/\s+/)) {
                    if (part.length >= 3 && !DOMAIN_SAFE_WORDS.has(part.toLowerCase())) {
                        staffTokens.add(part);
                    }
                }
            }
        }
    }

    for (const token of [...studentTokens].sort((a, b) => b.length - a.length)) {
        clean = clean.replace(new RegExp(`\\b${escapeRegExp(token)}\\b`, "gi"), "[student]");
    }
    for (const token of [...staffTokens].sort((a, b) => b.length - a.length)) {
        clean = clean.replace(new RegExp(`\\b${escapeRegExp(token)}\\b`, "gi"), "[staff]");
    }
    return clean;
}

function hasDocumentedEvidence(ticket) {
    const handoff = String(ticket?.review?.handoff ?? "").trim();
    const updates = Array.isArray(ticket?.review?.updates) ? ticket.review.updates : [];
    const hasUpdateText = updates.some(u => typeof u?.text === "string" && u.text.trim().length > 0);
    return handoff.length > 0 || hasUpdateText;
}

/**
 * Filter historical tickets strictly to resolved tickets containing documented
 * resolution notes (handoff or staff updates). Never modifies inputs.
 */
export function filterResolvedWithEvidence(candidates) {
    if (!Array.isArray(candidates)) return [];
    return candidates.filter(
        cand => cand && typeof cand === "object" && String(cand.review?.status ?? "").toLowerCase() === "resolved" && hasDocumentedEvidence(cand),
    );
}

/**
 * Compute deterministic 0-100 contextual similarity between target and resolved candidate.
 * Returns null when domains/issue signatures are incompatible.
 */
export function computeResolutionSimilarity(targetProfile, candProfile) {
    if (!targetProfile || !candProfile) return null;
    if (targetProfile.id && candProfile.id && targetProfile.id === candProfile.id) return null;

    const sameIssueKey = targetProfile.issueKey !== "general" && targetProfile.issueKey === candProfile.issueKey;
    const sameCategory = targetProfile.category !== "other" && targetProfile.category === candProfile.category;
    if (!sameIssueKey && !sameCategory) return null;
    if (sameCategory && targetProfile.issueKey !== candProfile.issueKey) return null;

    const sharedConcepts = intersect(targetProfile.concepts, candProfile.concepts);
    const specificConcepts = sharedConcepts.filter(c => c !== "outage");
    const sharedWords = intersect(targetProfile.words, candProfile.words);

    if (targetProfile.issueKey === "general" && sharedWords.length < 2 && specificConcepts.length < 1) {
        return null;
    }
    if (specificConcepts.length === 0 && sharedWords.length < 2) {
        return null;
    }

    let score = 0;
    const reasons = [];

    if (sameIssueKey) {
        score += 30;
        reasons.push(`Same issue signature (${targetProfile.issueKey.replace(/_/g, " ")})`);
    }
    if (sameCategory) {
        score += 10;
        reasons.push(`Same category (${CATEGORY_LABELS[targetProfile.category] ?? targetProfile.category})`);
    }

    const conceptSim = jaccard(targetProfile.concepts, candProfile.concepts);
    const wordSim = jaccard(targetProfile.words, candProfile.words);
    const conceptPoints = Math.min(20, specificConcepts.length * 10 + Math.round(conceptSim * 10));
    const wordPoints = Math.min(15, sharedWords.length * 3 + Math.round(wordSim * 10));
    score += Math.min(35, conceptPoints + wordPoints);

    if (targetProfile.locationKey && candProfile.locationKey && targetProfile.locationKey === candProfile.locationKey) {
        score += 20;
        reasons.push(`Same location (${targetProfile.locationLabel})`);
    } else if (targetProfile.zoneKey && candProfile.zoneKey && targetProfile.zoneKey === candProfile.zoneKey) {
        score += 12;
        reasons.push(`Same zone (${targetProfile.zoneLabel})`);
    }

    const sharedSymptoms = intersect(targetProfile.symptoms, candProfile.symptoms);
    if (sharedSymptoms.length > 0) {
        score += Math.min(5, sharedSymptoms.length * 3);
    }

    const detailList = [...new Set([
        ...specificConcepts.map(c => c.replace(/_/g, " ")),
        ...sharedWords,
    ])].slice(0, 4);
    if (detailList.length > 0) {
        reasons.push(`Shared details: ${detailList.join(", ")}`);
    }

    const capped = Math.min(100, score);
    if (capped < 50) return null;

    return { similarityScore: capped, reasons };
}

function extractActionThemes(handoff, updatesList) {
    const combined = [handoff, ...updatesList].filter(Boolean).join(" ");
    const matched = [];
    for (const rule of ACTION_THEME_RULES) {
        if (rule.pattern.test(combined)) matched.push({ key: rule.key, label: rule.label });
    }
    if (matched.length > 0) return matched;
    return [{ key: "documented_action", label: "Follow documented team verification step" }];
}

function checkPostResolutionStability(candProfile, allProfiles) {
    if (!candProfile.locationKey && candProfile.issueKey !== "portal_access" && candProfile.issueKey !== "hall_ticket") {
        return true;
    }
    const baseMs = candProfile.latestActivityMs ?? candProfile.receivedMs;
    if (baseMs === null) return true;

    for (const other of allProfiles) {
        if (!other || other.id === candProfile.id) continue;
        if (other.issueKey !== candProfile.issueKey) continue;
        const sameLoc = candProfile.locationKey
            ? other.locationKey === candProfile.locationKey
            : !other.locationKey;
        if (!sameLoc) continue;
        if (other.receivedMs !== null && other.receivedMs > baseMs) {
            return false;
        }
    }
    return true;
}

/**
 * Group matched documented resolutions into stable vs. contested success patterns.
 */
export function analyzeSuccessPatterns(documentedMatches) {
    const map = new Map();
    for (const match of documentedMatches) {
        const themes = extractActionThemes(match.documentedHandoff, match.documentedUpdates);
        const primary = themes[0];
        const groupKey = `${match.team || "unassigned"}::${primary.key}`;
        if (!map.has(groupKey)) {
            map.set(groupKey, {
                team: match.team,
                teamLabel: TEAM_NAMES[match.team] ?? (match.team || "Helpdesk review"),
                actionTheme: primary.key,
                label: primary.label,
                supportCount: 0,
                stableCount: 0,
                contestedCount: 0,
                ticketIds: [],
            });
        }
        const entry = map.get(groupKey);
        entry.supportCount++;
        if (match.postResolutionStable) entry.stableCount++;
        else entry.contestedCount++;
        entry.ticketIds.push(match.ticketId);
    }

    return [...map.values()].sort(
        (a, b) => b.stableCount - a.stableCount || b.supportCount - a.supportCount,
    );
}

/**
 * Compute transparent 0-100 confidence score based on match quality, evidence quantity,
 * pattern consistency, and post-resolution stability.
 */
export function computeRecommendationConfidence(documentedMatches, patterns) {
    if (!documentedMatches.length) {
        return {
            confidenceScore: 0,
            confidenceLevel: "insufficient",
            scoreBreakdown: { matchQuality: 0, evidenceQuantity: 0, patternConsistency: 0, postResolutionStability: 0 },
        };
    }

    const topSim = documentedMatches[0].similarityScore;
    const avgSim = documentedMatches.reduce((sum, m) => sum + m.similarityScore, 0) / documentedMatches.length;
    const matchQuality = Math.min(45, Math.round(topSim * 0.30 + avgSim * 0.15));

    const stableCount = documentedMatches.filter(m => m.postResolutionStable).length;
    const evidenceQuantity = documentedMatches.length >= 3
        ? 30
        : (documentedMatches.length === 2 ? 22 : (stableCount === 1 ? 12 : 4));

    let patternConsistency = 0;
    if (documentedMatches.length >= 2) {
        const teamCounts = new Map();
        for (const m of documentedMatches) {
            if (m.team) teamCounts.set(m.team, (teamCounts.get(m.team) ?? 0) + 1);
        }
        const maxTeamCount = Math.max(0, ...teamCounts.values());
        const maxPatternCount = patterns.length > 0 ? patterns[0].supportCount : 0;
        const teamShare = maxTeamCount / documentedMatches.length;
        const themeShare = maxPatternCount / documentedMatches.length;
        if (teamShare >= 0.75 && themeShare >= 0.75) patternConsistency = 15;
        else if (teamShare >= 0.6 || themeShare >= 0.6) patternConsistency = 8;
    }

    const postResolutionStability = stableCount === documentedMatches.length
        ? 10
        : (stableCount > 0 ? 5 : 0);

    const confidenceScore = Math.min(100, matchQuality + evidenceQuantity + patternConsistency + postResolutionStability);
    const confidenceLevel = confidenceScore >= 75
        ? "high"
        : (confidenceScore >= 50 ? "moderate" : "insufficient");

    return {
        confidenceScore,
        confidenceLevel,
        scoreBreakdown: {
            matchQuality,
            evidenceQuantity,
            patternConsistency,
            postResolutionStability,
        },
    };
}

/**
 * Recommend historical resolution evidence and advisory patterns for a target ticket
 * strictly from resolved tickets with documented handoffs or updates.
 */
export function recommendResolution(target, candidates) {
    const targetProfile = buildProfile(target);
    if (!targetProfile) {
        return {
            ticketId: String(target?.id ?? ""),
            hasRecommendation: false,
            confidenceScore: 0,
            confidenceLevel: "insufficient",
            scoreBreakdown: { matchQuality: 0, evidenceQuantity: 0, patternConsistency: 0, postResolutionStability: 0 },
            documentedEvidence: [],
            resolutionPatterns: [],
            inferredRecommendation: null,
            reason: "Target complaint lacks sufficient details for resolution matching.",
        };
    }

    const candidateList = Array.isArray(candidates) ? candidates : [];
    const allProfiles = candidateList.map(buildProfile).filter(Boolean);
    normalizeGenericHostelInProfiles([targetProfile, ...allProfiles]);

    const resolvedWithNotes = filterResolvedWithEvidence(candidateList);
    const resolvedProfiles = resolvedWithNotes.map(buildProfile).filter(Boolean);
    normalizeGenericHostelInProfiles([targetProfile, ...resolvedProfiles]);

    const scored = [];
    for (const candProfile of resolvedProfiles) {
        const sim = computeResolutionSimilarity(targetProfile, candProfile);
        if (!sim) continue;

        const raw = candProfile.rawTicket;
        const documentedHandoff = sanitizeResolutionText(raw.review?.handoff ?? "", raw, target);
        const updates = Array.isArray(raw.review?.updates) ? raw.review.updates : [];
        const documentedUpdates = updates
            .map(u => sanitizeResolutionText(u?.text ?? "", raw, target))
            .filter(Boolean);

        if (!documentedHandoff && !documentedUpdates.length) continue;

        scored.push({
            ticketId: candProfile.id,
            similarityScore: sim.similarityScore,
            team: candProfile.team,
            matchReasons: sim.reasons,
            documentedHandoff,
            documentedUpdates,
            postResolutionStable: checkPostResolutionStability(candProfile, allProfiles),
        });
    }

    scored.sort((a, b) => b.similarityScore - a.similarityScore || Number(b.postResolutionStable) - Number(a.postResolutionStable));
    const documentedEvidence = scored.slice(0, 5);
    const resolutionPatterns = analyzeSuccessPatterns(documentedEvidence);
    const confidence = computeRecommendationConfidence(documentedEvidence, resolutionPatterns);

    if (!documentedEvidence.length || confidence.confidenceLevel === "insufficient") {
        return {
            ticketId: targetProfile.id,
            hasRecommendation: false,
            confidenceScore: confidence.confidenceScore,
            confidenceLevel: "insufficient",
            scoreBreakdown: confidence.scoreBreakdown,
            documentedEvidence: [],
            resolutionPatterns: [],
            inferredRecommendation: null,
            reason: resolvedProfiles.length === 0
                ? "No resolved historical tickets with documented handoffs or updates are available."
                : "Insufficient similarity or stable historical evidence to recommend a resolution.",
        };
    }

    const topPattern = resolutionPatterns[0];
    const suggestedTeam = topPattern?.team || documentedEvidence[0].team || "";
    const teamDisplay = TEAM_NAMES[suggestedTeam] ?? (suggestedTeam || "appropriate campus team");
    const hasContested = resolutionPatterns.some(p => p.contestedCount > 0);
    const stabilityClause = hasContested
        ? " Note: at least one prior match experienced a follow-up recurrence after resolution."
        : "";

    return {
        ticketId: targetProfile.id,
        hasRecommendation: true,
        confidenceScore: confidence.confidenceScore,
        confidenceLevel: confidence.confidenceLevel,
        scoreBreakdown: confidence.scoreBreakdown,
        documentedEvidence,
        resolutionPatterns,
        inferredRecommendation: {
            suggestedTeam,
            summary: `Previously recorded in ${documentedEvidence.length} resolved ticket(s) (${documentedEvidence.map(d => d.ticketId).join(", ")}): ${teamDisplay} documented actions matching "${topPattern.label}".${stabilityClause} Historical association does not confirm root cause.`,
            candidateHandoffBasis: `Derived from documented resolutions in ${topPattern.ticketIds.join(", ")} — adapt to current location before saving.`,
            verified: false,
            advisoryOnly: true,
        },
        reason: "Matched historical resolved tickets with documented actions.",
    };
}

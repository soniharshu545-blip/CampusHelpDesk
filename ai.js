import { categories, categoryFor, priorityFor } from "./rules.js";
import { statuses } from "./store.js";

const teamForCategory = {
    network: "network",
    residence: "facilities",
    accounts: "accounts",
    student: "student",
    lab: "labs",
    exams: "exams",
};

const teamLabels = {
    network: "Network team",
    facilities: "Facilities team",
    accounts: "Accounts team",
    student: "Student Services team",
    labs: "Labs team",
    exams: "Exam Cell",
};

const locationPatterns = [
    /\b(?:[a-z]+\s+)?hostel\s+lift\b/i,
    /\b(?:[a-z]+\s+)?hostel(?:\s+(?:ground|first|second|third|\d+(?:st|nd|rd|th))\s+floor)?(?:,?\s*room\s+[a-z]?\d+[a-z]?)?/i,
    /\b(?:electronics|chemistry|physics|computer)?\s*lab(?:oratory)?\s+[a-z]?\d+[a-z]?\b/i,
    /\b(?:in|at)\s+([A-Z]\d{3}[A-Z]?)\b/,
    /\b(?:exam\s+)?room\s+[a-z]?\d+[a-z]?\b/i,
    /\b(?:student\s+office\s+)?desk\s+\d+\b/i,
    /\bcommon\s+room(?:\s+by\s+the\s+canteen)?\b/i,
    /\b(?:electronics|chemistry|physics|computer)\s+lab(?:oratory)?\b/i,
    /\b(?:seminar\s+room|classroom|central\s+office|student\s+office|mess)\b/i,
    /\b(?:in|at)\s+((?:room\s+)?\d{3}[a-z]?)\b/i,
];

const timingPattern = /\b(?:since\s+(?:around\s+)?\d{1,2}:\d{2}|started\s+at\s+\d{1,2}:\d{2}|at\s+\d{1,2}:\d{2}|tomorrow(?:\s+at\s+\d{1,2}(?::\d{2})?)?|since\s+yesterday|right\s+now)\b/i;

/**
 * Extract explicit location/room details from structured location or complaint text
 * without inventing details that were not reported.
 */
function extractLocation(location, subject, text) {
    const explicit = String(location ?? "").trim();
    if (explicit) return explicit;
    const source = `${subject ?? ""} ${text ?? ""}`;
    for (const pattern of locationPatterns) {
        const match = source.match(pattern);
        if (match) return (match[1] ?? match[0]).trim();
    }
    return "";
}

/**
 * Extract an explicit timing cue from the report when present.
 */
function extractTiming(subject, text) {
    const match = `${subject ?? ""} ${text ?? ""}`.match(timingPattern);
    return match ? match[0].trim() : "";
}

/**
 * Return an actionable, neutral instruction tailored to the category, priority,
 * team, location, and timing without assuming unconfirmed causes.
 */
function buildAction({ category, priority, combined, locPhrase, timePhrase, teamLabel }) {
    if (priority === "high") {
        if (/\b(?:fire|burnt|burning|aag)\b/.test(combined)) {
            return `${teamLabel}: Respond immediately to the reported fire or burning hazard${locPhrase}${timePhrase}. Inspect the area, verify occupant safety, and coordinate with campus security.`;
        }
        if (/\b(?:sparking|smoke|smoking|switchboard|socket|short[\s-]?circuit)\b/.test(combined)) {
            return `${teamLabel}: Respond immediately to the reported electrical smoke or sparking issue${locPhrase}${timePhrase}. Isolate power if needed and inspect the affected equipment/connection before normal use.`;
        }
        if (/\b(?:trapped|phans\w*|lift|elevator)\b/.test(combined)) {
            return `${teamLabel}: Respond immediately to the reported lift entrapment${locPhrase}${timePhrase}. Verify occupant safety, coordinate with security, and inspect the lift before restoring service.`;
        }
        if (/\b(?:vomiting|ulti|sick|behosh|unconscious|fainted|tabiyat|beemar|food\s+poisoning)\b/.test(combined)) {
            return `${teamLabel}: Respond urgently to the reported student illness${locPhrase}${timePhrase}. Check on the affected students, arrange medical/warden support, and inspect the suspected food or water source.`;
        }
    }

    if (category === "network") {
        if (/\b(?:login|verification|guest|email|sign\s+in|pass(?:es)?)\b/.test(combined)) {
            return `${teamLabel}: Investigate the reported network login or access issue${locPhrase}${timePhrase}. Verify account/pass configuration and confirm connectivity.`;
        }
        return `${teamLabel}: Check the reported connectivity issue${locPhrase}${timePhrase}. Verify network availability and investigate the connection failure.`;
    }

    if (category === "residence") {
        if (/\b(?:water|paani|cooler|tap|leaking|plumbing|bathroom|washroom|toilet)\b/.test(combined)) {
            return `${teamLabel}: Inspect the reported water or plumbing issue${locPhrase}${timePhrase}. Check the affected supply/pipeline or unit and confirm whether nearby rooms are also affected.`;
        }
        if (/\b(?:mess|lunch|dinner|menu|khana)\b/.test(combined)) {
            return `${teamLabel}: Investigate the reported mess issue${locPhrase}${timePhrase}. Verify the meal schedule or roster details with mess staff and confirm the resolution.`;
        }
        if (/\bprojector\b/.test(combined)) {
            return `${teamLabel}: Inspect the reported classroom projector issue${locPhrase}${timePhrase}. Check power, cables, and unit functionality before the scheduled session.`;
        }
        if (/\b(?:fan|pankha|lights|air\s+conditioner|geyser|switchboard|socket|cupboard|laundry|lift|elevator)\b/.test(combined)) {
            return `${teamLabel}: Inspect the reported room or campus fixture issue${locPhrase}${timePhrase}. Check the affected unit and arrange repair or maintenance.`;
        }
        return `${teamLabel}: Inspect the reported hostel or facility issue${locPhrase}${timePhrase} and verify required maintenance.`;
    }

    if (category === "lab") {
        if (/\b(?:switchboard|socket|sparking|smoke|power|electrical)\b/.test(combined)) {
            return `${teamLabel}: Inspect the reported electrical issue in the laboratory${locPhrase}${timePhrase}. Check the affected equipment and electrical connection before allowing normal use.`;
        }
        if (/\b(?:access|batch\s+list|card)\b/.test(combined)) {
            return `${teamLabel}: Review the reported lab access or batch list issue${locPhrase}${timePhrase}. Verify the authorized roster and confirm access.`;
        }
        return `${teamLabel}: Inspect the reported laboratory equipment or workstation issue${locPhrase}${timePhrase}. Verify hardware status and functionality before lab use.`;
    }

    if (category === "accounts") {
        if (/\b(?:portal|account|locked|login|button|download)\b/.test(combined)) {
            return `${teamLabel}: Investigate the reported student account or portal access issue${locPhrase}${timePhrase}. Verify account status and portal access before updating the student.`;
        }
        return `${teamLabel}: Review the reported fee, receipt, or payment record${locPhrase}${timePhrase}. Verify the ledger details and confirm any required correction.`;
    }

    if (category === "exams") {
        if (/\b(?:timetable|room|seat|seats|schedule)\b/.test(combined)) {
            return `${teamLabel}: Verify the reported examination room, seating, or timetable discrepancy${locPhrase}${timePhrase} and confirm the official arrangement.`;
        }
        return `${teamLabel}: Investigate the reported portal or examination access issue${locPhrase}${timePhrase} and verify the student's registration and submission status.`;
    }

    if (category === "student") {
        if (/\b(?:id\s+card|printer|ribbon|photo|spelling)\b/.test(combined)) {
            return `${teamLabel}: Check the reported ID card or printer issue${locPhrase}${timePhrase}. Verify counter requests/supplies and update the student on pickup.`;
        }
        return `${teamLabel}: Review the reported student services request${locPhrase}${timePhrase}. Verify document/pass status and confirm collection details.`;
    }

    return `${teamLabel}: Review the reported request${locPhrase}${timePhrase}, verify the details with the relevant office, and route manually if needed.`;
}

function buildHandoff({ subject, location, text, category, priority, team }) {
    const combined = `${subject ?? ""} ${text ?? ""}`.toLowerCase();
    const detectedLocation = extractLocation(location, subject, text);
    const detectedTiming = extractTiming(subject, text);
    const locPhrase = detectedLocation ? ` at ${detectedLocation}` : "";
    const timePhrase = detectedTiming ? ` (${detectedTiming})` : "";
    const teamLabel = teamLabels[team] ?? "Helpdesk team";
    return buildAction({ category, priority, combined, locPhrase, timePhrase, teamLabel });
}

const categoryLabels = Object.fromEntries(Object.entries(categories).map(([key, item]) => [key, item.label]));

const duplicateStopwords = new Set([
    "about", "after", "again", "also", "around", "because", "been", "before", "being", "between",
    "broken", "campus", "cannot", "check", "college", "complaint", "could", "desk", "doesn",
    "doing", "down", "during", "every", "fine", "floor", "from", "have", "having", "help",
    "here", "hostel", "issue", "just", "keep", "kept", "know", "last", "like", "made", "make",
    "many", "more", "morning", "much", "nahi", "need", "needs", "next", "only", "open", "other",
    "outside", "page", "please", "problem", "raha", "rahi", "report", "reported", "request",
    "right", "room", "same", "says", "second", "send", "shared", "should", "since", "slow",
    "some", "someone", "something", "started", "still", "stopped", "student", "students", "says",
    "than", "that", "their", "them", "then", "there", "these", "they", "this", "time", "today",
    "tomorrow", "turning", "unable", "urgent", "very", "wala", "want", "were", "what", "when",
    "where", "which", "while", "will", "with", "work", "working", "works", "would", "yesterday",
    "your",
]);

const conceptGroups = [
    ["wifi", /\b(?:wi-?fi|internet|network|broadband|ethernet|router|hotspot|lan|connectivity)\b/g],
    ["outage", /\b(?:down|disconnect\w*|no\s+internet|nahi\s+chal\s+raha|ruk\s+gaya|stopped|not\s+working|unavailable)\b/g],
    ["water", /\b(?:water(?:\s+supply)?|paani|water\s+cooler|cooler)\b/g],
    ["plumbing", /\b(?:tap|leak\w*|pipe\w*|plumbing|bathroom|washroom|toilet|drain)\b/g],
    ["mess_food", /\b(?:mess|khana|food|lunch|dinner|breakfast)\b/g],
    ["mess_menu", /\b(?:menu|poha|upma)\b/g],
    ["illness", /\b(?:vomiting|ulti|sick|tabiyat|beemar|behosh|unconscious|fainted|food\s+poisoning)\b/g],
    ["id_card", /\bid\s+card\b/g],
    ["printer", /\bprinter\b/g],
    ["ribbon", /\b(?:blue\s+)?ribbon\b/g],
    ["photo", /\b(?:photo|dark)\b/g],
    ["spelling", /\b(?:spelling|typo|name)\b/g],
    ["fire_hazard", /\b(?:fire(?:\s+alarm)?|burnt|burning|aag)\b/g],
    ["electrical_hazard", /\b(?:sparking|smoke|smoking|short[\s-]?circuit|switchboard|socket)\b/g],
    ["lift_entrapment", /\b(?:trapped|stuck|phans\w*)\b/g],
    ["lift", /\b(?:lift|elevator)\b/g],
    ["fan", /\b(?:fan|pankha)\b/g],
    ["projector", /\bprojector\b/g],
    ["cupboard_key", /\b(?:cupboard|key)\b/g],
    ["laundry", /\blaundry\b/g],
    ["hall_ticket", /\b(?:hall\s+ticket|admit\s+card)\b/g],
    ["timetable", /\b(?:timetable|schedule|clash)\b/g],
    ["portal_access", /\b(?:portal|account|locked|login|sign\s+in)\b/g],
    ["fees_receipt", /\b(?:fee|fees|receipt|instalment|scholarship|payment|refund|dues|challan|transfer)\b/g],
    ["bus_pass", /\bbus\s+pass\b/g],
];

const specificAreaPatterns = [
    ["neelkanth hostel", /\bneelkanth\s+hostel\b/i],
    ["common room", /\bcommon\s+room\b/i],
    ["student office", /\bstudent\s+office\b/i],
    ["hostel lift", /\bhostel\s+lift\b/i],
    ["computer lab", /\bcomputer\s+lab(?:oratory)?\b/i],
    ["chemistry lab", /\bchemistry\s+lab(?:oratory)?\b/i],
    ["electronics lab", /\belectronics\s+lab(?:oratory)?\b/i],
    ["physics lab", /\bphysics\s+lab(?:oratory)?\b/i],
    ["seminar room", /\bseminar\s+room\b/i],
    ["central office", /\bcentral\s+office\b/i],
    ["classroom", /\bclassroom\b/i],
    ["mess", /\bmess\b/i],
    ["hostel", /\bhostel\b/i],
    ["library", /\blibrary\b/i],
];

function extractIdentifiers(text) {
    const ids = new Set();
    for (const m of text.matchAll(/\b(?:room|lab(?:oratory)?)[-:\s]+([a-z]?\d{2,4}[a-z]?)\b/gi)) {
        ids.add(`room:${m[1].toLowerCase()}`);
    }
    for (const m of text.matchAll(/\b([a-z]\d{3}[a-z]?)\b/gi)) {
        ids.add(`room:${m[1].toLowerCase()}`);
    }
    for (const m of text.matchAll(/\b(?:in|at)\s+(\d{3}[a-z]?)\b/gi)) {
        ids.add(`room:${m[1].toLowerCase()}`);
    }
    for (const m of text.matchAll(/\bdesk\s*(\d+)\b/gi)) {
        ids.add(`desk:${m[1]}`);
    }
    return ids;
}

function extractAreas(text) {
    const areas = new Set();
    for (const [name, pattern] of specificAreaPatterns) {
        if (pattern.test(text)) areas.add(name);
    }
    return areas;
}

function extractClockTimes(text) {
    const times = new Set();
    for (const m of text.matchAll(/\b(\d{1,2}:\d{2})\b/g)) {
        const [h, min] = m[1].split(":");
        times.add(`${Number(h)}:${min}`);
    }
    return times;
}

function extractConceptsAndWords(text) {
    const lower = text.toLowerCase();
    const concepts = new Set();
    for (const [name, pattern] of conceptGroups) {
        pattern.lastIndex = 0;
        if (pattern.test(lower)) concepts.add(name);
    }
    const words = new Set();
    for (const token of lower.replace(/[^a-z0-9\s-]/g, " ").split(/\s+/)) {
        if (token.length >= 4 && !duplicateStopwords.has(token)) {
            words.add(token);
        }
    }
    return { concepts, words };
}

function extractDuplicateProfile(request) {
    const subject = String(request?.subject ?? "");
    const location = String(request?.location ?? "");
    const text = String(request?.text ?? "");
    const fullText = [subject, location, text].filter(Boolean).join(" ").trim();
    const locText = [location, text, subject].filter(Boolean).join(" ").trim();
    const category = request?.review?.category || categoryFor(fullText);
    const { concepts, words } = extractConceptsAndWords([subject, text].filter(Boolean).join(" "));
    return {
        category,
        identifiers: extractIdentifiers(locText),
        areas: extractAreas(locText),
        times: extractClockTimes(fullText),
        concepts,
        words,
        receivedMs: Date.parse(request?.receivedAt ?? ""),
    };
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

function formatIdentifier(token) {
    if (token.startsWith("room:")) return `room ${token.slice(5).toUpperCase()}`;
    if (token.startsWith("desk:")) return `desk ${token.slice(5)}`;
    return token;
}

/**
 * Find deterministic duplicate or related incident candidates for a request
 * using category, location/room identifiers, timing, and issue concepts.
 */
export function findSimilarRequests(target, candidates) {
    if (!target || !Array.isArray(candidates)) return [];
    const targetProfile = extractDuplicateProfile(target);
    const matches = [];

    for (const candidate of candidates) {
        if (!candidate || candidate.id === target.id) continue;
        const candProfile = extractDuplicateProfile(candidate);

        const sharedIds = intersect(targetProfile.identifiers, candProfile.identifiers);
        const bothHaveIds = targetProfile.identifiers.size > 0 && candProfile.identifiers.size > 0;
        if (bothHaveIds && !sharedIds.length) continue;

        const sameCategory = targetProfile.category !== "other" && targetProfile.category === candProfile.category;
        if (!sameCategory && !sharedIds.length) continue;
        if (targetProfile.category === "other" && !sharedIds.length) continue;

        const sharedAreas = intersect(targetProfile.areas, candProfile.areas);
        const specificSharedAreas = sharedAreas.filter(area => area !== "hostel");
        if (!sharedIds.length && targetProfile.areas.size > 0 && candProfile.areas.size > 0 && !sharedAreas.length) {
            continue;
        }

        const sharedConcepts = intersect(targetProfile.concepts, candProfile.concepts);
        const specificConcepts = sharedConcepts.filter(c => c !== "outage");
        const sharedWords = intersect(targetProfile.words, candProfile.words);
        const sharedTimes = intersect(targetProfile.times, candProfile.times);
        const wordSimilarity = jaccard(targetProfile.words, candProfile.words);
        const conceptSimilarity = jaccard(targetProfile.concepts, candProfile.concepts);

        const timeDiffMs = !Number.isNaN(targetProfile.receivedMs) && !Number.isNaN(candProfile.receivedMs)
            ? Math.abs(targetProfile.receivedMs - candProfile.receivedMs)
            : Infinity;
        const withinOneDay = timeDiffMs <= 24 * 60 * 60 * 1000;

        let score = 0;
        const reasons = [];

        if (sharedIds.length) {
            // Require at least one shared specific issue concept/word so different problems in the same room do not collide.
            if (!sameCategory || (specificConcepts.length === 0 && sharedWords.length === 0)) continue;
            score += 50 + (specificConcepts.length * 15) + Math.min(sharedWords.length * 4, 16);
            reasons.push(`Same location (${sharedIds.map(formatIdentifier).join(", ")})`);
        } else if (specificSharedAreas.length) {
            const strongOverlap = specificConcepts.length >= 2
                || (specificConcepts.length >= 1 && (sharedWords.length >= 2 || conceptSimilarity >= 0.4 || wordSimilarity >= 0.25));
            if (!sameCategory || !strongOverlap) continue;
            score += 32 + (specificConcepts.length * 12) + Math.round(wordSimilarity * 20);
            reasons.push(`Same area (${specificSharedAreas.join(", ")})`);
        } else if (sharedAreas.includes("hostel") && targetProfile.identifiers.size === 0 && candProfile.identifiers.size === 0) {
            if (!sameCategory || specificConcepts.length < 2) continue;
            score += 24 + (specificConcepts.length * 10) + Math.round(wordSimilarity * 20);
            reasons.push("Same area (hostel)");
        } else {
            // Missing or unmatched area on one/both sides: be cautious and require strong text + concept agreement.
            if (targetProfile.identifiers.size > 0 || candProfile.identifiers.size > 0) continue;
            const cautiousMatch = sameCategory && specificConcepts.length >= 1 && (
                (specificConcepts.length >= 2 && (wordSimilarity >= 0.25 || sharedWords.length >= 2))
                || (sharedWords.length >= 3 && wordSimilarity >= 0.25)
                || (sharedTimes.length > 0 && sharedWords.length >= 2)
            );
            if (!cautiousMatch) continue;
            score += 20 + (specificConcepts.length * 12) + Math.round(wordSimilarity * 25);
        }

        if (sameCategory) {
            score += 10;
            reasons.push(`Same category (${categoryLabels[targetProfile.category] ?? targetProfile.category})`);
        }
        if (sharedTimes.length) {
            score += 15;
            reasons.push(`Same reported time (${sharedTimes.join(", ")})`);
        } else if (withinOneDay) {
            score += 5;
        }
        const detailLabels = [...new Set([
            ...specificConcepts.map(c => c.replace(/_/g, " ")),
            ...sharedWords,
        ])].slice(0, 4);
        if (detailLabels.length) {
            reasons.push(`Shared details: ${detailLabels.join(", ")}`);
        }

        if (score >= 45) {
            const statusKey = candidate.review?.status || "new";
            matches.push({
                id: candidate.id,
                subject: candidate.subject,
                status: statusKey,
                statusLabel: statuses[statusKey] ?? "New",
                score,
                reasons,
            });
        }
    }

    return matches.sort((a, b) => b.score - a.score).slice(0, 5);
}

// First pass for the desk. Return a draft for the reviewer.
export async function suggestTriage({ subject, location, text }) {
    const category = categoryFor(text);
    const priority = priorityFor(text);
    const team = teamForCategory[category] ?? "";
    return {
        category,
        priority,
        team,
        handoff: buildHandoff({ subject, location, text, category, priority, team }),
        reason: priority === "high" ? "The report contains the word urgent." : "Checked for common desk keywords.",
    };
}

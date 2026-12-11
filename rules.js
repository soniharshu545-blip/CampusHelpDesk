export const categories = {
    network: {
        label: "Network",
        words: ["wifi", "wi-fi", "internet", "ethernet", "router", "network", "lan", "broadband", "hotspot"],
    },
    residence: {
        label: "Hostel & Mess",
        words: [
            "hostel", "mess", "warden", "laundry", "lift", "elevator",
            "water supply", "water cooler", "paani", "tap", "leaking", "bathroom", "washroom", "toilet", "plumbing", "khana",
            "cupboard", "classroom", "fan", "pankha", "projector", "switchboard", "socket", "lights", "air conditioner", "geyser", "bijli",
        ],
    },
    accounts: {
        label: "Accounts",
        words: ["fee", "fees", "accounts", "scholarship", "instalment", "portal", "college portal", "student account", "receipt", "payment", "refund", "dues", "challan"],
    },
    student: {
        label: "Student Office",
        words: ["id card", "student office", "bus pass", "bonafide", "migration certificate", "transfer certificate"],
    },
    lab: {
        label: "Labs",
        words: ["lab", "laboratory", "practical", "workstation", "lab equipment", "lab computer", "lab pc", "lab switchboard", "oscilloscope", "microscope"],
    },
    exams: {
        label: "Exams",
        words: ["exam", "examination", "hall ticket", "admit card", "timetable", "roll number", "exam form", "examination form", "exam registration", "revaluation", "marksheet", "pariksha"],
    },
    other: { label: "Other", words: [] },
};

// Precedence order when two categories match the same number of keywords.
const categoryPrecedence = ["network", "exams", "accounts", "student", "lab", "residence"];

export const priorities = {
    high: "High",
    medium: "Medium",
    low: "Low",
};

/**
 * Normalize complaint text to lowercase with collapsed single-space separators.
 */
function normalizeText(text) {
    return String(text ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

function keywordHits(normalized, words) {
    return words.reduce((count, word) => {
        const token = new RegExp(`\\b${word}\\b`);
        return count + Number(token.test(normalized));
    }, 0);
}

export function categoryFor(text) {
    const normalized = normalizeText(text);
    if (!normalized) return "other";
    let best = "other";
    let points = 0;
    for (const key of categoryPrecedence) {
        const score = keywordHits(normalized, categories[key].words);
        if (score > points) {
            best = key;
            points = score;
        }
    }
    return best;
}

const emergencyPatterns = [
    // Fire, smoke, or burning hazards in an active incident context
    /\b(?:fire\s+alarm|caught\s+fire|on\s+fire|fire\s+in\b|fire\s+broke\s+out|aag\s+lag)/,
    /\b(?:smell\s+(?:something\s+)?burnt|burning\s+smell|wires?\s+burning|burning\s+wires?)\b/,
    /\b(?:sparking|short[\s-]?circuit|electric\s+shock)\b/,
    /\bsmoke\s+(?:is\s+)?(?:coming|pouring|rising)\s+from\b/,
    /\b(?:socket|switchboard|panel|wire|wiring|equipment|charger|appliance)\b[^.!?\n]*\b(?:is\s+smoking|was\s+smoking|smoke)\b/,
    /\b(?:smoking\s+(?:socket|switchboard|panel|wire|wiring|equipment|charger))\b/,
    /\bsmell(?:ing)?\s+smoke\b/,
    // Acute medical emergencies (English & Hinglish)
    /\b(?:vomiting|ulti|behosh|unconscious|fainted|fainting|bleeding|seizure|food\s+poisoning|ambulance|medical\s+emergency)\b/,
    /\b(?:getting|fell|falling|feeling)\s+sick\b[^.!?\n]*\b(?:mess|food|khana|water|paani|hostel|students|log)\b/,
    /\b(?:mess|food|khana|water|paani)\b[^.!?\n]*\b(?:getting\s+sick|fell\s+sick|tabiyat|beemar)\b/,
    /\b(?:tabiyat\s+(?:zyada\s+)?kharab|serious(?:ly)?\s+(?:ill|sick)|hospitali[sz]ed|rushed\s+to\s+hospital)\b/,
    // Lift or physical entrapment
    /\b(?:trapped\s+(?:in|inside)|(?:lift|elevator)\b[^.!?\n]*\b(?:trapped|stuck|phans\w*)|(?:trapped|stuck|phans\w*)\b[^.!?\n]*\b(?:lift|elevator))\b/,
];

/**
 * Return true when normalized text describes an active safety, fire, electrical,
 * medical, or entrapment emergency rather than an incidental keyword mention.
 */
function isEmergency(note) {
    return emergencyPatterns.some(pattern => pattern.test(note));
}

const negatedUrgencyPattern = /\b(?:not|isn['’]t|is\s+not|aren['’]t|are\s+not|wasn['’]t|was\s+not|no|non|nothing|neither|without)\b(?:[\s-]+\b(?:an?|too|very|really|super|that|so|particularly|any|at\s+all)\b)*[\s-]+\b(?:urgent(?:\s+action)?|emergency|immediate\s+action)\b/g;
const nonEmergencyUrgentPhrase = /\burgent\s+care\s+(?:form|notice|poster|pdf|sheet|folder)\b/g;

/**
 * Return true when normalized text explicitly indicates urgency outside of
 * negated phrases (e.g., "not urgent", "isn't urgent") or document titles.
 */
function hasExplicitUrgency(note) {
    const cleaned = note
        .replace(negatedUrgencyPattern, " ")
        .replace(nonEmergencyUrgentPhrase, " ");
    return /\burgent\b/.test(cleaned);
}

export function priorityFor(text) {
    const note = normalizeText(text);
    if (isEmergency(note) || hasExplicitUrgency(note)) return "high";
    if (/\b(?:stopped|can't open|doesn't open|wrong room)\b/.test(note)) return "medium";

    return "low";
}

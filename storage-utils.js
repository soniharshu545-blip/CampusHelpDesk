const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_CANDIDATE_RE = /(?<![A-Za-z0-9-])(?:\+?\d[\d\s().-]{7,18}\d)(?!\d)/g;

const istDateTime = new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});
const istDateOnly = new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
});

export function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function cleanText(value, maxLen = 500) {
    return String(value ?? "")
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
        .trim()
        .slice(0, maxLen);
}

export function hasNoHtmlAngles(text) {
    return !/[<>]/.test(String(text ?? ""));
}

/**
 * Redact email addresses and phone numbers from user-authored public descriptions
 * without corrupting dates or campus room numbers.
 */
export function scrubContactPII(value) {
    let text = String(value ?? "");
    text = text.replace(EMAIL_RE, "[redacted contact]");
    text = text.replace(PHONE_CANDIDATE_RE, match => {
        if (/^\d{4}-\d{2}-\d{2}(?:[T\s]|$)/.test(match)) return match;
        const digits = match.replace(/\D/g, "");
        return digits.length >= 9 && digits.length <= 15 ? "[redacted contact]" : match;
    });
    return text;
}

export function containsContactPII(value) {
    const raw = String(value ?? "");
    if (EMAIL_RE.test(raw)) {
        EMAIL_RE.lastIndex = 0;
        return true;
    }
    const matches = raw.match(PHONE_CANDIDATE_RE) ?? [];
    for (const m of matches) {
        if (/^\d{4}-\d{2}-\d{2}/.test(m)) continue;
        const digits = m.replace(/\D/g, "");
        if (digits.length >= 9 && digits.length <= 15) return true;
    }
    return false;
}

export function requireSignedIn(actor, message = "Sign in before performing this action.") {
    if (!actor || typeof actor.id !== "string" || !actor.id.trim()) {
        throw new Error(message);
    }
}

export function requireStaff(actor, message = "Only helpdesk staff can perform this action.") {
    requireSignedIn(actor, message);
    if (actor.role !== "Staff") {
        throw new Error(message);
    }
}

export function formatWhen(iso) {
    if (!iso) return "Unavailable";
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? "Unavailable" : istDateTime.format(new Date(ms));
}

export function formatDateShort(iso) {
    if (!iso) return "Not set";
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? "Not set" : istDateOnly.format(new Date(ms));
}

/**
 * BUG-09 compatible localStorage reader: never overwrites corrupted JSON or unexpected structure.
 */
export function safeReadStorage(key, emptyFn, sanitizeFn, label = "feature data") {
    let raw;
    try {
        raw = localStorage.getItem(key);
    } catch {
        return { status: "corrupted", writable: false, data: emptyFn(), skippedCount: 0, error: `Saved ${label} could not be accessed.` };
    }
    if (raw === null) {
        return { status: "empty", writable: true, data: emptyFn(), skippedCount: 0, error: "" };
    }
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return {
            status: "corrupted",
            writable: false,
            data: emptyFn(),
            skippedCount: 0,
            error: `Saved ${label} in this browser is corrupted and could not be loaded. Existing storage was left untouched.`,
        };
    }
    if (!isPlainObject(parsed)) {
        return {
            status: "corrupted",
            writable: false,
            data: emptyFn(),
            skippedCount: 0,
            error: `Saved ${label} has an unexpected format. Existing storage was left untouched.`,
        };
    }
    return sanitizeFn(parsed);
}

/**
 * Safely persist JSON to localStorage without swallowing QuotaExceededError or mutating prior storage on failure.
 */
export function safeWriteStorage(key, payload, fullMessage = "Browser storage is full. Your changes were not saved and existing data was preserved.") {
    try {
        localStorage.setItem(key, JSON.stringify(payload));
    } catch (error) {
        const isQuota = error?.name === "QuotaExceededError"
            || error?.name === "NS_ERROR_DOM_QUOTA_REACHED"
            || error?.code === 22
            || error?.code === 1014
            || /quota|storage/i.test(String(error?.message ?? ""));
        if (isQuota) throw new Error(fullMessage);
        throw error;
    }
}

export function makeId(prefix) {
    if (typeof crypto?.randomUUID === "function") {
        return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    }
    return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}

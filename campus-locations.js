export const LOCATION_TYPES = {
    classroom: "Classrooms",
    hostel: "Hostels & Mess",
    lab: "Laboratories",
    library: "Libraries",
    facility: "Other Campus Facilities",
};

export const REGISTERED_LOCATIONS = [
    // Classrooms
    { code: "CLS-A302", label: "Room A302", type: "classroom", building: "Academic Block A" },
    { code: "CLS-B104", label: "Classroom B104", type: "classroom", building: "Academic Block B" },
    { code: "CLS-SEM1", label: "Seminar Room 1", type: "classroom", building: "Academic Block A" },
    // Hostels & Mess
    { code: "HST-NK217", label: "Neelkanth Hostel Room 217", type: "hostel", building: "Neelkanth Hostel" },
    { code: "HST-NK305", label: "Neelkanth Hostel Room 305", type: "hostel", building: "Neelkanth Hostel" },
    { code: "HST-SAT101", label: "Satpura Hostel", type: "hostel", building: "Satpura Hostel" },
    { code: "HST-VND101", label: "Vindhya Hostel", type: "hostel", building: "Vindhya Hostel" },
    { code: "HST-LIFT", label: "Hostel Lift", type: "hostel", building: "Neelkanth Hostel" },
    { code: "HST-MESS", label: "Mess & Canteen", type: "hostel", building: "Central Mess" },
    // Laboratories
    { code: "LAB-C204", label: "Chemistry Lab C204", type: "lab", building: "Science Block C" },
    { code: "LAB-C207", label: "Electronics Lab C207", type: "lab", building: "Science Block C" },
    { code: "LAB-COMP", label: "Computer Lab", type: "lab", building: "Academic Block A" },
    { code: "LAB-PHYS", label: "Physics Lab", type: "lab", building: "Science Block C" },
    // Libraries
    { code: "LIB-MAIN", label: "Library", type: "library", building: "Central Library" },
    { code: "LIB-READ", label: "Library Reading Hall", type: "library", building: "Central Library" },
    // Other Facilities
    { code: "FAC-COMM", label: "Common Room", type: "facility", building: "Student Center" },
    { code: "FAC-STU", label: "Student Office", type: "facility", building: "Admin Block" },
    { code: "FAC-ACC", label: "Accounts Office", type: "facility", building: "Admin Block" },
    { code: "FAC-CENT", label: "Central Office", type: "facility", building: "Admin Block" },
];

const QR_PREFIX = "CAMPUS-HELPDESK:LOC:";
const byCode = new Map(REGISTERED_LOCATIONS.map(loc => [loc.code.toUpperCase(), loc]));
const byLabel = new Map(REGISTERED_LOCATIONS.map(loc => [loc.label.toLowerCase(), loc]));

export function findRegisteredLocation(codeOrLabel) {
    const clean = String(codeOrLabel ?? "").trim();
    if (!clean) return null;
    return byCode.get(clean.toUpperCase()) ?? byLabel.get(clean.toLowerCase()) ?? null;
}

export function encodeLocationQrPayload(code) {
    const loc = findRegisteredLocation(code);
    if (!loc) throw new Error("Location is not in the registered campus directory.");
    return `${QR_PREFIX}${loc.code}`;
}

export function buildLocationShareUrl(code, baseHref = "") {
    const loc = findRegisteredLocation(code);
    if (!loc) throw new Error("Location is not in the registered campus directory.");
    if (!baseHref) return `?loc=${encodeURIComponent(loc.code)}`;
    try {
        const url = new URL(baseHref);
        url.searchParams.set("loc", loc.code);
        return url.toString();
    } catch {
        return `?loc=${encodeURIComponent(loc.code)}`;
    }
}

/**
 * Validate a scanned or pasted QR string strictly against REGISTERED_LOCATIONS.
 * Unregistered payloads or arbitrary strings are rejected cleanly.
 */
export function validateLocationQrPayload(rawPayload) {
    const raw = String(rawPayload ?? "").trim();
    if (!raw || raw.length > 300) {
        return { valid: false, error: "Enter or scan a valid Campus Helpdesk QR code." };
    }

    let candidateCode = "";
    if (raw.toUpperCase().startsWith(QR_PREFIX)) {
        candidateCode = raw.slice(QR_PREFIX.length).trim();
    } else if (/^[a-z]+-[a-z0-9]+$/i.test(raw)) {
        candidateCode = raw;
    } else if (/^https?:\/\//i.test(raw) || raw.includes("?loc=") || raw.includes("#loc=")) {
        try {
            const parsed = raw.startsWith("http") ? new URL(raw) : new URL(raw.startsWith("?") ? `http://local/${raw}` : `http://local/${raw.replace(/^#/, "?")}`);
            candidateCode = parsed.searchParams.get("loc") || parsed.hash.replace(/^#loc=/i, "");
        } catch {
            return { valid: false, error: "Malformed QR location URL." };
        }
    } else if (raw.startsWith("{") && raw.endsWith("}")) {
        try {
            const json = JSON.parse(raw);
            if (json && typeof json === "object") {
                candidateCode = String(json.code ?? json.campusHelpdeskLocation ?? "").trim();
            }
        } catch {
            return { valid: false, error: "Malformed QR JSON payload." };
        }
    } else {
        return { valid: false, error: "Unrecognized QR format. Only registered Campus Helpdesk location QR codes are accepted." };
    }

    const matched = byCode.get(String(candidateCode).toUpperCase());
    if (!matched) {
        return { valid: false, error: "QR code does not match any registered campus location." };
    }

    return { valid: true, location: { ...matched } };
}

export function noticeTargetDirectory() {
    const zones = [...new Set(REGISTERED_LOCATIONS.map(l => l.building))];
    return {
        zones,
        locations: REGISTERED_LOCATIONS.map(l => ({ ...l })),
    };
}

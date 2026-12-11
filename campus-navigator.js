import { LOCATION_TYPES, REGISTERED_LOCATIONS, findRegisteredLocation } from "./campus-locations.js";
import { MAP_GROUP_LABELS, matchTicketToRegisteredLocation } from "./campus-map.js";
import { priorityFor } from "./rules.js";

export const LOCATOR_CONFIG_STORAGE_KEY = "campus-helpdesk-locator-config-v1";

/**
 * Schematic campus entrances & waypoints anchored on the same 960x560 map canvas.
 * Clearly labeled conceptual fallback unless staff marks nodes/pathways verified.
 */
export const CAMPUS_WAYPOINTS = [
    { code: "MAIN-GATE", label: "Campus Main Entrance", building: "Campus Main Entrance", type: "entrance", x: 520, y: 270 },
    { code: "HUB-ACAD", label: "Academic Quad Junction", building: "Academic Quad", type: "corridor", x: 350, y: 205 },
    { code: "HUB-HOSTEL", label: "Hostel Spine Walkway", building: "Hostel Zone", type: "corridor", x: 310, y: 315 },
    { code: "HUB-ADMIN", label: "Admin Plaza", building: "Admin Block", type: "corridor", x: 690, y: 295 },
];

export const BUILDING_REGISTRY = [
    { building: "Campus Main Entrance", area: "entrance", areaLabel: "Entrances & Pathways", defaultCoords: { x: 520, y: 270 } },
    { building: "Academic Block A", area: "classroom", areaLabel: MAP_GROUP_LABELS.classroom, defaultCoords: { x: 180, y: 155 } },
    { building: "Academic Block B", area: "classroom", areaLabel: MAP_GROUP_LABELS.classroom, defaultCoords: { x: 255, y: 115 } },
    { building: "Science Block C", area: "lab", areaLabel: MAP_GROUP_LABELS.lab, defaultCoords: { x: 505, y: 150 } },
    { building: "Central Library", area: "library", areaLabel: MAP_GROUP_LABELS.library, defaultCoords: { x: 795, y: 155 } },
    { building: "Neelkanth Hostel", area: "hostel", areaLabel: MAP_GROUP_LABELS.hostel, defaultCoords: { x: 185, y: 405 } },
    { building: "Satpura Hostel", area: "hostel", areaLabel: MAP_GROUP_LABELS.hostel, defaultCoords: { x: 390, y: 365 } },
    { building: "Vindhya Hostel", area: "hostel", areaLabel: MAP_GROUP_LABELS.hostel, defaultCoords: { x: 485, y: 455 } },
    { building: "Central Mess", area: "hostel", areaLabel: MAP_GROUP_LABELS.hostel, defaultCoords: { x: 345, y: 465 } },
    { building: "Student Center", area: "facility", areaLabel: MAP_GROUP_LABELS.facility, defaultCoords: { x: 650, y: 365 } },
    { building: "Admin Block", area: "facility", areaLabel: MAP_GROUP_LABELS.facility, defaultCoords: { x: 785, y: 420 } },
];

/**
 * Default conceptual schematic campus pathways between campus buildings & hubs.
 * Intentionally excludes fabricated distances or walking times.
 * Some secondary buildings (e.g. Vindhya Hostel if unlinked, or unmapped manual locations)
 * demonstrate honest incomplete-route fallback until staff configure/verify pathways.
 */
export const DEFAULT_CAMPUS_PATHWAYS = [
    { id: "P-GATE-ACAD", from: "Campus Main Entrance", to: "Academic Quad", note: "Conceptual courtyard walk toward academic blocks", verified: false },
    { id: "P-ACAD-BLKA", from: "Academic Quad", to: "Academic Block A", note: "Conceptual walkway to Academic Block A", verified: false },
    { id: "P-ACAD-BLKB", from: "Academic Quad", to: "Academic Block B", note: "Conceptual walkway to Academic Block B", verified: false },
    { id: "P-ACAD-SCIC", from: "Academic Quad", to: "Science Block C", note: "Conceptual covered passage to Science & Lab block", verified: false },
    { id: "P-GATE-ADMIN", from: "Campus Main Entrance", to: "Admin Plaza", note: "Conceptual central path", verified: false },
    { id: "P-ADMIN-LIB", from: "Admin Plaza", to: "Central Library", note: "Conceptual walk north toward Library steps", verified: false },
    { id: "P-ADMIN-STU", from: "Admin Plaza", to: "Student Center", note: "Conceptual walkway to Student Center", verified: false },
    { id: "P-ADMIN-ADM", from: "Admin Plaza", to: "Admin Block", note: "Conceptual entrance path to Admin offices", verified: false },
    { id: "P-GATE-HOST", from: "Campus Main Entrance", to: "Hostel Zone", note: "Conceptual main hostel approach road", verified: false },
    { id: "P-HOST-NEEL", from: "Hostel Zone", to: "Neelkanth Hostel", note: "Conceptual path to Neelkanth Hostel gate", verified: false },
    { id: "P-HOST-SAT", from: "Hostel Zone", to: "Satpura Hostel", note: "Conceptual path to Satpura Hostel", verified: false },
    { id: "P-HOST-MESS", from: "Hostel Zone", to: "Central Mess", note: "Conceptual path to Central Mess", verified: false },
];

/**
 * Default indoor schematic floor templates anchored strictly on registered locations
 * and documented text cues (e.g. Neelkanth 2nd Floor Room 217 & Ground/1st Lift).
 * All defaults carry verified: false, schematicOnly: true unless confirmed by staff.
 */
export const DEFAULT_BUILDING_FLOORS = {
    "Academic Block A": {
        verified: false,
        floors: ["Ground Floor", "1st Floor", "2nd Floor", "3rd Floor"],
        nodes: [
            { id: "ABA-ENT", label: "Main Porch Entrance", type: "entrance", floor: "Ground Floor", x: 40, y: 155, landmark: "Notice board lobby" },
            { id: "ABA-COR-G", label: "Ground Corridor", type: "corridor", floor: "Ground Floor", x: 185, y: 105, landmark: "Central hall" },
            { id: "ABA-STR", label: "Central Staircase", type: "stairs", floor: "Ground Floor", x: 335, y: 150, landmark: "East stairwell" },
            { id: "ABA-COMP", label: "Computer Lab", code: "LAB-COMP", type: "lab", floor: "Ground Floor", x: 250, y: 60, landmark: "Near Ground East Wing" },
            { id: "ABA-SEM1", label: "Seminar Room 1", code: "CLS-SEM1", type: "room", floor: "1st Floor", x: 165, y: 65, landmark: "North wing corridor" },
            { id: "ABA-STR-1", label: "Central Staircase", type: "stairs", floor: "1st Floor", x: 335, y: 150, landmark: "East stairwell" },
            { id: "ABA-A302", label: "Room A302", code: "CLS-A302", type: "room", floor: "3rd Floor", x: 160, y: 65, landmark: "Near lecture hall corridor" },
            { id: "ABA-STR-3", label: "Central Staircase", type: "stairs", floor: "3rd Floor", x: 335, y: 150, landmark: "East stairwell" },
        ],
    },
    "Academic Block B": {
        verified: false,
        floors: ["Ground Floor", "1st Floor"],
        nodes: [
            { id: "ABB-ENT", label: "West Entrance", type: "entrance", floor: "Ground Floor", x: 45, y: 150, landmark: "Academic walkway" },
            { id: "ABB-STR", label: "Block B Stairs", type: "stairs", floor: "Ground Floor", x: 345, y: 150, landmark: "Lobby stairs" },
            { id: "ABB-B104", label: "Classroom B104", code: "CLS-B104", type: "room", floor: "1st Floor", x: 180, y: 65, landmark: "First floor main wing" },
        ],
    },
    "Science Block C": {
        verified: false,
        floors: ["Ground Floor", "2nd Floor"],
        nodes: [
            { id: "SBC-ENT", label: "Lab Block Entrance", type: "entrance", floor: "Ground Floor", x: 45, y: 155, landmark: "Safety assembly board" },
            { id: "SBC-STR", label: "Science Block Stairs", type: "stairs", floor: "Ground Floor", x: 345, y: 150, landmark: "East stairway" },
            { id: "SBC-PHYS", label: "Physics Lab", code: "LAB-PHYS", type: "lab", floor: "Ground Floor", x: 205, y: 65, landmark: "Ground apparatus wing" },
            { id: "SBC-C204", label: "Chemistry Lab C204", code: "LAB-C204", type: "lab", floor: "2nd Floor", x: 130, y: 65, landmark: "Fume hood corridor" },
            { id: "SBC-C207", label: "Electronics Lab C207", code: "LAB-C207", type: "lab", floor: "2nd Floor", x: 265, y: 65, landmark: "Near power bench" },
            { id: "SBC-STR-2", label: "Science Block Stairs", type: "stairs", floor: "2nd Floor", x: 345, y: 150, landmark: "East stairway" },
        ],
    },
    "Central Library": {
        verified: false,
        floors: ["Ground Floor", "1st Floor"],
        nodes: [
            { id: "LIB-ENT", label: "Library Main Gate", type: "entrance", floor: "Ground Floor", x: 45, y: 155, landmark: "ID scan turnstile" },
            { id: "LIB-DESK", label: "Library", code: "LIB-MAIN", type: "facility", floor: "Ground Floor", x: 200, y: 70, landmark: "Issue/return counter" },
            { id: "LIB-STR", label: "Atrium Staircase", type: "stairs", floor: "Ground Floor", x: 345, y: 150, landmark: "Reading hall stairs" },
            { id: "LIB-READ", label: "Library Reading Hall", code: "LIB-READ", type: "facility", floor: "1st Floor", x: 205, y: 70, landmark: "Silent study tables" },
        ],
    },
    "Neelkanth Hostel": {
        verified: false,
        floors: ["Ground Floor", "1st Floor", "2nd Floor", "3rd Floor"],
        nodes: [
            { id: "NK-ENT", label: "Hostel Reception Gate", type: "entrance", floor: "Ground Floor", x: 45, y: 155, landmark: "Warden counter" },
            { id: "NK-LIFT-G", label: "Hostel Lift", code: "HST-LIFT", type: "lift", floor: "Ground Floor", x: 315, y: 150, landmark: "Center elevator shaft" },
            { id: "NK-STR-G", label: "Main Staircase", type: "stairs", floor: "Ground Floor", x: 365, y: 150, landmark: "Beside lift" },
            { id: "NK-LIFT-1", label: "Hostel Lift (1st Floor)", type: "lift", floor: "1st Floor", x: 315, y: 150, landmark: "1st Floor landing" },
            { id: "NK-217", label: "Neelkanth Hostel Room 217", code: "HST-NK217", type: "room", floor: "2nd Floor", x: 165, y: 65, landmark: "Second floor corridor" },
            { id: "NK-LIFT-2", label: "Hostel Lift (2nd Floor)", type: "lift", floor: "2nd Floor", x: 315, y: 150, landmark: "2nd Floor landing" },
            { id: "NK-305", label: "Neelkanth Hostel Room 305", code: "HST-NK305", type: "room", floor: "3rd Floor", x: 195, y: 65, landmark: "Third floor east row" },
            { id: "NK-LIFT-3", label: "Hostel Lift (3rd Floor)", type: "lift", floor: "3rd Floor", x: 315, y: 150, landmark: "3rd Floor landing" },
        ],
    },
    "Satpura Hostel": {
        verified: false,
        floors: ["Ground Floor", "1st Floor"],
        nodes: [
            { id: "SAT-ENT", label: "Satpura Entry", type: "entrance", floor: "Ground Floor", x: 45, y: 155, landmark: "Main desk" },
            { id: "SAT-BASE", label: "Satpura Hostel", code: "HST-SAT101", type: "facility", floor: "Ground Floor", x: 195, y: 70, landmark: "Common wing" },
        ],
    },
    "Central Mess": {
        verified: false,
        floors: ["Ground Floor"],
        nodes: [
            { id: "MESS-ENT", label: "Mess Dining Entry", type: "entrance", floor: "Ground Floor", x: 45, y: 155, landmark: "Wash area" },
            { id: "MESS-HALL", label: "Mess & Canteen", code: "HST-MESS", type: "facility", floor: "Ground Floor", x: 205, y: 75, landmark: "Serving counter" },
        ],
    },
    "Student Center": {
        verified: false,
        floors: ["Ground Floor"],
        nodes: [
            { id: "SC-ENT", label: "Center Entrance", type: "entrance", floor: "Ground Floor", x: 45, y: 155, landmark: "Canteen archway" },
            { id: "SC-COMM", label: "Common Room", code: "FAC-COMM", type: "facility", floor: "Ground Floor", x: 210, y: 75, landmark: "By the canteen" },
        ],
    },
    "Admin Block": {
        verified: false,
        floors: ["Ground Floor"],
        nodes: [
            { id: "ADM-ENT", label: "Admin Reception", type: "entrance", floor: "Ground Floor", x: 45, y: 155, landmark: "Front porch" },
            { id: "ADM-STU", label: "Student Office", code: "FAC-STU", type: "facility", floor: "Ground Floor", x: 155, y: 65, landmark: "Desk counters 1-4" },
            { id: "ADM-ACC", label: "Accounts Office", code: "FAC-ACC", type: "facility", floor: "Ground Floor", x: 265, y: 65, landmark: "Fee counter" },
            { id: "ADM-CENT", label: "Central Office", code: "FAC-CENT", type: "facility", floor: "Ground Floor", x: 345, y: 115, landmark: "Side gate courier desk" },
        ],
    },
};

function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Corruption-safe localStorage read for custom floors, rooms, landmarks, and campus pathways.
 */
export function readLocatorConfigState() {
    let raw;
    try {
        raw = localStorage.getItem(LOCATOR_CONFIG_STORAGE_KEY);
    } catch {
        return {
            status: "corrupted", writable: false, customBuildings: {}, customPathways: [], verifiedBuildings: {}, error: "Locator configuration storage could not be accessed.",
        };
    }
    if (raw === null) {
        return { status: "empty", writable: true, customBuildings: {}, customPathways: [], verifiedBuildings: {}, error: "" };
    }
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return {
            status: "corrupted", writable: false, customBuildings: {}, customPathways: [], verifiedBuildings: {}, error: "Saved locator configuration is corrupted and was left untouched.",
        };
    }
    if (!isPlainObject(parsed)) {
        return {
            status: "corrupted", writable: false, customBuildings: {}, customPathways: [], verifiedBuildings: {}, error: "Saved locator configuration format is invalid and was left untouched.",
        };
    }

    const customBuildings = isPlainObject(parsed.customBuildings) ? parsed.customBuildings : {};
    const customPathways = Array.isArray(parsed.customPathways)
        ? parsed.customPathways.filter(p => isPlainObject(p) && typeof p.from === "string" && typeof p.to === "string" && p.from.trim() && p.to.trim())
        : [];
    const verifiedBuildings = isPlainObject(parsed.verifiedBuildings) ? parsed.verifiedBuildings : {};

    return { status: "ok", writable: true, customBuildings, customPathways, verifiedBuildings, error: "" };
}

function persistLocatorConfig(config) {
    localStorage.setItem(LOCATOR_CONFIG_STORAGE_KEY, JSON.stringify(config));
}

export function getMergedLocatorCatalog() {
    const cfg = readLocatorConfigState();
    const floorsByBuilding = {};

    for (const b of BUILDING_REGISTRY) {
        if (b.building === "Campus Main Entrance") continue;
        const base = DEFAULT_BUILDING_FLOORS[b.building] ?? { verified: false, floors: [], nodes: [] };
        const extra = isPlainObject(cfg.customBuildings[b.building]) ? cfg.customBuildings[b.building] : {};
        const floorSet = new Set(base.floors);
        for (const f of Array.isArray(extra.floors) ? extra.floors : []) {
            if (typeof f === "string" && f.trim()) floorSet.add(f.trim());
        }
        const nodes = [...base.nodes];
        for (const n of Array.isArray(extra.nodes) ? extra.nodes : []) {
            if (isPlainObject(n) && typeof n.label === "string" && n.label.trim() && typeof n.floor === "string" && n.floor.trim()) {
                floorSet.add(n.floor.trim());
                nodes.push({
                    id: String(n.id || `CUST-${nodes.length + 1}`),
                    label: n.label.trim(),
                    code: typeof n.code === "string" ? n.code.trim() : "",
                    type: ["entrance", "stairs", "lift", "corridor", "lab", "facility", "room"].includes(n.type) ? n.type : "room",
                    floor: n.floor.trim(),
                    x: Math.max(25, Math.min(395, Number(n.x) || 200)),
                    y: Math.max(25, Math.min(175, Number(n.y) || 95)),
                    landmark: typeof n.landmark === "string" ? n.landmark.trim() : "",
                    custom: true,
                });
            }
        }
        floorsByBuilding[b.building] = {
            verified: Boolean(cfg.verifiedBuildings[b.building] ?? base.verified),
            floors: [...floorSet],
            nodes,
        };
    }

    const pathways = [
        ...DEFAULT_CAMPUS_PATHWAYS,
        ...cfg.customPathways.map((p, idx) => ({
            id: String(p.id || `P-CUST-${idx + 1}`),
            from: p.from.trim(),
            to: p.to.trim(),
            note: typeof p.note === "string" && p.note.trim() ? p.note.trim() : `Configured passage between ${p.from} and ${p.to}`,
            verified: Boolean(p.verified),
            custom: true,
        })),
    ];

    return {
        configState: cfg,
        buildings: BUILDING_REGISTRY.filter(b => b.building !== "Campus Main Entrance"),
        startingPoints: [
            { key: "Campus Main Entrance", label: "Campus Main Entrance (Main Gate)", building: "Campus Main Entrance", code: "MAIN-GATE" },
            ...REGISTERED_LOCATIONS.map(l => ({
                key: l.code,
                label: `${l.label} (${l.building})`,
                building: l.building,
                code: l.code,
                locationLabel: l.label,
            })),
        ],
        floorsByBuilding,
        pathways,
    };
}

/**
 * Staff-only configuration: add a floor, room, stairs, lift, entrance, or landmark to a building.
 */
export function addConfiguredFloorNode({ building, floor, label, type = "room", landmark = "", x = 200, y = 95 }, actor) {
    if (actor?.role !== "Staff") throw new Error("Only helpdesk staff can configure campus floors and rooms.");
    const cleanBldg = String(building ?? "").trim();
    const cleanFloor = String(floor ?? "").trim();
    const cleanLabel = String(label ?? "").trim();
    if (!cleanBldg || !DEFAULT_BUILDING_FLOORS[cleanBldg] && !BUILDING_REGISTRY.some(b => b.building === cleanBldg)) {
        throw new Error("Select a valid campus building.");
    }
    if (!cleanFloor || cleanFloor.length > 40) throw new Error("Enter a valid floor label (e.g. 2nd Floor).");
    if (!cleanLabel || cleanLabel.length > 80) throw new Error("Enter a room, stairs, lift, entrance, or facility name.");

    const cfg = readLocatorConfigState();
    if (!cfg.writable) throw new Error(cfg.error);

    const nextBldgs = { ...cfg.customBuildings };
    const existing = isPlainObject(nextBldgs[cleanBldg]) ? nextBldgs[cleanBldg] : { floors: [], nodes: [] };
    const floors = [...new Set([...(existing.floors ?? []), cleanFloor])];
    const nodes = [
        ...(existing.nodes ?? []),
        {
            id: "NODE-" + Date.now().toString(36).toUpperCase(),
            label: cleanLabel,
            floor: cleanFloor,
            type: ["entrance", "stairs", "lift", "corridor", "lab", "facility", "room"].includes(type) ? type : "room",
            landmark: String(landmark ?? "").trim().slice(0, 100),
            x: Math.max(25, Math.min(395, Number(x) || 200)),
            y: Math.max(25, Math.min(175, Number(y) || 95)),
        },
    ];
    nextBldgs[cleanBldg] = { floors, nodes };
    persistLocatorConfig({
        customBuildings: nextBldgs,
        customPathways: cfg.customPathways,
        verifiedBuildings: cfg.verifiedBuildings,
    });
}

export function addConfiguredPathway({ from, to, note = "", verified = false }, actor) {
    if (actor?.role !== "Staff") throw new Error("Only helpdesk staff can configure campus routes.");
    const f = String(from ?? "").trim();
    const t = String(to ?? "").trim();
    if (!f || !t || f === t) throw new Error("Select two distinct buildings or junctions to connect.");

    const cfg = readLocatorConfigState();
    if (!cfg.writable) throw new Error(cfg.error);
    const nextPaths = [
        ...cfg.customPathways,
        { id: "PATH-" + Date.now().toString(36).toUpperCase(), from: f, to: t, note: String(note ?? "").trim(), verified: Boolean(verified) },
    ];
    persistLocatorConfig({
        customBuildings: cfg.customBuildings,
        customPathways: nextPaths,
        verifiedBuildings: cfg.verifiedBuildings,
    });
}

/**
 * Validate and normalize structured intake location inputs cleanly alongside backward-compatible string format.
 */
export function validateStructuredLocation({ area = "", building = "", floor = "", room = "", landmark = "", manualText = "" } = {}) {
    const cleanArea = String(area ?? "").trim();
    const cleanBldg = String(building ?? "").trim();
    const cleanFloor = String(floor ?? "").trim();
    const cleanRoom = String(room ?? "").trim();
    const cleanLandmark = String(landmark ?? "").trim();
    const cleanManual = String(manualText ?? "").trim();

    for (const val of [cleanArea, cleanBldg, cleanFloor, cleanRoom, cleanLandmark, cleanManual]) {
        if (/[<>]/.test(val)) {
            return { ok: false, message: "Location fields cannot contain HTML angle brackets." };
        }
        if (val.length > 120) {
            return { ok: false, message: "Location text must be 120 characters or fewer." };
        }
    }

    const reg = findRegisteredLocation(cleanRoom) || findRegisteredLocation(cleanManual);
    let displayLocation = cleanManual;
    if (!displayLocation && (cleanBldg || cleanRoom)) {
        if (reg && !cleanLandmark && (!cleanFloor || reg.building === cleanBldg)) {
            displayLocation = reg.label;
        } else {
            const parts = [cleanBldg, cleanFloor, cleanRoom].filter(Boolean);
            displayLocation = parts.join(" · ") + (cleanLandmark ? ` (${cleanLandmark})` : "");
        }
    }

    const verifiedLocation = Boolean(reg);
    const hasStructured = Boolean(cleanArea || cleanBldg || cleanFloor || cleanRoom || cleanLandmark);

    return {
        ok: true,
        location: displayLocation,
        locationDetails: (hasStructured || reg)
            ? {
                area: cleanArea || (reg ? (MAP_GROUP_LABELS[reg.type] ?? "Other Facilities") : (cleanBldg ? "Building" : "Manual")),
                building: cleanBldg || reg?.building || "",
                floor: cleanFloor,
                room: cleanRoom || reg?.label || "",
                landmark: cleanLandmark,
                locationCode: reg?.code ?? "",
                manual: Boolean(!reg && (cleanManual || cleanRoom)),
                verifiedLocation,
            }
            : null,
    };
}

/**
 * Extract honest locator resolution target from any ticket (both structured new complaints and legacy seed tickets).
 */
export function resolveTicketDestination(ticket) {
    if (!ticket || typeof ticket !== "object") {
        return { found: false, verifiedLocation: false, building: "", floor: "", room: "", landmark: "", locationCode: "", note: "No complaint selected." };
    }
    const details = isPlainObject(ticket.locationDetails) ? ticket.locationDetails : null;
    const reg = (details?.locationCode ? findRegisteredLocation(details.locationCode) : null)
        || matchTicketToRegisteredLocation(ticket);
    const catalog = getMergedLocatorCatalog();

    let building = details?.building || reg?.building || "";
    let floor = details?.floor || "";
    let room = details?.room || reg?.label || "";
    const landmark = details?.landmark || "";
    const locationCode = details?.locationCode || reg?.code || "";

    // Inspect configured floor nodes cleanly for registered codes or matching floor cues in complaint text
    if (building && catalog.floorsByBuilding[building]) {
        const schema = catalog.floorsByBuilding[building];
        const matchedNode = schema.nodes.find(n =>
            (locationCode && n.code === locationCode)
            || (room && n.label.toLowerCase() === room.toLowerCase()),
        );
        if (matchedNode && !floor) floor = matchedNode.floor;
    }

    if (!floor && /\bsecond\s+floor|2nd\s+floor\b/i.test(`${ticket.location ?? ""} ${ticket.text ?? ""}`)) floor = "2nd Floor";
    else if (!floor && /\bfirst\s+floor|1st\s+floor\b/i.test(`${ticket.location ?? ""} ${ticket.text ?? ""}`)) floor = "1st Floor";
    else if (!floor && /\bground\s+floor\b/i.test(`${ticket.location ?? ""} ${ticket.text ?? ""}`)) floor = "Ground Floor";

    if (building) {
        const bMeta = BUILDING_REGISTRY.find(b => b.building === building);
        const exactMatch = Boolean(reg);
        const roomPinned = Boolean(building && floor && room && catalog.floorsByBuilding[building]?.nodes.some(
            n => n.floor === floor && (n.code === locationCode || n.label.toLowerCase() === room.toLowerCase()),
        ));
        return {
            found: true,
            verifiedLocation: exactMatch,
            roomPinned,
            building,
            areaLabel: details?.area || bMeta?.areaLabel || "Campus Area",
            floor,
            room,
            landmark,
            locationCode,
            displayText: ticket.location || [building, floor, room].filter(Boolean).join(" · "),
            note: exactMatch
                ? (roomPinned ? "Matched to configured campus building and schematic floor slot." : "Matched to registered campus building; exact indoor floor geometry is unverified.")
                : "Matched to building only — exact room coordinates are not verified in the floor directory.",
        };
    }

    const rawLoc = String(ticket.location ?? "").trim();
    return {
        found: false,
        verifiedLocation: false,
        roomPinned: false,
        building: "",
        areaLabel: "Unmapped",
        floor,
        room: rawLoc,
        landmark,
        locationCode: "",
        displayText: rawLoc || "No location specified in complaint",
        note: rawLoc
            ? `Manual location "${rawLoc}" is not mapped to a registered building pin; verify with the requester or inspect listed campus area.`
            : "This complaint has no recorded campus location yet.",
    };
}

function buildingCenterCoords(nodeName) {
    const wp = CAMPUS_WAYPOINTS.find(w => w.building === nodeName);
    if (wp) return { x: wp.x, y: wp.y, label: wp.label };
    const b = BUILDING_REGISTRY.find(x => x.building === nodeName);
    if (b) return { x: b.defaultCoords.x, y: b.defaultCoords.y, label: b.building };
    return null;
}

/**
 * Compute an honest campus + indoor route from a starting node to a destination using
 * configured campus pathways only. Never invents distances, times, stairs, or routes.
 */
export function computeCampusRoute({ fromBuilding = "Campus Main Entrance", toDestination } = {}) {
    const dest = typeof toDestination === "string"
        ? resolveTicketDestination({ location: toDestination })
        : (toDestination ?? {});
    const rawStart = String(fromBuilding ?? "Campus Main Entrance").trim() || "Campus Main Entrance";
    const startReg = findRegisteredLocation(rawStart);
    const startBldg = startReg ? startReg.building : rawStart;
    const startDisplay = startReg ? `${startReg.label} (${startReg.building})` : startBldg;
    const catalog = getMergedLocatorCatalog();

    if (!dest.building) {
        return {
            hasCompleteRoute: false,
            verifiedRoute: false,
            isSchematicFallback: true,
            fromBuilding: startBldg,
            toBuilding: "",
            pathPoints: [],
            steps: [
                `Starting point: ${startBldg}`,
                dest.displayText && dest.displayText !== "No location specified in complaint"
                    ? `Unmapped destination reported: "${dest.displayText}". Route cannot be verified until a registered building is associated.`
                    : "Destination building is not specified in this complaint. Contact student or check intake text manually.",
            ],
            incompleteReason: dest.note || "Destination could not be mapped to a registered campus building.",
        };
    }

    // BFS over bidirectional configured campus pathways
    const adj = new Map();
    const link = (a, b, meta) => {
        if (!adj.has(a)) adj.set(a, []);
        adj.get(a).push({ to: b, meta });
    };
    for (const edge of catalog.pathways) {
        link(edge.from, edge.to, edge);
        link(edge.to, edge.from, edge);
    }

    let foundChain = null;
    if (startBldg === dest.building) {
        foundChain = { nodes: [startBldg], edges: [] };
    } else if (adj.has(startBldg)) {
        const queue = [{ node: startBldg, nodes: [startBldg], edges: [] }];
        const visited = new Set([startBldg]);
        while (queue.length) {
            const cur = queue.shift();
            for (const next of adj.get(cur.node) ?? []) {
                if (visited.has(next.to)) continue;
                const nextNodes = [...cur.nodes, next.to];
                const nextEdges = [...cur.edges, next.meta];
                if (next.to === dest.building) {
                    foundChain = { nodes: nextNodes, edges: nextEdges };
                    break;
                }
                visited.add(next.to);
                queue.push({ node: next.to, nodes: nextNodes, edges: nextEdges });
            }
            if (foundChain) break;
        }
    }

    const steps = [];
    const pathPoints = [];
    let hasCompleteRoute = Boolean(foundChain);
    let allVerifiedEdges = Boolean(foundChain && foundChain.edges.length > 0 && foundChain.edges.every(e => e.verified));

    steps.push(`1. Start at ${startDisplay}`);
    if (foundChain) {
        for (const n of foundChain.nodes) {
            const pt = buildingCenterCoords(n);
            if (pt) pathPoints.push(pt);
        }
        for (let i = 0; i < foundChain.edges.length; i++) {
            const edge = foundChain.edges[i];
            const otherEnd = foundChain.nodes[i + 1];
            const label = edge.verified ? "[Verified path]" : "[Schematic path]";
            steps.push(`Proceed toward ${otherEnd} — ${edge.note} ${label}`);
        }
        steps.push(`Arrive at ${dest.building}`);
    } else {
        allVerifiedEdges = false;
        steps.push(`Destination building: ${dest.building} (no configured pathway currently connects ${startBldg} to ${dest.building}).`);
    }

    // Indoor floor guidance strictly from configured nodes — never invented
    const schema = catalog.floorsByBuilding[dest.building];
    let indoorMatched = false;
    if (schema) {
        const entrance = schema.nodes.find(n => n.type === "entrance");
        if (entrance) {
            steps.push(`Indoor entry: ${entrance.label} (${entrance.floor}${entrance.landmark ? ` — ${entrance.landmark}` : ""})`);
        }
        if (dest.floor && dest.floor !== "Ground Floor") {
            const vertical = schema.nodes.find(n => (n.type === "lift" || n.type === "stairs") && (n.floor === "Ground Floor" || n.floor === dest.floor));
            if (vertical) {
                steps.push(`Floor transition: Take ${vertical.label} to ${dest.floor} (schematic floor layout)`);
            } else {
                steps.push(`Floor transition: Proceed to ${dest.floor} (stairs/lift location not configured in floor layout)`);
                hasCompleteRoute = false;
            }
        }
        const roomNode = schema.nodes.find(n =>
            (dest.locationCode && n.code === dest.locationCode)
            || (dest.room && n.label.toLowerCase() === dest.room.toLowerCase()),
        );
        if (roomNode) {
            indoorMatched = true;
            const lm = dest.landmark || roomNode.landmark;
            steps.push(`Destination target: ${roomNode.label} on ${roomNode.floor}${lm ? ` (${lm})` : ""}`);
        } else if (dest.room || dest.landmark) {
            steps.push(`Destination room/spot: ${[dest.room, dest.landmark].filter(Boolean).join(" — ")} (exact indoor position unconfigured; check corridor room numbering)`);
            hasCompleteRoute = false;
        }
    } else if (dest.floor || dest.room || dest.landmark) {
        hasCompleteRoute = false;
        steps.push(`Indoor layout unavailable for ${dest.building}. Check building signage for ${[dest.floor, dest.room, dest.landmark].filter(Boolean).join(" · ")}.`);
    }

    const verifiedRoute = Boolean(allVerifiedEdges && schema?.verified && indoorMatched);

    return {
        hasCompleteRoute,
        verifiedRoute,
        isSchematicFallback: !verifiedRoute,
        fromBuilding: startBldg,
        toBuilding: dest.building,
        sequenceNodes: foundChain?.nodes ?? [startBldg, dest.building],
        pathPoints,
        steps,
        incompleteReason: !foundChain
            ? `No configured pathway links "${startBldg}" to "${dest.building}" yet (route incomplete and unverified).`
            : (!hasCompleteRoute ? "Outdoor path found, but exact indoor room/floor geometry is incomplete or schematic only." : ""),
    };
}

/**
 * Group non-confidential/staff complaints by registered location pin & building for multi-complaint view.
 */
export function groupComplaintsByLocation(tickets, { isStaff = false } = {}) {
    if (!isStaff || !Array.isArray(tickets)) return [];
    const groups = new Map();

    for (const req of tickets) {
        if (!req || typeof req !== "object") continue;
        const dest = resolveTicketDestination(req);
        if (!dest.building && !dest.locationCode) continue;

        const key = dest.locationCode || `BLDG:${dest.building}`;
        if (!groups.has(key)) {
            groups.set(key, {
                key,
                locationCode: dest.locationCode,
                building: dest.building,
                label: dest.room || dest.building,
                openCount: 0,
                criticalCount: 0,
                resolvedCount: 0,
                complaints: [],
            });
        }
        const entry = groups.get(key);
        const status = String(req.review?.status ?? "new").toLowerCase();
        const combined = [req.subject, req.location, req.text].filter(Boolean).join(" ");
        const priority = String(req.review?.priority || priorityFor(combined)).toLowerCase();

        if (status === "resolved") entry.resolvedCount++;
        else entry.openCount++;
        if (priority === "high" && status !== "resolved") entry.criticalCount++;

        // Safe summary fields only (zero student sender/ID/private internal notes)
        entry.complaints.push({
            id: req.id,
            subject: req.subject,
            status,
            priority,
            category: req.review?.category || "",
            building: dest.building,
            floor: dest.floor,
            room: dest.room,
            landmark: dest.landmark,
            locationCode: dest.locationCode,
            verifiedLocation: dest.verifiedLocation,
        });
    }

    return [...groups.values()].sort((a, b) => b.criticalCount - a.criticalCount || b.openCount - a.openCount);
}

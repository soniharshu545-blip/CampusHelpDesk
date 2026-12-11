import fs from "node:fs";
import path from "node:path";
import { detectRippleEffects, extractRippleProfile } from "./ripple.js";

function assert(condition, message) {
    if (!condition) {
        console.error("FAIL |", message);
        process.exit(1);
    }
}

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log("PASS |", name);
}

function makeTicket(id, {
    subject,
    location = "",
    text,
    sender = "Student One",
    studentId = "",
    receivedAt = "2026-12-11T08:00:00+05:30",
    status = "new",
    category = "",
}) {
    return {
        id,
        subject,
        location,
        text,
        sender,
        studentId: studentId || sender.toLowerCase().replace(/\s+/g, "_"),
        receivedAt,
        review: { status, category, priority: "", team: "", handoff: "", updates: [] },
    };
}

// 1. Genuine multi-location incident (Prompt Example: Room 217, Room 305, Library, Computer Lab)
test("1. Genuine multi-zone network ripple detected with accurate counts and non-assertive hypothesis", () => {
    const tickets = [
        makeTicket("REQ-101", {
            subject: "Wi-Fi failure in Hostel Room 217",
            location: "Hostel Room 217",
            text: "Wi-Fi is failing to connect in Hostel Room 217.",
            sender: "Aman Verma",
            studentId: "aman",
            receivedAt: "2026-12-11T08:00:00+05:30",
        }),
        makeTicket("REQ-102", {
            subject: "Wi-Fi failure in Hostel Room 305",
            location: "Hostel Room 305",
            text: "Wi-Fi down in Hostel Room 305 since 7:55.",
            sender: "Sara Khan",
            studentId: "sara",
            receivedAt: "2026-12-11T08:12:00+05:30",
        }),
        makeTicket("REQ-103", {
            subject: "Internet failure in library",
            location: "Library",
            text: "Internet failure in the library.",
            sender: "Yash Soni",
            studentId: "yash",
            receivedAt: "2026-12-11T08:25:00+05:30",
        }),
        makeTicket("REQ-104", {
            subject: "Network failure in computer lab",
            location: "Computer Lab",
            text: "Network failure in the computer lab.",
            sender: "Ritika Jain",
            studentId: "ritika",
            receivedAt: "2026-12-11T08:38:00+05:30",
        }),
    ];
    const incidents = detectRippleEffects(tickets);
    assert(incidents.length === 1, `Expected 1 incident, got ${incidents.length}`);
    const inc = incidents[0];
    assert(inc.symptomKey === "network_outage", "Expected network_outage");
    assert(inc.scope === "multi-zone", "Expected multi-zone scope");
    assert(inc.confidence === "high", "Expected high confidence");
    assert(inc.affectedCount === 4, "Expected 4 affected tickets");
    assert(inc.estimatedAffectedStudents === 4, "Expected 4 unique reporters");
    assert(inc.distinctLocations.length === 4, "Expected 4 distinct locations");
    assert(inc.zones.length === 3, "Expected 3 campus zones (Hostel, Library, Computer Lab)");
    assert(inc.verified === false, "Hypothesis must always be verified: false");
    assert(/possible|unverified/i.test(inc.hypothesis), "Hypothesis must use non-assertive wording");
});

// 2. Building-wide water outage (English + Hinglish)
test("2. Building-wide water supply ripple detected across 3 hostel locations", () => {
    const tickets = [
        makeTicket("W1", { subject: "No water", location: "Hostel Room 217", text: "Hostel room 217 mein paani nahi aa raha.", sender: "Aman Verma", receivedAt: "2026-12-11T07:00:00+05:30" }),
        makeTicket("W2", { subject: "Water stopped", location: "Hostel ground floor", text: "Water supply stopped on hostel ground floor.", sender: "Sara Khan", receivedAt: "2026-12-11T08:30:00+05:30" }),
        makeTicket("W3", { subject: "No water", location: "Hostel Room 108", text: "No water in hostel room 108 washroom.", sender: "Kabir Joshi", receivedAt: "2026-12-11T10:15:00+05:30" }),
    ];
    const incidents = detectRippleEffects(tickets);
    assert(incidents.length === 1, "Expected 1 building-wide water ripple");
    assert(incidents[0].symptomKey === "water_outage" && incidents[0].scope === "building-wide", "Expected building-wide water_outage");
    assert(incidents[0].distinctLocations.length === 3 && incidents[0].verified === false, "Expected 3 distinct locations and verified=false");
});

// 3. Same-room duplicate floods (MUST NOT trigger ripple)
test("3. Same-room duplicate flood (4 reports all in Room 217, including generic vs named hostel) does not trigger ripple", () => {
    const tickets = [
        makeTicket("D1", { subject: "WiFi down", text: "wifi is down in Neelkanth hostel, room 217.", sender: "Aman Verma", receivedAt: "2026-12-11T07:49:00+05:30" }),
        makeTicket("D2", { subject: "WiFi down", text: "The wifi in room 217 at Neelkanth hostel is down.", sender: "Sara Khan", receivedAt: "2026-12-11T07:54:00+05:30" }),
        makeTicket("D3", { subject: "WiFi down", text: "Neelkanth hostel room 217 ka wifi nahi chal raha.", sender: "Yash Soni", receivedAt: "2026-12-11T08:00:00+05:30" }),
        makeTicket("D4", { subject: "WiFi down", location: "Hostel Room 217", text: "Wi-Fi not working in Hostel Room 217.", sender: "Isha Rathore", receivedAt: "2026-12-11T08:05:00+05:30" }),
    ];
    const incidents = detectRippleEffects(tickets);
    assert(incidents.length === 0, `Same-room duplicates must yield 0 ripples, got ${incidents.length}`);
});

// 4. Resolved complaints excluded
test("4. Resolved complaints are excluded from active ripple detection", () => {
    const tickets = [
        makeTicket("R1", { subject: "Wi-Fi down", location: "Hostel Room 217", text: "Wi-Fi down.", sender: "A", status: "resolved", receivedAt: "2026-12-11T08:00:00+05:30" }),
        makeTicket("R2", { subject: "Wi-Fi down", location: "Hostel Room 305", text: "Wi-Fi down.", sender: "B", status: "resolved", receivedAt: "2026-12-11T08:10:00+05:30" }),
        makeTicket("R3", { subject: "Internet down", location: "Library", text: "Internet down.", sender: "C", status: "new", receivedAt: "2026-12-11T08:20:00+05:30" }),
        makeTicket("R4", { subject: "Network down", location: "Computer Lab", text: "Network down.", sender: "D", status: "assigned", receivedAt: "2026-12-11T08:30:00+05:30" }),
    ];
    assert(detectRippleEffects(tickets).length === 0, "Only 2 unresolved tickets remain, should not trigger ripple");
});

// 5. Time-window boundaries
test("5. Time-window boundaries separate out-of-window complaints", () => {
    const outOfWindow = [
        makeTicket("T1", { subject: "Wi-Fi down", location: "Hostel Room 217", text: "Wi-Fi down.", sender: "A", receivedAt: "2026-12-11T08:00:00+05:30" }),
        makeTicket("T2", { subject: "Wi-Fi down", location: "Hostel Room 305", text: "Wi-Fi down.", sender: "B", receivedAt: "2026-12-11T08:15:00+05:30" }),
        makeTicket("T3", { subject: "Internet down", location: "Library", text: "Internet down.", sender: "C", receivedAt: "2026-12-11T16:00:00+05:30" }), // 8h later (> 6h)
    ];
    assert(detectRippleEffects(outOfWindow).length === 0, "Complaints > 6h apart must not trigger network_outage ripple");

    const waterWithin24h = [
        makeTicket("TW1", { subject: "No water", location: "Hostel Room 217", text: "Water supply stopped.", sender: "A", receivedAt: "2026-12-11T06:00:00+05:30" }),
        makeTicket("TW2", { subject: "No water", location: "Hostel Room 305", text: "Water supply stopped.", sender: "B", receivedAt: "2026-12-11T15:00:00+05:30" }),
        makeTicket("TW3", { subject: "No water", location: "Hostel Room 108", text: "Water supply stopped.", sender: "C", receivedAt: "2026-12-12T04:00:00+05:30" }), // 22h span (<= 24h)
    ];
    assert(detectRippleEffects(waterWithin24h).length === 1, "Water outage within 24h should cluster");
});

// 6. Different symptom domains do not mix (including network_outage vs network_auth)
test("6. Different symptom domains stay isolated and do not trigger false ripples", () => {
    const mixed = [
        makeTicket("M1", { subject: "Wi-Fi down", location: "Hostel Room 217", text: "Wi-Fi down.", sender: "A" }),
        makeTicket("M2", { subject: "2FA phone change", location: "Hostel Room 305", text: "Logged into wifi fine, need to change verification code phone.", sender: "B" }),
        makeTicket("M3", { subject: "Guest pass expiry", location: "Library", text: "Wifi guest passes expire after an hour.", sender: "C" }),
        makeTicket("M4", { subject: "No water", location: "Computer Lab", text: "Water supply stopped.", sender: "D" }),
    ];
    assert(detectRippleEffects(mixed).length === 0, "Mixed network_outage / network_auth / water_outage must not combine");
});

// 7. Personal / single-item complaints excluded
test("7. Personal and single-item complaints are excluded", () => {
    const personal = [
        makeTicket("P1", { subject: "Cupboard key stuck", location: "Hostel Room 318", text: "Cupboard key no longer turns.", sender: "A" }),
        makeTicket("P2", { subject: "ID card typo", location: "Student Office", text: "ID card spelling is wrong.", sender: "B" }),
        makeTicket("P3", { subject: "Scholarship receipt typo", location: "Hostel Room 217", text: "Scholarship fee receipt has father's name typo.", sender: "C" }),
        makeTicket("P4", { subject: "Lost umbrella", location: "Library", text: "Lost my personal umbrella.", sender: "D" }),
    ];
    for (const p of personal) {
        assert(extractRippleProfile(p) === null, `Personal complaint ${p.id} should be excluded`);
    }
    assert(detectRippleEffects(personal).length === 0, "Personal complaints must yield 0 ripples");
});

// 8. Reporter deduplication (1 student spamming 4 locations vs 2+ unique students)
test("8. Single reporter spamming 4 locations does not trigger; 2 unique reporters across 4 tickets counts 2", () => {
    const singleStudent = [
        makeTicket("S1", { subject: "Wi-Fi down", location: "Hostel Room 217", text: "Wi-Fi down.", sender: "Aman Verma", studentId: "aman", receivedAt: "2026-12-11T08:00:00+05:30" }),
        makeTicket("S2", { subject: "Wi-Fi down", location: "Hostel Room 305", text: "Wi-Fi down.", sender: "Aman Verma", studentId: "aman", receivedAt: "2026-12-11T08:05:00+05:30" }),
        makeTicket("S3", { subject: "Wi-Fi down", location: "Library", text: "Internet down.", sender: "Aman Verma", studentId: "aman", receivedAt: "2026-12-11T08:10:00+05:30" }),
        makeTicket("S4", { subject: "Wi-Fi down", location: "Computer Lab", text: "Network down.", sender: "Aman Verma", studentId: "aman", receivedAt: "2026-12-11T08:15:00+05:30" }),
    ];
    assert(detectRippleEffects(singleStudent).length === 0, "Single student spamming multiple locations must not trigger");

    const twoStudents = [
        ...singleStudent.slice(0, 3),
        makeTicket("S5", { subject: "Network down", location: "Computer Lab", text: "Network down.", sender: "Sara Khan", studentId: "sara", receivedAt: "2026-12-11T08:15:00+05:30" }),
    ];
    const incidents = detectRippleEffects(twoStudents);
    assert(incidents.length === 1 && incidents[0].affectedCount === 4 && incidents[0].estimatedAffectedStudents === 2,
        "Expected 4 tickets deduplicated to 2 estimated students");
});

// 9. Privacy check: no student names or student IDs in output
test("9. Privacy check: output contains zero student names or student IDs", () => {
    const tickets = [
        makeTicket("PR1", { subject: "Wi-Fi down", location: "Hostel Room 217", text: "Wi-Fi down.", sender: "Aman Verma", studentId: "stu-aman-991", receivedAt: "2026-12-11T08:00:00+05:30" }),
        makeTicket("PR2", { subject: "Wi-Fi down", location: "Hostel Room 305", text: "Wi-Fi down.", sender: "Sara Khan", studentId: "stu-sara-992", receivedAt: "2026-12-11T08:05:00+05:30" }),
        makeTicket("PR3", { subject: "Internet down", location: "Library", text: "Internet down.", sender: "Priya Nair", studentId: "stu-priya-993", receivedAt: "2026-12-11T08:10:00+05:30" }),
    ];
    const serialized = JSON.stringify(detectRippleEffects(tickets));
    for (const secret of ["Aman Verma", "Sara Khan", "Priya Nair", "stu-aman-991", "stu-sara-992", "stu-priya-993"]) {
        assert(!serialized.includes(secret), `Privacy leak detected: found ${secret}`);
    }
});

// 10. False-positive scenarios: missing locations, empty/malformed inputs, and 40 seed messages
test("10. Missing locations, empty/malformed inputs, and 40 seed records produce zero false ripples", () => {
    assert(detectRippleEffects([]).length === 0, "Empty array -> []");
    assert(detectRippleEffects(null).length === 0, "Null input -> []");
    assert(detectRippleEffects(undefined).length === 0, "Undefined input -> []");
    assert(detectRippleEffects([null, {}, { id: "X", text: 123 }, { id: "Y", text: "Wi-Fi down", receivedAt: "bad-date" }]).length === 0,
        "Malformed entries handled safely");

    const missingLocs = [
        makeTicket("ML1", { subject: "Slow Wi-Fi", text: "Wi-Fi is very slow today.", sender: "A" }),
        makeTicket("ML2", { subject: "Slow Wi-Fi", text: "Wi-Fi keeps disconnecting.", sender: "B" }),
        makeTicket("ML3", { subject: "Slow Wi-Fi", text: "Internet is down.", sender: "C" }),
    ];
    assert(detectRippleEffects(missingLocs).length === 0, "Missing locations must not fabricate distinct location diversity");

    const seedPath = path.join(process.cwd(), "data", "messages.json");
    const seedRows = JSON.parse(fs.readFileSync(seedPath, "utf8")).map(entry => ({
        ...entry,
        subject: entry.text.split(/\r?\n/, 1)[0].slice(0, 78),
        location: "",
        review: { status: "new", category: "", priority: "", team: "", handoff: "", updates: [] },
    }));
    const seedRipples = detectRippleEffects(seedRows);
    assert(seedRipples.length === 0, `40 seed records should yield 0 false wide-area ripples, got ${JSON.stringify(seedRipples)}`);
});

// 11. Electrical power disruption across multiple locations
test("11. Electrical / power disruption across 3 rooms detects power_electrical ripple", () => {
    const power = [
        makeTicket("E1", { subject: "No electricity", location: "Hostel Room 217", text: "Power outage in Hostel Room 217.", sender: "A", receivedAt: "2026-12-11T09:00:00+05:30" }),
        makeTicket("E2", { subject: "Bijli nahi hai", location: "Hostel Room 305", text: "Hostel Room 305 mein bijli nahi hai.", sender: "B", receivedAt: "2026-12-11T09:10:00+05:30" }),
        makeTicket("E3", { subject: "No power", location: "Library", text: "No power in the library.", sender: "C", receivedAt: "2026-12-11T09:20:00+05:30" }),
    ];
    const incidents = detectRippleEffects(power);
    assert(incidents.length === 1 && incidents[0].symptomKey === "power_electrical" && incidents[0].verified === false,
        "Expected power_electrical multi-zone ripple");
});

// 12. Centralized portal outage (no physical room numbers) requires >= 3 unique reporters
test("12. Centralized portal outage triggers at >= 3 unique reporters even without room locations", () => {
    const twoReporters = [
        makeTicket("PO1", { subject: "Portal down", text: "College portal is not opening.", sender: "A", receivedAt: "2026-12-11T10:00:00+05:30" }),
        makeTicket("PO2", { subject: "Portal error", text: "Fees portal shows 503 error.", sender: "B", receivedAt: "2026-12-11T10:05:00+05:30" }),
        makeTicket("PO3", { subject: "Portal down", text: "College portal unavailable.", sender: "A", receivedAt: "2026-12-11T10:10:00+05:30" }),
    ];
    assert(detectRippleEffects(twoReporters).length === 0, "Only 2 unique reporters should not trigger centralized portal ripple");

    const threeReporters = [
        ...twoReporters,
        makeTicket("PO4", { subject: "Portal down", text: "Cannot access college portal.", sender: "C", receivedAt: "2026-12-11T10:12:00+05:30" }),
    ];
    const incidents = detectRippleEffects(threeReporters);
    assert(incidents.length === 1 && incidents[0].symptomKey === "portal_outage" && incidents[0].scope === "centralized",
        "Expected centralized portal_outage ripple for 3 unique reporters");
});

console.log(`ALL ${passed} RIPPLE DETECTOR TESTS PASSED.`);

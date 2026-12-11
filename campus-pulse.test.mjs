import fs from "node:fs";
import path from "node:path";
import { analyzeCampusPulse, deduplicateEpisodes, normalizePulseRecords } from "./campus-pulse.js";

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
    receivedAt,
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

// 1. Duplicate episode deduplication (12h cooldown)
test("1. 12-hour episode deduplication collapses same-morning duplicate burst into 1 episode", () => {
    const burst = [
        makeTicket("B1", { subject: "WiFi down", location: "Neelkanth Hostel Room 217", text: "WiFi down.", sender: "Aman Verma", receivedAt: "2026-12-01T07:49:00+05:30" }),
        makeTicket("B2", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi not working.", sender: "Sara Khan", receivedAt: "2026-12-01T07:55:00+05:30" }),
        makeTicket("B3", { subject: "WiFi down", text: "Neelkanth hostel room 217 ka wifi nahi chal raha.", sender: "Yash Soni", receivedAt: "2026-12-01T08:05:00+05:30" }),
        makeTicket("B4", { subject: "WiFi down", location: "Neelkanth Hostel Room 217", text: "WiFi down again.", sender: "Aman Verma", receivedAt: "2026-12-03T09:00:00+05:30" }),
    ];
    const { records } = normalizePulseRecords(burst);
    const episodes = deduplicateEpisodes(records);
    assert(episodes.length === 2, `Expected 2 distinct episodes (burst of 3 + separate day), got ${episodes.length}`);
    assert(episodes[0].rawTicketCount === 3 && episodes[1].rawTicketCount === 1, "Expected 3 tickets merged in episode 1");
});

// 2. Genuine multi-day recurring problems (including resolved + open history)
test("2. Multi-week recurring problem (including resolved tickets) detected with suggestion", () => {
    const history = [
        makeTicket("R1", { subject: "WiFi down", location: "Neelkanth Hostel Room 217", text: "WiFi down.", sender: "Aman Verma", status: "resolved", receivedAt: "2026-11-20T08:00:00+05:30" }),
        makeTicket("R2", { subject: "WiFi disconnects", location: "Neelkanth Hostel Room 217", text: "WiFi keeps disconnecting.", sender: "Sara Khan", status: "resolved", receivedAt: "2026-11-25T10:00:00+05:30" }),
        makeTicket("R3", { subject: "No internet", location: "Neelkanth Hostel Room 217", text: "WiFi connected but no internet.", sender: "Yash Soni", status: "resolved", receivedAt: "2026-11-30T09:30:00+05:30" }),
        makeTicket("R4", { subject: "WiFi down again", location: "Neelkanth Hostel Room 217", text: "WiFi not working again.", sender: "Aman Verma", status: "new", receivedAt: "2026-12-05T11:00:00+05:30" }),
    ];
    const pulse = analyzeCampusPulse(history);
    assert(pulse.recurringProblems.length === 1, `Expected 1 recurring problem, got ${pulse.recurringProblems.length}`);
    const rec = pulse.recurringProblems[0];
    assert(rec.confidence === "high" && rec.episodeCount === 4 && rec.distinctDays === 4, "Expected high confidence 4-episode 4-day recurrence");
    assert(rec.resolvedCount === 3 && rec.unresolvedCount === 1, "Expected 3 resolved and 1 unresolved counted");
    assert(pulse.maintenanceSuggestions.length === 1 && pulse.maintenanceSuggestions[0].verified === false, "Expected unverified preventive maintenance suggestion");
});

// 3. Same-day and midnight-crossing complaints do NOT trigger chronic recurrence; 2 episodes >= 3d apart -> low confidence
test("3. Same-day burst and midnight straddle do not trigger recurrence; 2 episodes >=3d apart gets low confidence", () => {
    const sameDayBurst = [
        makeTicket("SD1", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "A", receivedAt: "2026-12-01T08:00:00+05:30" }),
        makeTicket("SD2", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "B", receivedAt: "2026-12-01T10:00:00+05:30" }),
        makeTicket("SD3", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "C", receivedAt: "2026-12-01T12:00:00+05:30" }),
        makeTicket("SD4", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "D", receivedAt: "2026-12-01T14:00:00+05:30" }),
    ];
    assert(analyzeCampusPulse(sameDayBurst).recurringProblems.length === 0, "Same-day burst must yield 0 chronic recurring problems");

    const midnightBurst = [
        makeTicket("MN1", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "A", receivedAt: "2026-12-01T23:50:00+05:30" }),
        makeTicket("MN2", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "B", receivedAt: "2026-12-02T00:05:00+05:30" }),
        makeTicket("MN3", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "C", receivedAt: "2026-12-02T00:10:00+05:30" }),
    ];
    const pulse = analyzeCampusPulse(midnightBurst);
    assert(pulse.recurringProblems.length === 0, "Midnight-crossing burst must yield 0 chronic recurring problems");
    assert(pulse.dataQuality.sufficientForRecurrence === false, "Span < 2 days suppresses recurrence");

    const earlySignal = [
        makeTicket("ES1", { subject: "Projector broken", location: "Computer Lab", text: "Projector not working.", sender: "A", status: "resolved", receivedAt: "2026-12-01T10:00:00+05:30" }),
        makeTicket("ES2", { subject: "Projector broken", location: "Computer Lab", text: "Projector failed again.", sender: "B", status: "new", receivedAt: "2026-12-05T10:00:00+05:30" }),
    ];
    const earlyPulse = analyzeCampusPulse(earlySignal);
    assert(earlyPulse.recurringProblems.length === 1 && earlyPulse.recurringProblems[0].confidence === "low",
        "2 episodes >= 3 days apart should emit low-confidence early recurring signal");
});

// 4. Building, floor, and room hotspots
test("4. Campus hotspot analysis identifies zone, floor, and room hotspots using episode counts", () => {
    const data = [
        // Neelkanth Hostel 2nd Floor Room 217 has 4 separate episodes across days + 2 more on 2nd floor
        makeTicket("H1", { subject: "WiFi down", location: "Neelkanth Hostel second floor, room 217", text: "WiFi down.", sender: "A", receivedAt: "2026-12-01T08:00:00+05:30" }),
        makeTicket("H2", { subject: "Water leak", location: "Neelkanth Hostel second floor, room 217", text: "Tap leaking.", sender: "A", receivedAt: "2026-12-03T09:00:00+05:30" }),
        makeTicket("H3", { subject: "Fan broken", location: "Neelkanth Hostel second floor, room 217", text: "Fan stopped.", sender: "B", receivedAt: "2026-12-06T11:00:00+05:30" }),
        makeTicket("H4", { subject: "WiFi down", location: "Neelkanth Hostel second floor, room 218", text: "WiFi down.", sender: "C", receivedAt: "2026-12-08T10:00:00+05:30" }),
        makeTicket("H5", { subject: "No water", location: "Neelkanth Hostel ground floor", text: "Water supply stopped.", sender: "D", receivedAt: "2026-12-09T10:00:00+05:30" }),
        // Other peer locations with 1 episode each
        makeTicket("H6", { subject: "Lab PC", location: "Lab C105", text: "Lab workstation slow.", sender: "E", receivedAt: "2026-12-02T14:00:00+05:30" }),
        makeTicket("H7", { subject: "Library WiFi", location: "Library", text: "WiFi slow.", sender: "F", receivedAt: "2026-12-04T15:00:00+05:30" }),
        makeTicket("H8", { subject: "Bus pass", location: "Student Office Desk 2", text: "ID card printer ribbon out.", sender: "G", receivedAt: "2026-12-05T12:00:00+05:30" }),
    ];
    const pulse = analyzeCampusPulse(data);
    assert(pulse.hotspots.some(h => h.level === "zone" && h.locationLabel === "Neelkanth Hostel"), "Should detect Neelkanth Hostel zone hotspot");
    assert(pulse.hotspots.some(h => h.level === "floor" && h.locationLabel.includes("Second floor")), "Should detect Second floor hotspot");
    assert(pulse.hotspots.some(h => h.level === "location" && h.locationLabel.includes("Room 217")), "Should detect Room 217 hotspot");
});

// 5. Category trends & rising issue detection vs small-number noise suppression
test("5. Category trends and rising issue detection flag real surge while suppressing 0->1 / 1->2 noise", () => {
    const timeline = [
        // Prior 7d (Nov 25 - Dec 01): 1 water episode, 1 accounts episode, 3 lab episodes (declining)
        makeTicket("T1", { subject: "No water", location: "Hostel Room 101", text: "Water supply stopped.", sender: "A", receivedAt: "2026-11-26T09:00:00+05:30" }),
        makeTicket("T2", { subject: "Fee receipt", text: "Fee receipt missing.", sender: "B", receivedAt: "2026-11-27T10:00:00+05:30" }),
        makeTicket("T3", { subject: "Lab issue", location: "Lab C101", text: "Lab workstation broken.", sender: "C", receivedAt: "2026-11-25T11:00:00+05:30" }),
        makeTicket("T4", { subject: "Lab issue", location: "Lab C102", text: "Lab equipment broken.", sender: "D", receivedAt: "2026-11-28T11:00:00+05:30" }),
        makeTicket("T5", { subject: "Lab issue", location: "Lab C103", text: "Lab practical access missing.", sender: "E", receivedAt: "2026-11-30T11:00:00+05:30" }),

        // Recent 7d (Dec 02 - Dec 08): 5 water episodes across 4 days in Hostel -> RISING; 2 network episodes -> NOT rising (small-number guard)
        makeTicket("T6", { subject: "No water", location: "Hostel Room 201", text: "Water supply stopped.", sender: "F", receivedAt: "2026-12-02T08:00:00+05:30" }),
        makeTicket("T7", { subject: "No water", location: "Hostel Room 202", text: "Hostel room 202 mein paani nahi aa raha.", sender: "G", receivedAt: "2026-12-04T09:00:00+05:30" }),
        makeTicket("T8", { subject: "Cooler issue", location: "Hostel ground floor", text: "Water cooler not cooling.", sender: "H", receivedAt: "2026-12-06T10:00:00+05:30" }),
        makeTicket("T9", { subject: "Tap leak", location: "Hostel Room 204", text: "Bathroom tap leaking.", sender: "I", receivedAt: "2026-12-07T11:00:00+05:30" }),
        makeTicket("T10", { subject: "No water", location: "Hostel Room 205", text: "Water supply unavailable.", sender: "J", receivedAt: "2026-12-08T12:00:00+05:30" }),
        makeTicket("T11", { subject: "WiFi slow", location: "Library", text: "WiFi slow.", sender: "K", receivedAt: "2026-12-05T15:00:00+05:30" }),
        makeTicket("T12", { subject: "WiFi down", location: "Computer Lab", text: "WiFi down.", sender: "L", receivedAt: "2026-12-07T16:00:00+05:30" }),
    ];
    const pulse = analyzeCampusPulse(timeline, { referenceDate: "2026-12-08T23:59:00+05:30", windowDays: 7 });
    assert(pulse.categoryTrends.subDomains.water.direction === "rising", "Water sub-domain must be rising");
    assert(pulse.categoryTrends.categories.lab.direction === "declining", "Lab category must be declining (3 -> 0)");
    assert(pulse.categoryTrends.subDomains.wifi_network.direction === "stable", "0 -> 2 WiFi episodes must NOT falsely flag rising");
    assert(pulse.risingIssues.some(r => r.kind === "subDomain" && r.key === "water" && r.recentCount === 5 && r.baselineCount === 1),
        "Water rising issue must report 1 -> 5 accurately");
    assert(pulse.risingIssues.some(r => r.kind === "location" && r.key === "hostel" && r.recentCount === 5 && r.baselineCount === 1),
        "Hostel location rising issue must report 1 -> 5 accurately");
    assert(!pulse.risingIssues.some(r => r.key === "wifi_network"), "Small-number WiFi jump (0 -> 2) must be suppressed");
});

// 6. Missing timestamps and missing locations handled safely
test("6. Missing timestamps and missing locations are excluded safely without crashing or creating Unknown hotspots", () => {
    const mixed = [
        makeTicket("M1", { subject: "WiFi down", text: "WiFi down.", sender: "A", receivedAt: "not-a-date" }),
        makeTicket("M2", { subject: "No water", text: "Water stopped.", sender: "B", receivedAt: "" }),
        makeTicket("M3", { subject: "Portal down", text: "College portal not opening.", sender: "C", receivedAt: "2026-12-01T10:00:00+05:30" }),
        makeTicket("M4", { subject: "Portal down", text: "Fees portal unavailable.", sender: "D", receivedAt: "2026-12-03T10:00:00+05:30" }),
        makeTicket("M5", { subject: "Portal down", text: "Portal error.", sender: "E", receivedAt: "2026-12-06T10:00:00+05:30" }),
        makeTicket("M6", { subject: "Portal down", text: "Portal not working.", sender: "F", receivedAt: "2026-12-08T10:00:00+05:30" }),
    ];
    const pulse = analyzeCampusPulse(mixed);
    assert(pulse.dataQuality.missingTimestampCount === 2, "Expected 2 missing timestamps recorded");
    assert(pulse.dataQuality.missingLocationCount === 6, "Expected 6 missing locations recorded");
    assert(pulse.hotspots.length === 0, "Missing locations must never produce an Unknown hotspot");
});

// 7. Empty, malformed, and tiny datasets
test("7. Empty, malformed, and small datasets suppress weak claims gracefully", () => {
    for (const bad of [[], null, undefined, [null, {}, { text: 123 }]]) {
        const res = analyzeCampusPulse(bad);
        assert(res.recurringProblems.length === 0 && res.hotspots.length === 0 && res.risingIssues.length === 0, "Invalid input returns empty findings");
    }
    const tiny = [
        makeTicket("S1", { subject: "Fan", location: "Room 101", text: "Fan broken.", sender: "A", receivedAt: "2026-12-01T10:00:00+05:30" }),
        makeTicket("S2", { subject: "WiFi", location: "Room 102", text: "WiFi slow.", sender: "B", receivedAt: "2026-12-05T10:00:00+05:30" }),
    ];
    const tinyPulse = analyzeCampusPulse(tiny);
    assert(tinyPulse.dataQuality.sufficientForTrends === false && tinyPulse.dataQuality.sufficientForHotspots === false,
        "Small dataset flags insufficient evidence");
    assert(tinyPulse.risingIssues.length === 0 && tinyPulse.hotspots.length === 0, "Small dataset emits no trends or hotspots");
});

// 8. Privacy check: no student names or student IDs anywhere in output
test("8. Privacy protection: output contains zero student names or student IDs", () => {
    const records = [
        makeTicket("P1", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "Aman Verma", studentId: "stu-aman-101", receivedAt: "2026-11-20T08:00:00+05:30" }),
        makeTicket("P2", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "Sara Khan", studentId: "stu-sara-102", receivedAt: "2026-11-24T08:00:00+05:30" }),
        makeTicket("P3", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "Ritika Jain", studentId: "stu-ritika-103", receivedAt: "2026-11-29T08:00:00+05:30" }),
        makeTicket("P4", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "Yash Soni", studentId: "stu-yash-104", receivedAt: "2026-12-04T08:00:00+05:30" }),
    ];
    const serialized = JSON.stringify(analyzeCampusPulse(records));
    for (const pii of ["Aman Verma", "Sara Khan", "Ritika Jain", "Yash Soni", "stu-aman-101", "stu-sara-102", "stu-ritika-103", "stu-yash-104"]) {
        assert(!serialized.includes(pii), `Privacy violation: output leaked ${pii}`);
    }
});

// 9. All 40 seed records (5-hour span -> short-history suppression, zero false chronic trends)
test("9. All 40 seed records suppress multi-day recurrence/trends due to <2 day span", () => {
    const seedPath = path.join(process.cwd(), "data", "messages.json");
    const seedRows = JSON.parse(fs.readFileSync(seedPath, "utf8")).map(entry => ({
        ...entry,
        subject: entry.text.split(/\r?\n/, 1)[0].slice(0, 78),
        location: "",
        review: { status: "new", category: "", priority: "", team: "", handoff: "", updates: [] },
    }));
    const pulse = analyzeCampusPulse(seedRows);
    assert(pulse.dataQuality.totalRequests === 40 && pulse.dataQuality.validTimestampCount === 40, "All 40 seed timestamps parsed");
    assert(pulse.dataQuality.sufficientForRecurrence === false && pulse.dataQuality.sufficientForTrends === false,
        "Seed 5-hour history properly flagged as insufficient for multi-day trends/recurrence");
    assert(pulse.recurringProblems.length === 0 && pulse.risingIssues.length === 0,
        "Short-history seed records must not emit false recurring or rising trends");
    assert(pulse.categoryTrends.categories.network.totalEpisodes < pulse.categoryTrends.categories.network.totalTickets,
        "M01-M03 burst in Room 217 deduplicated from 3 tickets into fewer network episodes");
});

console.log(`ALL ${passed} CAMPUS PULSE TESTS PASSED.`);

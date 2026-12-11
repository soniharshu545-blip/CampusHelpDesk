import fs from "node:fs";
import path from "node:path";
import { computeTicketMetrics, detectSilentCrises, scoreNeglectRisk } from "./silent-crisis.js";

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
    priority = "",
    category = "",
    team = "",
    updates = [],
}) {
    return {
        id,
        subject,
        location,
        text,
        sender,
        studentId: studentId || sender.toLowerCase().replace(/\s+/g, "_"),
        receivedAt,
        review: { status, priority, category, team, handoff: "", updates },
    };
}

const NOW = "2026-12-11T12:00:00+05:30";

// 1. Fresh normal tickets -> no alerts
test("1. Fresh normal low and medium tickets emit zero crisis alerts", () => {
    const fresh = [
        makeTicket("F1", { subject: "WiFi slow", location: "Library", text: "WiFi is slow.", receivedAt: "2026-12-11T11:30:00+05:30" }),
        makeTicket("F2", { subject: "Bus pass", text: "When can I pick up my bus pass?", priority: "low", status: "assigned", team: "student", receivedAt: "2026-12-11T09:00:00+05:30" }),
        makeTicket("F3", { subject: "Water stopped", location: "Hostel 1", text: "Water supply stopped.", priority: "medium", status: "active", receivedAt: "2026-12-11T08:00:00+05:30" }),
    ];
    const res = detectSilentCrises(fresh, { now: NOW });
    assert(res.alerts.length === 0, `Fresh tickets should yield 0 alerts, got ${res.alerts.length}`);
});

// 2. High-priority emergency & untriaged emergency tickets
test("2. Unresolved high-priority emergency and untriaged emergency trigger critical/high alerts", () => {
    const emergencies = [
        makeTicket("E1", {
            subject: "Lab fire alarm",
            location: "Lab C204",
            text: "Lab fire alarm kept going in C204 and I can smell something burnt.",
            status: "new",
            priority: "", // untriaged!
            receivedAt: "2026-12-11T07:20:00+05:30", // 4.67h old
        }),
        makeTicket("E2", {
            subject: "Lift trapped",
            location: "Hostel lift",
            text: "Someone is trapped in the hostel lift right now.",
            status: "new",
            priority: "high",
            receivedAt: "2026-12-11T11:20:00+05:30", // 40 min old (> 30m untriaged SLA)
        }),
    ];
    const res = detectSilentCrises(emergencies, { now: NOW });
    assert(res.alerts.length === 2, "Expected 2 emergency alerts");
    assert(res.alerts[0].ticketId === "E1" && res.alerts[0].riskLevel === "critical" && res.alerts[0].neglectScore >= 75,
        `Expected E1 critical >= 75, got ${res.alerts[0].neglectScore}`);
    assert(res.alerts[0].alertTypes.includes("unresolved_crisis") && res.alerts[0].alertTypes.includes("escalation_needed"),
        "E1 should trigger unresolved_crisis and escalation_needed");
    assert(res.alerts[1].ticketId === "E2" && res.alerts[1].alertTypes.includes("stagnation"),
        "E2 >30m in New should trigger stagnation and unresolved_crisis");
});

// 3. Old unresolved & stagnant assigned/active tickets
test("3. Old unresolved, assigned-without-update, and active-stalled tickets trigger stagnation alerts", () => {
    const stale = [
        makeTicket("ST1", {
            subject: "Water supply stopped",
            location: "Hostel Room 217",
            text: "Hostel water supply stopped.",
            status: "assigned",
            priority: "medium",
            team: "facilities",
            receivedAt: "2026-12-10T06:00:00+05:30", // 30h ago, 0 updates
        }),
        makeTicket("ST2", {
            subject: "Cupboard key stuck",
            location: "Hostel Room 318",
            text: "Cupboard key no longer turns.",
            status: "active",
            priority: "low",
            team: "facilities",
            receivedAt: "2026-12-06T12:00:00+05:30", // 120h ago
            updates: [{ text: "Checking tomorrow", author: "Meghna Rao", at: "2026-12-07T12:00:00+05:30" }], // 96h since update
        }),
    ];
    const res = detectSilentCrises(stale, { now: NOW });
    assert(res.alerts.length === 2, "Expected 2 stagnation alerts");
    assert(res.alerts.some(a => a.ticketId === "ST1" && a.alertTypes.includes("escalation_needed") && a.alertTypes.includes("stagnation")),
        "Assigned 30h with 0 updates triggers escalation_needed & stagnation");
    assert(res.alerts.some(a => a.ticketId === "ST2" && a.alertTypes.includes("stagnation") && a.hoursSinceLastUpdate === 96),
        "Active ticket stalled 96h triggers stagnation");
});

// 4. Legitimate waiting tickets respected; dormant waiting flagged gently
test("4. Legitimate waiting-on-student tickets do not false-alarm within grace period; extended dormancy flagged", () => {
    const waiting = [
        makeTicket("W1", {
            subject: "Missing room info",
            text: "Water cooler broken.",
            status: "waiting",
            priority: "medium",
            receivedAt: "2026-12-10T10:00:00+05:30",
            updates: [{ text: "Which floor?", author: "Meghna Rao", at: "2026-12-10T11:00:00+05:30" }], // 25h waiting (< 120h grace)
        }),
        makeTicket("W2", {
            subject: "Old waiting ticket",
            text: "Bus pass query.",
            status: "waiting",
            priority: "low",
            receivedAt: "2026-12-02T12:00:00+05:30",
            updates: [{ text: "Confirm roll number?", author: "Meghna Rao", at: "2026-12-03T12:00:00+05:30" }], // 192h (> 168h grace)
        }),
    ];
    const res = detectSilentCrises(waiting, { now: NOW });
    assert(!res.alerts.some(a => a.ticketId === "W1"), "Waiting ticket within grace period must not false-alarm");
    assert(res.alerts.some(a => a.ticketId === "W2" && a.reasons.some(r => r.includes("Waiting on student"))),
        "Dormant waiting ticket >7 days flagged gently");
});

// 5. Resolved tickets excluded; post-resolution bounce-backs detected
test("5. Resolved tickets emit no active alerts; post-resolution bounce-back triggers repeated_failure", () => {
    const bounce = [
        makeTicket("RES1", {
            subject: "WiFi down",
            location: "Neelkanth Hostel Room 217",
            text: "WiFi down in room 217.",
            status: "resolved",
            priority: "low",
            receivedAt: "2026-12-09T08:00:00+05:30",
        }),
        makeTicket("NEW1", {
            subject: "WiFi down again",
            location: "Hostel Room 217",
            text: "WiFi in room 217 stopped working again.",
            status: "new",
            priority: "medium",
            receivedAt: "2026-12-10T10:00:00+05:30", // 26h old + post-resolution bounce-back
        }),
    ];
    const res = detectSilentCrises(bounce, { now: NOW });
    assert(!res.alerts.some(a => a.ticketId === "RES1"), "Resolved ticket must never emit active alert");
    const alert = res.alerts.find(a => a.ticketId === "NEW1");
    assert(alert && alert.alertTypes.includes("repeated_failure") && alert.priorResolvedTicketIds.includes("RES1"),
        "Active ticket returning after resolution must trigger repeated_failure");
    assert(alert.scoreBreakdown.repeatFactor === 10, "Post-resolution repeat factor should be 10");
});

// 6. Duplicate cluster consolidation
test("6. Duplicate unresolved complaints consolidate into one primary alert with relatedTicketIds", () => {
    const dups = [
        makeTicket("D1", { subject: "WiFi down", text: "WiFi down in Neelkanth hostel room 217.", sender: "Aman Verma", status: "new", receivedAt: "2026-12-09T08:00:00+05:30" }),
        makeTicket("D2", { subject: "WiFi down", text: "WiFi down in room 217 at Neelkanth hostel.", sender: "Sara Khan", status: "new", receivedAt: "2026-12-09T08:05:00+05:30" }),
        makeTicket("D3", { subject: "WiFi down", text: "Neelkanth hostel room 217 ka wifi nahi chal raha.", sender: "Yash Soni", status: "new", receivedAt: "2026-12-09T08:10:00+05:30" }),
    ];
    const res = detectSilentCrises(dups, { now: NOW });
    assert(res.alerts.length === 1, `Expected 1 consolidated alert, got ${res.alerts.length}`);
    assert(res.alerts[0].ticketId === "D1" && res.alerts[0].relatedTicketIds.length === 2,
        "Primary alert D1 should consolidate D2 and D3 into relatedTicketIds");
    assert(res.dataQuality.consolidatedDuplicates === 2, "Expected 2 consolidated duplicates counted");
});

// 7. Missing/invalid timestamps & empty/malformed inputs
test("7. Missing/invalid timestamps and empty/malformed inputs handled safely", () => {
    for (const bad of [[], null, undefined, [null, {}, { text: 123 }]]) {
        const res = detectSilentCrises(bad);
        assert(res.alerts.length === 0, "Invalid/empty input yields empty alerts");
    }
    const mixedTime = [
        makeTicket("MT1", { subject: "Normal query", text: "Bus pass timing?", receivedAt: "bad-date" }),
        makeTicket("MT2", { subject: "Fire alarm", location: "Lab C207", text: "Sparking socket smoking in lab C207.", receivedAt: "" }),
    ];
    const res = detectSilentCrises(mixedTime, { now: NOW });
    assert(res.dataQuality.missingTimestampCount === 2, "Missing timestamps counted accurately");
    assert(!res.alerts.some(a => a.ticketId === "MT1"), "Low-priority undated ticket must not false-alarm");
    const mt2 = res.alerts.find(a => a.ticketId === "MT2");
    assert(mt2 && mt2.ageHours === null && mt2.scoreBreakdown.age === 0 && mt2.scoreBreakdown.staleness === 0,
        "Undated emergency should flag escalation without inventing age/staleness");
});

// 8. Neglect score boundaries & breakdown integrity
test("8. Neglect score bounds (0-100) and scoreBreakdown sum consistency", () => {
    const extreme = makeTicket("EX1", {
        subject: "Fire in lab",
        location: "Lab C204",
        text: "Lab fire alarm in C204 and burning smell.",
        status: "new",
        priority: "high",
        receivedAt: "2026-12-01T00:00:00+05:30", // 252h old
    });
    const m = computeTicketMetrics(extreme, Date.parse(NOW));
    const alert = scoreNeglectRisk(m, { priorResolvedTicketIds: ["OLD1"] });
    const sum = Object.values(alert.scoreBreakdown).reduce((a, b) => a + b, 0);
    assert(alert.neglectScore === Math.min(100, sum) && alert.neglectScore === 100, "Max extreme score caps cleanly at 100");
    assert(alert.verified === false && alert.riskLevel === "critical", "Expected verified=false and critical riskLevel");
});

// 9. Privacy check: no student names, student IDs, or update author names
test("9. Privacy check: alerts expose zero student names, student IDs, or update author names", () => {
    const privateTickets = [
        makeTicket("PR1", {
            subject: "Sparking socket",
            location: "Lab C207",
            text: "Sparking socket smoking in lab C207.",
            sender: "Jyoti Kulkarni",
            studentId: "stu-jyoti-777",
            status: "assigned",
            priority: "high",
            receivedAt: "2026-12-10T08:00:00+05:30",
            updates: [{ text: "Escalated", author: "Meghna Rao", at: "2026-12-10T09:00:00+05:30" }],
        }),
    ];
    const serialized = JSON.stringify(detectSilentCrises(privateTickets, { now: NOW }));
    for (const secret of ["Jyoti Kulkarni", "stu-jyoti-777", "Meghna Rao"]) {
        assert(!serialized.includes(secret), `Privacy leak detected: found ${secret}`);
    }
});

// 10. All 40 original seed records evaluated at end of seed shift (2027-01-12T12:55+05:30)
test("10. All 40 seed records surface high-risk untriaged emergencies (M05, M17, M27) without flooding fresh low tickets", () => {
    const seedPath = path.join(process.cwd(), "data", "messages.json");
    const seedRows = JSON.parse(fs.readFileSync(seedPath, "utf8")).map(entry => ({
        ...entry,
        subject: entry.text.split(/\r?\n/, 1)[0].slice(0, 78),
        location: "",
        review: { status: "new", category: "", priority: "", team: "", handoff: "", updates: [] },
    }));
    const res = detectSilentCrises(seedRows); // uses max timestamp 2027-01-12T12:55+05:30
    const ids = res.alerts.map(a => a.ticketId);
    assert(ids.includes("M05") && ids.includes("M17") && ids.includes("M27"),
        `Expected emergencies M05, M17, M27 in seed alerts, got ${ids.join(", ")}`);
    assert(!ids.includes("M40") && !ids.includes("M04"),
        "Fresh/negated-urgency low tickets M04 & M40 must not produce false crisis alerts");
    assert(res.alerts[0].ticketId === "M05" && res.alerts[0].riskLevel === "critical",
        "M05 (oldest fire alarm, 4.67h) should rank top critical crisis");
});

console.log(`ALL ${passed} SILENT CRISIS DETECTOR TESTS PASSED.`);

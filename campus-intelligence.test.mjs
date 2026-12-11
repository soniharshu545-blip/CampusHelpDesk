import fs from "node:fs";
import path from "node:path";
import { analyzeCampusIntelligence } from "./campus-intelligence.js";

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
    priority = "",
    team = "",
    handoff = "",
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
        review: { status, category, priority, team, handoff, updates },
    };
}

// 1 & 4. Genuine multi-module campus incident with ALL four modules contributing
test("1 & 4. All four modules correlate into one deduplicated critical incident with preserved confidences", () => {
    const requests = [
        // Historical resolved tickets (Smart Resolution evidence)
        makeTicket("RES-01", {
            subject: "Wi-Fi down in Neelkanth Hostel Room 217",
            location: "Neelkanth Hostel Room 217",
            text: "Wi-Fi connects then says no internet in Neelkanth hostel room 217.",
            sender: "Rohan Das",
            studentId: "stu-rohan-1",
            status: "resolved",
            category: "network",
            team: "network",
            handoff: "Reset AP-2F and renew DHCP lease.",
            updates: [{ text: "Restarted AP-2F and DHCP; signal restored.", author: "Meghna Rao", at: "2026-12-01T10:00:00+05:30" }],
            receivedAt: "2026-12-01T08:00:00+05:30",
        }),
        makeTicket("RES-02", {
            subject: "Wi-Fi down in Neelkanth Hostel Room 217",
            location: "Neelkanth Hostel Room 217",
            text: "Wi-Fi down in Neelkanth hostel room 217.",
            sender: "Priya Sen",
            studentId: "stu-priya-2",
            status: "resolved",
            category: "network",
            team: "network",
            handoff: "Reset AP-2F switch port.",
            updates: [{ text: "Reset AP-2F switch port.", author: "Meghna Rao", at: "2026-12-05T10:00:00+05:30" }],
            receivedAt: "2026-12-05T08:00:00+05:30",
        }),
        // Active multi-zone outage (Ripple + Campus Pulse recurring in Room 217 + Silent Crisis neglect)
        makeTicket("ACT-101", {
            subject: "Wi-Fi failure in Neelkanth Hostel Room 217",
            location: "Neelkanth Hostel Room 217",
            text: "Wi-Fi down and no internet in Neelkanth hostel room 217.",
            sender: "Aman Verma",
            studentId: "stu-aman-3",
            priority: "high",
            status: "new",
            receivedAt: "2026-12-11T07:00:00+05:30", // 5h old -> Silent Crisis
        }),
        makeTicket("ACT-102", {
            subject: "Wi-Fi failure in Hostel Room 305",
            location: "Hostel Room 305",
            text: "Wi-Fi down in Hostel Room 305.",
            sender: "Sara Khan",
            studentId: "stu-sara-4",
            receivedAt: "2026-12-11T08:15:00+05:30",
        }),
        makeTicket("ACT-103", {
            subject: "Internet failure in Library",
            location: "Library",
            text: "Internet failure in the library.",
            sender: "Yash Soni",
            studentId: "stu-yash-5",
            receivedAt: "2026-12-11T08:30:00+05:30",
        }),
        makeTicket("ACT-104", {
            subject: "Network failure in Computer Lab",
            location: "Computer Lab",
            text: "Network failure in the computer lab.",
            sender: "Ritika Jain",
            studentId: "stu-ritika-6",
            receivedAt: "2026-12-11T08:45:00+05:30",
        }),
        // Now reference time at 12:00 -> ACT-101 is 5h unresolved high priority
    ];

    const result = analyzeCampusIntelligence(requests, { now: "2026-12-11T12:00:00+05:30" });
    assert(result.status === "correlated-incidents-detected", "Expected correlated incident detected");
    assert(result.incidents.length === 1, `Expected 1 unified incident, got ${result.incidents.length}`);
    const inc = result.incidents[0];
    assert(inc.verified === false && inc.advisoryOnly === true, "Must be verified=false, advisoryOnly=true");
    assert(inc.moduleConfidences.ripple && inc.moduleConfidences.campusPulse && inc.moduleConfidences.silentCrisis && inc.moduleConfidences.smartResolution,
        "All 4 modules must preserve their individual confidences");
    assert(inc.evidenceTrail.length >= 4, "Evidence trail must cite all contributing modules");
    assert(inc.activeTicketIds.length === 4 && inc.historicalTicketIds.includes("RES-01") && inc.historicalTicketIds.includes("RES-02"),
        "Active tickets (4) must stay strictly separate from historical resolved IDs (RES-01, RES-02)");
    assert(!inc.activeTicketIds.includes("RES-01") && !inc.activeTicketIds.includes("RES-02"),
        "Historical resolved IDs must never appear in activeTicketIds");
});

// 2. Ripple + Campus Pulse correlation (injected moduleOutputs)
test("2. Ripple + Campus Pulse correlation without Silent Crisis or Smart Resolution", () => {
    const res = analyzeCampusIntelligence([], {
        moduleOutputs: {
            rippleIncidents: [{
                incidentId: "RIPPLE-WATER_OUTAGE-1",
                symptomKey: "water_outage",
                category: "residence",
                scope: "building-wide",
                confidence: "moderate",
                distinctLocations: ["Hostel Room 101", "Hostel Room 202", "Hostel Room 303"],
                zones: ["Hostel"],
                ticketIds: ["W1", "W2", "W3"],
                explanation: "3 water outage reports across Hostel.",
                recommendedCheck: "Inspect main valve and pump.",
                verified: false,
            }],
            campusPulse: {
                dataQuality: { missingTimestampCount: 0, missingLocationCount: 0, sufficientForTrends: true },
                recurringProblems: [{
                    location: "Hostel Room 202",
                    zone: "Hostel",
                    category: "residence",
                    subDomain: "water",
                    issueKey: "water_supply",
                    confidence: "high",
                    ticketIds: ["W2"],
                    explanation: "Repeated water stoppage in Room 202.",
                }],
                hotspots: [],
                risingIssues: [],
            },
            silentCrises: { alerts: [], dataQuality: { missingTimestampCount: 0 } },
        },
    });
    assert(res.incidents.length === 1 && res.incidents[0].evidenceTrail.length === 2,
        "Ripple + Pulse should merge into 1 incident with 2 evidence trail entries");
    assert(res.summary.uniqueActiveTicketCount === 3, "W2 must not be double-counted (total = 3)");
});

// 3 & 6. Silent Crisis + Smart Resolution evidence (historical IDs separated)
test("3 & 6. Silent Crisis + Smart Resolution attach guidance and separate historical ticket IDs", () => {
    const target = makeTicket("SC-1", {
        subject: "Water cooler not cooling",
        location: "Hostel Ground Floor",
        text: "Hostel ground floor water cooler stopped cooling.",
        priority: "high",
        receivedAt: "2026-12-11T05:00:00+05:30",
    });
    const hist1 = makeTicket("HIST-98", {
        subject: "Water cooler warm",
        location: "Hostel Ground Floor",
        text: "Hostel ground floor water cooler not cooling.",
        status: "resolved",
        team: "facilities",
        handoff: "Inspect cooler compressor and clean condenser.",
        updates: [{ text: "Cleaned cooler condenser and restarted.", author: "Meghna Rao", at: "2026-11-25T10:00:00+05:30" }],
        receivedAt: "2026-11-25T08:00:00+05:30",
    });
    const hist2 = makeTicket("HIST-99", {
        subject: "Water cooler not cooling",
        location: "Hostel Ground Floor",
        text: "Hostel ground floor water cooler stopped cooling.",
        status: "resolved",
        team: "facilities",
        handoff: "Clean condenser and verify cooler compressor.",
        updates: [{ text: "Cleaned cooler condenser again.", author: "Meghna Rao", at: "2026-12-01T10:00:00+05:30" }],
        receivedAt: "2026-12-01T08:00:00+05:30",
    });
    const res = analyzeCampusIntelligence([target, hist1, hist2], { now: "2026-12-11T12:00:00+05:30" });
    assert(res.incidents.length === 1, "Expected 1 incident");
    const inc = res.incidents[0];
    assert(inc.activeTicketIds.includes("SC-1") && !inc.activeTicketIds.includes("HIST-99") && !inc.activeTicketIds.includes("HIST-98"),
        "Historical IDs must not be active");
    assert(inc.historicalTicketIds.includes("HIST-98") && inc.historicalTicketIds.includes("HIST-99"),
        "HIST-98 and HIST-99 must be in historicalTicketIds");
    assert(inc.moduleConfidences.silentCrisis && inc.moduleConfidences.smartResolution,
        "Both Silent Crisis and Smart Resolution preserved");
});

// 5 & 17. Same ticket appearing in multiple modules & duplicate incident suppression
test("5 & 17. Overlapping ticket IDs across 3 findings count once and suppress duplicate incidents", () => {
    const res = analyzeCampusIntelligence([], {
        moduleOutputs: {
            rippleIncidents: [{
                incidentId: "R1", symptomKey: "network_outage", category: "network", scope: "multi-zone", confidence: "high",
                distinctLocations: ["Room 217", "Room 305", "Library"], zones: ["Hostel", "Library"],
                ticketIds: ["T1", "T2", "T3"], explanation: "Network outage.", recommendedCheck: "Check core switch.",
            }],
            campusPulse: {
                dataQuality: { missingTimestampCount: 0, missingLocationCount: 0, sufficientForTrends: true },
                recurringProblems: [{
                    location: "Room 217", zone: "Hostel", category: "network", subDomain: "wifi_network",
                    confidence: "high", ticketIds: ["T1"], explanation: "Recurring in 217.",
                }],
                hotspots: [{
                    level: "location", locationLabel: "Room 217", confidence: "moderate",
                    topCategories: [{ category: "network" }], topSubDomains: [{ subDomain: "wifi_network" }],
                    ticketIds: ["T1"], explanation: "Hotspot 217.",
                }],
                risingIssues: [],
            },
            silentCrises: {
                alerts: [{
                    ticketId: "T1", category: "network", effectivePriority: "high", status: "new",
                    location: "Room 217", neglectScore: 70, riskLevel: "high", alertTypes: ["stagnation"],
                    relatedTicketIds: ["T2"], priorResolvedTicketIds: [], reasons: ["Stalled."], recommendedAction: "Escalate.",
                }],
                dataQuality: { missingTimestampCount: 0 },
            },
        },
    });
    assert(res.incidents.length === 1, "All 4 findings must collapse into 1 incident");
    assert(res.summary.uniqueActiveTicketCount === 3 && res.incidents[0].activeTicketIds.length === 3,
        "Overlapping T1/T2 must count strictly once (3 total)");
});

// 7 & 8. Different sub-domains in the same building & unrelated rooms/symptoms must stay separate
test("7 & 8. Water and WiFi in Neelkanth Hostel stay separate; unrelated rooms without ripple stay separate", () => {
    const res = analyzeCampusIntelligence([], {
        moduleOutputs: {
            rippleIncidents: [],
            campusPulse: {
                dataQuality: { missingTimestampCount: 0, missingLocationCount: 0, sufficientForTrends: true },
                recurringProblems: [],
                hotspots: [{
                    level: "zone", locationLabel: "Neelkanth Hostel", confidence: "high",
                    topCategories: [{ category: "residence" }, { category: "network" }],
                    topSubDomains: [{ subDomain: "water" }, { subDomain: "wifi_network" }],
                    ticketIds: ["W1", "N1"], explanation: "Neelkanth Hostel hotspot.",
                }],
                risingIssues: [],
            },
            silentCrises: {
                alerts: [
                    {
                        ticketId: "W1", category: "residence", subDomain: "water", effectivePriority: "high", status: "new",
                        location: "Neelkanth Hostel Room 217", neglectScore: 60, riskLevel: "high", alertTypes: ["stagnation"],
                        relatedTicketIds: [], priorResolvedTicketIds: [], reasons: ["Water stopped."], recommendedAction: "Check valve.",
                    },
                    {
                        ticketId: "N1", category: "network", subDomain: "wifi_network", effectivePriority: "high", status: "new",
                        location: "Neelkanth Hostel Room 305", neglectScore: 55, riskLevel: "high", alertTypes: ["stagnation"],
                        relatedTicketIds: [], priorResolvedTicketIds: [], reasons: ["WiFi down."], recommendedAction: "Check AP.",
                    },
                ],
                dataQuality: { missingTimestampCount: 0 },
            },
        },
    });
    assert(res.incidents.length === 2, `Expected 2 separate incidents (water vs wifi), got ${res.incidents.length}`);
    assert(res.incidents.some(i => i.subDomain === "water") && res.incidents.some(i => i.subDomain === "wifi_network"),
        "Zone hotspot must not bridge water and wifi into one incident");
});

// 9. Conflicting module findings preserve uncertainty & record conflicts
test("9. Conflicting module findings record explicit conflicts and reduce confidence", () => {
    const res = analyzeCampusIntelligence([], {
        moduleOutputs: {
            rippleIncidents: [{
                incidentId: "R1", symptomKey: "network_outage", category: "network", scope: "multi-zone", confidence: "high",
                distinctLocations: ["Room 217", "Room 305", "Library"], zones: ["Hostel", "Library"],
                ticketIds: ["C1", "C2", "C3"], explanation: "Multi-zone outage.", recommendedCheck: "Check core switch.",
            }],
            campusPulse: {
                dataQuality: { missingTimestampCount: 1, missingLocationCount: 0, sufficientForTrends: false },
                recurringProblems: [], hotspots: [], risingIssues: [],
            },
            silentCrises: { alerts: [], dataQuality: { missingTimestampCount: 1 } },
            resolutionHints: {
                C1: {
                    ticketId: "C1",
                    hasRecommendation: true,
                    confidenceScore: 65,
                    confidenceLevel: "moderate",
                    documentedEvidence: [{ ticketId: "OLD-1" }],
                    resolutionPatterns: [
                        { team: "network", label: "Reset AP", contestedCount: 1, ticketIds: ["OLD-1"] },
                        { team: "labs", label: "Check switch", contestedCount: 0, ticketIds: ["OLD-2"] },
                    ],
                    inferredRecommendation: { candidateHandoffBasis: "Review OLD-1, OLD-2." },
                },
            },
        },
    });
    const inc = res.incidents[0];
    assert(inc.conflicts.length >= 2, `Expected conflict warnings, got ${JSON.stringify(inc.conflicts)}`);
    assert(inc.confidenceExplanation.includes("Uncertainty noted"), "Confidence explanation must preserve uncertainty");
});

// 10, 11, 14. Missing module outputs, empty/malformed inputs, and insufficient evidence
test("10, 11 & 14. Missing module outputs, empty/malformed inputs, and weak queues return insufficient-evidence safely", () => {
    for (const bad of [[], null, undefined, [null, {}, { text: 123 }]]) {
        const res = analyzeCampusIntelligence(bad);
        assert(res.status === "insufficient-evidence" && res.incidents.length === 0, "Empty/malformed input returns insufficient-evidence");
    }

    const freshQueue = [
        makeTicket("FQ1", { subject: "WiFi slow", location: "Library", text: "WiFi is slow.", receivedAt: "2026-12-11T11:50:00+05:30" }),
        makeTicket("FQ2", { subject: "Bus pass", text: "Bus pass collection timing?", receivedAt: "2026-12-11T11:55:00+05:30" }),
    ];
    assert(analyzeCampusIntelligence(freshQueue, { now: "2026-12-11T12:00:00+05:30" }).status === "insufficient-evidence",
        "Fresh normal queue returns insufficient-evidence");

    // Partial moduleOutputs (only silentCrises provided, others omitted) works cleanly
    const partialModules = analyzeCampusIntelligence([], {
        moduleOutputs: {
            silentCrises: {
                alerts: [{
                    ticketId: "SOLO-1", category: "lab", effectivePriority: "high", status: "new",
                    location: "Lab C204", neglectScore: 78, riskLevel: "critical", alertTypes: ["unresolved_crisis"],
                    relatedTicketIds: [], priorResolvedTicketIds: [], reasons: ["Fire alarm 4h old."], recommendedAction: "Escalate.",
                }],
            },
        },
    });
    assert(partialModules.status === "correlated-incidents-detected" && partialModules.incidents.length === 1,
        "Missing optional moduleOutputs handled gracefully");
});

// 12 & 13. Priority score and combined confidence score bounds & breakdown consistency
test("12 & 13. Priority and combined confidence scores stay within 0-100 and match breakdowns", () => {
    const res = analyzeCampusIntelligence([], {
        moduleOutputs: {
            rippleIncidents: [{
                incidentId: "R-MAX", symptomKey: "mess_illness", category: "residence", scope: "multi-zone", confidence: "high",
                distinctLocations: ["Mess", "Hostel A", "Hostel B"], zones: ["Mess", "Hostel A", "Hostel B"],
                ticketIds: ["X1", "X2", "X3", "X4"], explanation: "Illness cluster.", recommendedCheck: "Medical check.",
            }],
            campusPulse: {
                dataQuality: { missingTimestampCount: 0, missingLocationCount: 0, sufficientForTrends: true },
                recurringProblems: [{ location: "Mess", zone: "Mess", category: "residence", subDomain: "hostel_mess", confidence: "high", ticketIds: ["X1"], explanation: "Recurring." }],
                hotspots: [],
                risingIssues: [{ kind: "subDomain", key: "hostel_mess", label: "Hostel & Mess", ticketIds: ["X1"], explanation: "Rising." }],
            },
            silentCrises: {
                alerts: [{
                    ticketId: "X1", category: "residence", subDomain: "hostel_mess", effectivePriority: "high", status: "new",
                    location: "Mess", neglectScore: 95, riskLevel: "critical", alertTypes: ["unresolved_crisis"],
                    relatedTicketIds: [], priorResolvedTicketIds: ["OLD-X"], reasons: ["Medical crisis."], recommendedAction: "Respond.",
                }],
            },
        },
    });
    const inc = res.incidents[0];
    const priSum = Object.values(inc.priorityBreakdown).reduce((a, b) => a + b, 0);
    const confSum = Object.values(inc.confidenceBreakdown).reduce((a, b) => a + b, 0);
    assert(inc.priorityScore === Math.min(100, priSum) && inc.priorityScore >= 75 && inc.priorityScore <= 100,
        "Priority score matches breakdown and lies in 0-100");
    assert(inc.combinedConfidenceScore === Math.min(100, confSum) && inc.combinedConfidenceScore >= 75 && inc.combinedConfidenceScore <= 100,
        "Combined confidence matches breakdown and lies in 0-100");
});

// 15 & 16. Privacy protection & input immutability
test("15 & 16. Zero student names, student IDs, or staff author names in output; inputs unmutated", () => {
    const requests = [
        makeTicket("P1", {
            subject: "Lab fire alarm in C204",
            location: "Lab C204",
            text: "Lab fire alarm kept going in C204 and smell something burnt.",
            sender: "Tanmay Dube",
            studentId: "stu-tanmay-555",
            receivedAt: "2026-12-11T07:00:00+05:30",
            updates: [{ text: "Checking", author: "Meghna Rao", at: "2026-12-11T07:10:00+05:30" }],
        }),
    ];
    const snapshot = JSON.stringify(requests);
    const result = analyzeCampusIntelligence(requests, { now: "2026-12-11T12:00:00+05:30" });
    assert(JSON.stringify(requests) === snapshot, "Input array and ticket objects must remain unmutated");
    const serialized = JSON.stringify(result);
    for (const secret of ["Tanmay Dube", "stu-tanmay-555", "Meghna Rao"]) {
        assert(!serialized.includes(secret), `Privacy violation: leaked ${secret}`);
    }
});

// 18. Realistic Campus Helpdesk seed scenario (all 40 seed records in data/messages.json)
test("18. All 40 seed records correlate cleanly without false merges (M05, M17, M27 distinct)", () => {
    const seedPath = path.join(process.cwd(), "data", "messages.json");
    const seedRows = JSON.parse(fs.readFileSync(seedPath, "utf8")).map(entry => ({
        ...entry,
        subject: entry.text.split(/\r?\n/, 1)[0].slice(0, 78),
        location: "",
        review: { status: "new", category: "", priority: "", team: "", handoff: "", updates: [] },
    }));
    const res = analyzeCampusIntelligence(seedRows);
    assert(res.status === "correlated-incidents-detected", "Seed emergencies should be detected");
    const allActive = res.incidents.flatMap(i => i.activeTicketIds);
    assert(allActive.includes("M05") && allActive.includes("M17") && allActive.includes("M27"),
        "Seed critical/high emergencies M05, M17, M27 surfaced");
    // Ensure M05 (lab fire) and M27 (lab C207 socket) did NOT merge across distinct rooms C204 vs C207
    const m05Inc = res.incidents.find(i => i.activeTicketIds.includes("M05"));
    assert(!m05Inc.activeTicketIds.includes("M27"), "Different lab rooms C204 and C207 must not merge without a Ripple");
});

console.log(`ALL ${passed} CAMPUS INCIDENT INTELLIGENCE TESTS PASSED.`);

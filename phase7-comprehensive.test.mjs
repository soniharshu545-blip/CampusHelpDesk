import fs from "node:fs";
import path from "node:path";
import { detectRippleEffects } from "./ripple.js";
import { analyzeCampusPulse } from "./campus-pulse.js";
import { detectSilentCrises } from "./silent-crisis.js";
import { recommendResolution } from "./smart-resolution.js";
import { analyzeCampusIntelligence } from "./campus-intelligence.js";

const results = [];
let totalAssertions = 0;
let passedAssertions = 0;
let failedAssertions = 0;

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

function runScenario(id, name, fn) {
    const scenarioFailures = [];
    let scenarioAssertions = 0;
    const check = (cond, msg) => {
        scenarioAssertions++;
        totalAssertions++;
        if (cond) {
            passedAssertions++;
        } else {
            failedAssertions++;
            scenarioFailures.push(msg);
        }
    };

    const t0 = performance.now();
    try {
        fn(check);
    } catch (err) {
        totalAssertions++;
        failedAssertions++;
        scenarioFailures.push(`Uncaught exception: ${err?.stack || err?.message || err}`);
    }
    const elapsedMs = Number((performance.now() - t0).toFixed(2));
    const status = scenarioFailures.length === 0 ? "PASS" : "FAIL";
    results.push({ id, name, status, assertions: scenarioAssertions, failures: scenarioFailures, elapsedMs });
    console.log(`${status} | Scenario ${id}: ${name} (${scenarioAssertions} checks, ${elapsedMs} ms)`);
    for (const f of scenarioFailures) console.error(`   -> FAILURE: ${f}`);
}

// Scenario 1: Multiple students reporting the same Wi-Fi problem in different hostel rooms
runScenario(1, "Same Wi-Fi problem across different hostel rooms", check => {
    const tickets = [
        makeTicket("S1-1", { subject: "Wi-Fi down", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Neelkanth hostel room 217.", sender: "A", receivedAt: "2026-12-11T08:00:00+05:30" }),
        makeTicket("S1-2", { subject: "Wi-Fi down", location: "Neelkanth Hostel Room 305", text: "Wi-Fi down in Neelkanth hostel room 305.", sender: "B", receivedAt: "2026-12-11T08:12:00+05:30" }),
        makeTicket("S1-3", { subject: "No internet", location: "Neelkanth Hostel Room 112", text: "Wi-Fi connects then no internet in room 112.", sender: "C", receivedAt: "2026-12-11T08:22:00+05:30" }),
        makeTicket("S1-4", { subject: "Wi-Fi disconnects", location: "Neelkanth Hostel Room 408", text: "Wi-Fi disconnecting in Neelkanth hostel room 408.", sender: "D", receivedAt: "2026-12-11T08:35:00+05:30" }),
    ];
    const ripples = detectRippleEffects(tickets);
    check(ripples.length === 1, `Expected 1 ripple incident, got ${ripples.length}`);
    check(ripples[0]?.symptomKey === "network_outage" && ripples[0]?.scope === "building-wide", "Expected building-wide network_outage");
    check(ripples[0]?.distinctLocations.length === 4 && ripples[0]?.estimatedAffectedStudents === 4, "Expected 4 rooms and 4 students");
    check(ripples[0]?.verified === false, "Ripple must have verified: false");

    const intel = analyzeCampusIntelligence(tickets, { now: "2026-12-11T09:00:00+05:30" });
    check(intel.status === "correlated-incidents-detected" && intel.incidents.length === 1, "Intelligence should report 1 correlated incident");
    check(intel.incidents[0]?.activeTicketIds.length === 4, "Expected 4 active tickets in incident");
});

// Scenario 2: Water supply complaints recurring across multiple days
runScenario(2, "Water supply complaints recurring across multiple days", check => {
    const tickets = [
        makeTicket("S2-1", { subject: "No water", location: "Hostel Room 217", text: "Hostel room 217 mein paani nahi aa raha.", sender: "Aman Verma", status: "resolved", receivedAt: "2026-12-01T08:00:00+05:30" }),
        makeTicket("S2-2", { subject: "Water stopped", location: "Hostel Room 217", text: "Water supply stopped in Hostel room 217.", sender: "Sara Khan", status: "resolved", receivedAt: "2026-12-05T09:00:00+05:30" }),
        makeTicket("S2-3", { subject: "No water", location: "Hostel Room 217", text: "No water in Hostel room 217.", sender: "Yash Soni", status: "resolved", receivedAt: "2026-12-09T10:00:00+05:30" }),
        makeTicket("S2-4", { subject: "Water stopped", location: "Hostel Room 217", text: "Water supply stopped again in Hostel room 217.", sender: "Aman Verma", status: "new", receivedAt: "2026-12-13T11:00:00+05:30" }),
    ];
    const pulse = analyzeCampusPulse(tickets);
    check(pulse.recurringProblems.length === 1, `Expected 1 recurring water problem, got ${pulse.recurringProblems.length}`);
    check(pulse.recurringProblems[0]?.subDomain === "water" && pulse.recurringProblems[0]?.confidence === "high", "Expected high-confidence water recurrence");
    check(pulse.maintenanceSuggestions.length === 1 && pulse.maintenanceSuggestions[0]?.verified === false, "Expected preventive suggestion");

    const intel = analyzeCampusIntelligence(tickets, { now: "2026-12-13T12:00:00+05:30" });
    check(intel.incidents.length >= 1 && intel.incidents[0]?.subDomain === "water", "Intelligence should surface water incident");
    check(intel.incidents[0]?.activeTicketIds.includes("S2-4") && !intel.incidents[0]?.activeTicketIds.includes("S2-1"),
        "Only active ticket S2-4 should be active; resolved S2-1 must be historical");
});

// Scenario 3: Serious electrical complaints remaining unresolved
runScenario(3, "Serious electrical complaints remaining unresolved", check => {
    const tickets = [
        makeTicket("S3-1", {
            subject: "Sparking switchboard",
            location: "Lab C207",
            text: "Sparking socket in electronics lab C207 is smoking now.",
            priority: "", // untriaged!
            status: "new",
            receivedAt: "2026-12-11T07:00:00+05:30",
        }),
        makeTicket("S3-2", {
            subject: "Hostel power feeder trip",
            location: "Satpura Hostel",
            text: "Power outage and voltage surge in Satpura hostel.",
            priority: "high",
            status: "assigned",
            team: "facilities",
            receivedAt: "2026-12-11T06:00:00+05:30",
        }),
    ];
    const crises = detectSilentCrises(tickets, { now: "2026-12-11T12:00:00+05:30" });
    check(crises.alerts.length === 2, `Expected 2 silent crisis alerts, got ${crises.alerts.length}`);
    check(crises.alerts.every(a => a.neglectScore >= 55 && a.alertTypes.includes("unresolved_crisis")),
        "Both unresolved electrical crises should score >= 55 with unresolved_crisis");
    const intel = analyzeCampusIntelligence(tickets, { now: "2026-12-11T12:00:00+05:30" });
    check(intel.incidents.length === 2, "Separate lab C207 and Satpura Hostel electrical crises must remain separate");
});

// Scenario 4: Previously resolved complaints appearing again
runScenario(4, "Previously resolved complaints appearing again (bounce-back)", check => {
    const tickets = [
        makeTicket("S4-R1", {
            subject: "Wi-Fi down in Room 217",
            location: "Neelkanth Hostel Room 217",
            text: "Wi-Fi down in Neelkanth hostel room 217.",
            status: "resolved",
            team: "network",
            handoff: "Reset AP-2F in Neelkanth Hostel.",
            updates: [{ text: "Restarted AP-2F.", author: "Meghna Rao", at: "2026-12-01T10:00:00+05:30" }],
            receivedAt: "2026-12-01T08:00:00+05:30",
        }),
        makeTicket("S4-R2", {
            subject: "Wi-Fi down in Room 217",
            location: "Neelkanth Hostel Room 217",
            text: "Wi-Fi no internet in Neelkanth hostel room 217.",
            status: "resolved",
            team: "network",
            handoff: "Reset AP-2F again.",
            updates: [{ text: "Restarted AP-2F.", author: "Meghna Rao", at: "2026-12-05T10:00:00+05:30" }],
            receivedAt: "2026-12-05T08:00:00+05:30",
        }),
        makeTicket("S4-NEW", {
            subject: "Wi-Fi down again in Room 217",
            location: "Neelkanth Hostel Room 217",
            text: "Wi-Fi in Neelkanth hostel room 217 stopped working again.",
            status: "new",
            receivedAt: "2026-12-10T09:00:00+05:30",
        }),
    ];
    const crises = detectSilentCrises(tickets, { now: "2026-12-11T12:00:00+05:30" });
    const alert = crises.alerts.find(a => a.ticketId === "S4-NEW");
    check(Boolean(alert) && alert.alertTypes.includes("repeated_failure"), "Silent Crisis must detect repeated_failure");
    check(alert?.priorResolvedTicketIds.includes("S4-R1") && alert?.priorResolvedTicketIds.includes("S4-R2"), "Must cite prior resolved IDs");

    const resolution = recommendResolution(tickets[2], tickets);
    check(resolution.hasRecommendation === true && resolution.scoreBreakdown.postResolutionStability === 0,
        "Smart Resolution must flag contested stability (0 stability points)");
    check(resolution.resolutionPatterns[0]?.contestedCount === 2, "Both historical resolutions should show contestedCount=2");
});

// Scenario 5: Different problems occurring in the same building
runScenario(5, "Different problems occurring in the same building stay separate", check => {
    const tickets = [
        // 3 water episodes in Neelkanth Hostel across 4 days + 1 high-priority Wi-Fi outage + 1 high-priority electrical fault
        makeTicket("S5-W1", { subject: "No water", location: "Neelkanth Hostel Room 101", text: "Water stopped.", status: "resolved", receivedAt: "2026-12-01T08:00:00+05:30" }),
        makeTicket("S5-W2", { subject: "No water", location: "Neelkanth Hostel Room 101", text: "Water stopped.", status: "resolved", receivedAt: "2026-12-04T08:00:00+05:30" }),
        makeTicket("S5-W3", { subject: "No water", location: "Neelkanth Hostel Room 101", text: "Water stopped again.", status: "new", priority: "high", receivedAt: "2026-12-11T05:00:00+05:30" }),
        makeTicket("S5-N1", { subject: "Wi-Fi down", location: "Neelkanth Hostel Room 205", text: "Wi-Fi down.", status: "new", priority: "high", receivedAt: "2026-12-11T05:00:00+05:30" }),
        makeTicket("S5-E1", { subject: "Switchboard smoking", location: "Neelkanth Hostel Room 309", text: "Smoking switchboard.", status: "new", priority: "high", receivedAt: "2026-12-11T05:00:00+05:30" }),
    ];
    const intel = analyzeCampusIntelligence(tickets, { now: "2026-12-11T12:00:00+05:30" });
    check(intel.incidents.length === 3, `Expected 3 separate incidents in Neelkanth Hostel (water, wifi, electricity), got ${intel.incidents.length}`);
    const subs = new Set(intel.incidents.map(i => i.subDomain));
    check(subs.has("water") && subs.has("wifi_network") && subs.has("electricity"), "All 3 sub-domains must remain separated");
});

// Scenario 6: Similar complaints from different locations that should not be merged
runScenario(6, "Similar complaints in different locations (2 rooms) must not be merged", check => {
    const tickets = [
        makeTicket("S6-1", { subject: "Fire alarm C204", location: "Lab C204", text: "Lab fire alarm in C204 and burnt smell.", status: "new", receivedAt: "2026-12-11T07:00:00+05:30" }),
        makeTicket("S6-2", { subject: "Fire alarm C209", location: "Lab C209", text: "Lab fire alarm in C209 and burnt smell.", status: "new", receivedAt: "2026-12-11T07:05:00+05:30" }),
    ];
    const ripples = detectRippleEffects(tickets);
    check(ripples.length === 0, "Only 2 locations should not form a Ripple");
    const intel = analyzeCampusIntelligence(tickets, { now: "2026-12-11T12:00:00+05:30" });
    check(intel.incidents.length === 2, `C204 and C209 must remain 2 separate incidents, got ${intel.incidents.length}`);
});

// Scenario 7: All five intelligence modules contributing evidence to a campus incident
runScenario(7, "All five intelligence modules contributing evidence to one campus incident", check => {
    const tickets = [
        // Historical resolved fixes in Room 217 (Smart Resolution + Campus Pulse multi-day recurrence)
        makeTicket("S7-H1", {
            subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217",
            text: "Wi-Fi connects then says no internet in Neelkanth hostel room 217.",
            sender: "Rohan Das", status: "resolved", category: "network", team: "network",
            handoff: "Reset AP-2F and DHCP pool.",
            updates: [{ text: "Restarted AP-2F; signal restored.", author: "Meghna Rao", at: "2026-12-01T10:00:00+05:30" }],
            receivedAt: "2026-12-01T08:00:00+05:30",
        }),
        makeTicket("S7-H2", {
            subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217",
            text: "Wi-Fi no internet in Neelkanth hostel room 217.",
            sender: "Priya Sen", status: "resolved", category: "network", team: "network",
            handoff: "Reboot AP-2F router port.",
            updates: [{ text: "Rebooted AP-2F switch port.", author: "Meghna Rao", at: "2026-12-05T10:00:00+05:30" }],
            receivedAt: "2026-12-05T08:00:00+05:30",
        }),
        // Active multi-zone outage (Ripple + Campus Pulse + Silent Crisis)
        makeTicket("S7-A1", { subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Neelkanth hostel room 217.", sender: "Aman Verma", priority: "high", receivedAt: "2026-12-11T07:00:00+05:30" }),
        makeTicket("S7-A2", { subject: "Wi-Fi down Room 305", location: "Hostel Room 305", text: "Wi-Fi down in Hostel Room 305.", sender: "Sara Khan", receivedAt: "2026-12-11T08:15:00+05:30" }),
        makeTicket("S7-A3", { subject: "Internet down Library", location: "Library", text: "Internet failure in the library.", sender: "Yash Soni", receivedAt: "2026-12-11T08:30:00+05:30" }),
        makeTicket("S7-A4", { subject: "Network down Computer Lab", location: "Computer Lab", text: "Network failure in the computer lab.", sender: "Ritika Jain", receivedAt: "2026-12-11T08:45:00+05:30" }),
    ];

    const ripple = detectRippleEffects(tickets);
    const pulse = analyzeCampusPulse(tickets);
    const crisis = detectSilentCrises(tickets, { now: "2026-12-11T12:00:00+05:30" });
    const resHint = recommendResolution(tickets[2], tickets);
    const intel = analyzeCampusIntelligence(tickets, { now: "2026-12-11T12:00:00+05:30" });

    check(ripple.length === 1, "Ripple contributed");
    check(pulse.recurringProblems.length === 1, "Campus Pulse contributed");
    check(crisis.alerts.length >= 1, "Silent Crisis contributed");
    check(resHint.hasRecommendation === true, "Smart Resolution contributed");
    check(intel.incidents.length === 1, "Campus Intelligence unified into 1 incident");
    const inc = intel.incidents[0];
    check(Boolean(inc?.moduleConfidences.ripple && inc?.moduleConfidences.campusPulse && inc?.moduleConfidences.silentCrisis && inc?.moduleConfidences.smartResolution),
        "All 4 upstream module confidences preserved in Campus Intelligence");
    check(inc?.verified === false && inc?.advisoryOnly === true, "Output remains advisoryOnly and unverified");
});

// Scenario 8: Missing timestamps and incomplete complaint records
runScenario(8, "Missing timestamps and incomplete complaint records", check => {
    const messy = [
        makeTicket("S8-1", { subject: "", location: "", text: "Wi-Fi down", receivedAt: "" }),
        makeTicket("S8-2", { subject: "Broken", location: "", text: "", receivedAt: "invalid-date" }),
        makeTicket("S8-3", { subject: "Lab fire", location: "Lab C204", text: "Lab fire alarm in C204 and burnt smell.", receivedAt: null }),
        makeTicket("S8-4", { subject: "Portal down", text: "College portal not opening.", receivedAt: "2026-12-11T10:00:00+05:30" }),
    ];
    const r = detectRippleEffects(messy);
    const p = analyzeCampusPulse(messy);
    const c = detectSilentCrises(messy, { now: "2026-12-11T12:00:00+05:30" });
    const sr = recommendResolution(messy[0], messy);
    const ci = analyzeCampusIntelligence(messy, { now: "2026-12-11T12:00:00+05:30" });

    check(Array.isArray(r), "Ripple safe on messy records");
    check(p.dataQuality.missingTimestampCount === 3, `Expected 3 missing timestamps in Pulse, got ${p.dataQuality.missingTimestampCount}`);
    check(c.dataQuality.missingTimestampCount === 3, `Expected 3 missing timestamps in Crisis, got ${c.dataQuality.missingTimestampCount}`);
    check(sr.hasRecommendation === false, "Smart Resolution safe on incomplete data");
    check(ci.incidents.some(i => i.activeTicketIds.includes("S8-3")), "Undated critical lab fire still surfaced cleanly");
});

// Scenario 9: Conflicting signals from different modules
runScenario(9, "Conflicting signals from different modules preserve uncertainty", check => {
    const intel = analyzeCampusIntelligence([], {
        moduleOutputs: {
            rippleIncidents: [{
                incidentId: "R-CONF", symptomKey: "network_outage", category: "network", scope: "multi-zone", confidence: "high",
                distinctLocations: ["Room 217", "Room 305", "Library"], zones: ["Hostel", "Library"],
                ticketIds: ["C1", "C2", "C3"], explanation: "Network outage.", recommendedCheck: "Check core switch.",
            }],
            campusPulse: {
                dataQuality: { missingTimestampCount: 0, missingLocationCount: 0, sufficientForTrends: false },
                recurringProblems: [], hotspots: [], risingIssues: [],
            },
            silentCrises: { alerts: [] },
            resolutionHints: {
                C1: {
                    ticketId: "C1", hasRecommendation: true, confidenceScore: 60, confidenceLevel: "moderate",
                    documentedEvidence: [{ ticketId: "H1" }],
                    resolutionPatterns: [
                        { team: "network", label: "Reset AP", contestedCount: 1, ticketIds: ["H1"] },
                        { team: "labs", label: "Check switch", contestedCount: 0, ticketIds: ["H2"] },
                    ],
                    inferredRecommendation: { candidateHandoffBasis: "Compare H1, H2." },
                },
            },
        },
    });
    const inc = intel.incidents[0];
    check(inc.conflicts.length >= 2, `Expected >=2 conflict warnings, got ${inc.conflicts.length}`);
    check(inc.confidenceBreakdown.dataQualityScore < 20, "Conflicts must penalize dataQualityScore");
    check(inc.confidenceExplanation.includes("Uncertainty noted"), "Confidence explanation must mention uncertainty");
});

// Scenario 10: Duplicate ticket counting across modules
runScenario(10, "Duplicate ticket counting suppressed across modules", check => {
    const intel = analyzeCampusIntelligence([], {
        moduleOutputs: {
            rippleIncidents: [{
                incidentId: "R1", symptomKey: "network_outage", category: "network", scope: "multi-zone", confidence: "high",
                distinctLocations: ["Room 217", "Room 305", "Library"], zones: ["Hostel", "Library"],
                ticketIds: ["T1", "T2", "T3"], explanation: "Outage.", recommendedCheck: "Check core switch.",
            }],
            campusPulse: {
                dataQuality: { missingTimestampCount: 0, missingLocationCount: 0, sufficientForTrends: true },
                recurringProblems: [{ location: "Room 217", zone: "Hostel", category: "network", subDomain: "wifi_network", confidence: "high", ticketIds: ["T1", "T2"], explanation: "Rec." }],
                hotspots: [{ level: "location", locationLabel: "Room 217", confidence: "high", topCategories: [{ category: "network" }], topSubDomains: [{ subDomain: "wifi_network" }], ticketIds: ["T1", "T2"], explanation: "Hot." }],
                risingIssues: [],
            },
            silentCrises: {
                alerts: [{
                    ticketId: "T1", category: "network", subDomain: "wifi_network", effectivePriority: "high", status: "new",
                    location: "Room 217", neglectScore: 70, riskLevel: "high", alertTypes: ["stagnation"],
                    relatedTicketIds: ["T2", "T3"], priorResolvedTicketIds: [], reasons: ["Stalled."], recommendedAction: "Escalate.",
                }],
            },
        },
    });
    check(intel.incidents.length === 1, "Expected 1 deduplicated incident");
    check(intel.summary.uniqueActiveTicketCount === 3 && intel.incidents[0].activeTicketIds.length === 3,
        `Expected exactly 3 unique active tickets, got ${intel.summary.uniqueActiveTicketCount}`);
});

// Scenario 11: Historical tickets must never appear as active tickets
runScenario(11, "Historical resolved tickets remain strictly separate from active tickets", check => {
    const intel = analyzeCampusIntelligence([], {
        moduleOutputs: {
            rippleIncidents: [],
            campusPulse: { dataQuality: { sufficientForTrends: true }, recurringProblems: [], hotspots: [], risingIssues: [] },
            silentCrises: {
                alerts: [{
                    ticketId: "ACT-1", category: "residence", subDomain: "water", effectivePriority: "high", status: "new",
                    location: "Hostel Room 217", neglectScore: 68, riskLevel: "high", alertTypes: ["repeated_failure"],
                    relatedTicketIds: [], priorResolvedTicketIds: ["HIST-OLD-1", "HIST-OLD-2"],
                    reasons: ["Returned after resolution."], recommendedAction: "Check valve.",
                }],
            },
            resolutionHints: {
                "ACT-1": {
                    ticketId: "ACT-1", hasRecommendation: true, confidenceScore: 80, confidenceLevel: "high",
                    documentedEvidence: [{ ticketId: "HIST-OLD-1" }, { ticketId: "HIST-OLD-3" }],
                    resolutionPatterns: [{ team: "facilities", label: "Check valve", contestedCount: 1, ticketIds: ["HIST-OLD-1"] }],
                    inferredRecommendation: { candidateHandoffBasis: "Check HIST-OLD-1, HIST-OLD-3." },
                },
            },
        },
    });
    const inc = intel.incidents[0];
    check(inc.activeTicketIds.length === 1 && inc.activeTicketIds[0] === "ACT-1", "Only ACT-1 may be active");
    for (const h of ["HIST-OLD-1", "HIST-OLD-2", "HIST-OLD-3"]) {
        check(inc.historicalTicketIds.includes(h) && !inc.activeTicketIds.includes(h), `${h} must be historical only`);
    }
});

// Scenario 12: False-positive incident detection guards
runScenario(12, "False-positive guards across same-room burst, personal tickets, waiting state, and seed data", check => {
    const sameRoomBurst = [
        makeTicket("FP1", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "A", receivedAt: "2026-12-11T08:00:00+05:30" }),
        makeTicket("FP2", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "B", receivedAt: "2026-12-11T08:05:00+05:30" }),
        makeTicket("FP3", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "C", receivedAt: "2026-12-11T08:10:00+05:30" }),
        makeTicket("FP4", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down.", sender: "D", receivedAt: "2026-12-11T08:15:00+05:30" }),
    ];
    check(detectRippleEffects(sameRoomBurst).length === 0, "Same-room burst must not trigger Ripple");
    check(analyzeCampusPulse(sameRoomBurst).recurringProblems.length === 0, "Same-room burst must not trigger Pulse recurrence");

    const personal = [
        makeTicket("PR1", { subject: "Cupboard key", location: "Hostel Room 101", text: "Cupboard key stuck.", sender: "A", receivedAt: "2026-12-11T08:00:00+05:30" }),
        makeTicket("PR2", { subject: "ID card typo", location: "Student Office", text: "ID card spelling typo.", sender: "B", receivedAt: "2026-12-11T08:10:00+05:30" }),
        makeTicket("PR3", { subject: "Scholarship typo", location: "Accounts Office", text: "Scholarship fee receipt typo.", sender: "C", receivedAt: "2026-12-11T08:20:00+05:30" }),
        makeTicket("PR4", { subject: "Lost umbrella", location: "Library", text: "Lost my personal umbrella.", sender: "D", receivedAt: "2026-12-11T08:30:00+05:30" }),
    ];
    check(analyzeCampusIntelligence(personal, { now: "2026-12-11T09:00:00+05:30" }).status === "insufficient-evidence",
        "Unrelated personal fresh complaints must yield insufficient-evidence");

    const waitingValid = [
        makeTicket("WT1", {
            subject: "Room info needed", text: "Water cooler issue.", status: "waiting", priority: "medium",
            receivedAt: "2026-12-10T10:00:00+05:30",
            updates: [{ text: "Which floor?", author: "Meghna Rao", at: "2026-12-10T11:00:00+05:30" }],
        }),
    ];
    check(detectSilentCrises(waitingValid, { now: "2026-12-11T12:00:00+05:30" }).alerts.length === 0,
        "Waiting ticket within grace period must not false-alarm");

    const seedRows = JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", "messages.json"), "utf8")).map(e => ({
        ...e, subject: e.text.split(/\r?\n/, 1)[0].slice(0, 78), location: "", review: { status: "new", category: "", priority: "", team: "", handoff: "", updates: [] },
    }));
    check(detectRippleEffects(seedRows).length === 0, "Seed 40 messages produce 0 false Ripples");
    check(analyzeCampusPulse(seedRows).recurringProblems.length === 0, "Seed 40 messages produce 0 false Pulse recurrences");
});

// Scenario 13: Privacy protection across all 5 modules
runScenario(13, "Privacy protection removes all personal names, student IDs, and staff author names", check => {
    const piiRecords = [
        makeTicket("PII-H1", {
            subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Room 217.",
            sender: "Aarav Kulkarni", studentId: "stu-aarav-999", status: "resolved", team: "network",
            handoff: "Reset AP-2F for Aarav Kulkarni (stu-aarav-999).",
            updates: [{ text: "Staff Ananya fixed AP-2F for Aarav.", author: "Staff Ananya", at: "2026-12-01T10:00:00+05:30" }],
            receivedAt: "2026-12-01T08:00:00+05:30",
        }),
        makeTicket("PII-H2", {
            subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down in Room 217.",
            sender: "Meera Nair", studentId: "stu-meera-888", status: "resolved", team: "network",
            handoff: "Checked switch for Meera Nair.",
            updates: [{ text: "Dr. Vikram verified port.", author: "Dr. Vikram", at: "2026-12-05T10:00:00+05:30" }],
            receivedAt: "2026-12-05T08:00:00+05:30",
        }),
        makeTicket("PII-A1", { subject: "Wi-Fi down Room 217", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down.", sender: "Kabir Sen", studentId: "stu-kabir-777", priority: "high", receivedAt: "2026-12-11T07:00:00+05:30" }),
        makeTicket("PII-A2", { subject: "Wi-Fi down Room 305", location: "Hostel Room 305", text: "Wi-Fi down.", sender: "Zoya Khan", studentId: "stu-zoya-666", receivedAt: "2026-12-11T08:10:00+05:30" }),
        makeTicket("PII-A3", { subject: "Internet down Library", location: "Library", text: "Internet down.", sender: "Dev Patel", studentId: "stu-dev-555", receivedAt: "2026-12-11T08:20:00+05:30" }),
        makeTicket("PII-A4", { subject: "Network down Computer Lab", location: "Computer Lab", text: "Network down.", sender: "Neha Rao", studentId: "stu-neha-444", receivedAt: "2026-12-11T08:30:00+05:30" }),
    ];

    const outputs = [
        detectRippleEffects(piiRecords),
        analyzeCampusPulse(piiRecords),
        detectSilentCrises(piiRecords, { now: "2026-12-11T12:00:00+05:30" }),
        recommendResolution(piiRecords[2], piiRecords),
        analyzeCampusIntelligence(piiRecords, { now: "2026-12-11T12:00:00+05:30" }),
    ];
    const secrets = [
        "Aarav Kulkarni", "Aarav", "stu-aarav-999", "Staff Ananya", "Ananya",
        "Meera Nair", "Meera", "stu-meera-888", "Dr. Vikram", "Vikram",
        "Kabir Sen", "stu-kabir-777", "Zoya Khan", "stu-zoya-666",
        "Dev Patel", "stu-dev-555", "Neha Rao", "stu-neha-444",
    ];
    for (let i = 0; i < outputs.length; i++) {
        const json = JSON.stringify(outputs[i]);
        for (const s of secrets) {
            check(!json.includes(s), `Module[${i}] leaked PII token "${s}"`);
        }
    }
});

// Scenario 14: Input immutability across all 5 modules
runScenario(14, "Input immutability across all five modules", check => {
    const records = [
        makeTicket("IM-1", { subject: "Wi-Fi down", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down.", status: "resolved", team: "network", handoff: "Reset AP.", updates: [{ text: "Done.", author: "Meghna Rao", at: "2026-12-01T09:00:00+05:30" }], receivedAt: "2026-12-01T08:00:00+05:30" }),
        makeTicket("IM-2", { subject: "Wi-Fi down", location: "Neelkanth Hostel Room 217", text: "Wi-Fi down.", priority: "high", receivedAt: "2026-12-11T07:00:00+05:30" }),
        makeTicket("IM-3", { subject: "Wi-Fi down", location: "Hostel Room 305", text: "Wi-Fi down.", receivedAt: "2026-12-11T08:00:00+05:30" }),
        makeTicket("IM-4", { subject: "Internet down", location: "Library", text: "Internet down.", receivedAt: "2026-12-11T08:15:00+05:30" }),
    ];
    const snap = JSON.stringify(records);
    detectRippleEffects(records);
    analyzeCampusPulse(records);
    detectSilentCrises(records, { now: "2026-12-11T12:00:00+05:30" });
    recommendResolution(records[1], records);
    analyzeCampusIntelligence(records, { now: "2026-12-11T12:00:00+05:30" });
    check(JSON.stringify(records) === snap, "All 5 modules must leave input records strictly unmodified");
});

// Scenario 15: Priority and confidence score boundaries (0-100)
runScenario(15, "Priority and confidence score boundaries strictly within 0-100", check => {
    const extreme = makeTicket("EX-1", { subject: "Fire", location: "Lab C204", text: "Lab fire alarm in C204 and burnt smell.", priority: "high", receivedAt: "2026-12-01T00:00:00+05:30" });
    const crisis = detectSilentCrises([extreme], { now: "2026-12-11T12:00:00+05:30" });
    check(crisis.alerts[0].neglectScore >= 0 && crisis.alerts[0].neglectScore <= 100, "Neglect score bounded 0-100");

    const intel = analyzeCampusIntelligence([extreme], { now: "2026-12-11T12:00:00+05:30" });
    const inc = intel.incidents[0];
    check(inc.priorityScore >= 0 && inc.priorityScore <= 100, "Priority score bounded 0-100");
    check(inc.combinedConfidenceScore >= 0 && inc.combinedConfidenceScore <= 100, "Confidence score bounded 0-100");
});

// Scenario 16: Insufficient evidence handling
runScenario(16, "Insufficient evidence handling across all modules", check => {
    const minimal = [
        makeTicket("IE-1", { subject: "Projector", location: "Room 101", text: "Projector broken.", status: "resolved", handoff: "", updates: [], receivedAt: "2026-12-01T10:00:00+05:30" }),
        makeTicket("IE-2", { subject: "Projector", location: "Room 102", text: "Projector not working.", status: "new", receivedAt: "2026-12-11T11:50:00+05:30" }),
    ];
    check(detectRippleEffects(minimal).length === 0, "Insufficient locations for Ripple");
    check(analyzeCampusPulse(minimal).dataQuality.sufficientForTrends === false, "Insufficient volume for Pulse trends");
    check(detectSilentCrises(minimal, { now: "2026-12-11T12:00:00+05:30" }).alerts.length === 0, "Fresh low ticket emits 0 Silent Crisis alerts");
    check(recommendResolution(minimal[1], minimal).hasRecommendation === false, "Silent resolved ticket yields hasRecommendation: false");
    check(analyzeCampusIntelligence(minimal, { now: "2026-12-11T12:00:00+05:30" }).status === "insufficient-evidence",
        "Campus Intelligence returns insufficient-evidence");
});

// Scenario 17: Empty and malformed datasets
runScenario(17, "Empty and malformed datasets never throw runtime errors", check => {
    for (const bad of [[], null, undefined, [null, undefined, 42, "bad", {}, { id: 9, text: 123, receivedAt: {} }]]) {
        check(Array.isArray(detectRippleEffects(bad)), "Ripple handles invalid input");
        check(Array.isArray(analyzeCampusPulse(bad).recurringProblems), "Pulse handles invalid input");
        check(Array.isArray(detectSilentCrises(bad).alerts), "Silent Crisis handles invalid input");
        check(recommendResolution(bad?.[0], bad).hasRecommendation === false, "Smart Resolution handles invalid input");
        check(analyzeCampusIntelligence(bad).status === "insufficient-evidence", "Campus Intelligence handles invalid input");
    }
});

// Scenario 18: Larger synthetic dataset with >= 500 records (550 records) + performance benchmarking
runScenario(18, "Large 550-record synthetic dataset end-to-end scale and performance check", check => {
    const synthetic = [];
    const baseMs = Date.parse("2026-11-15T08:00:00+05:30");

    // 500 routine spread complaints over 25 days (resolved & open) across varied locations/categories
    const templates = [
        { sub: "Bus pass query", loc: "Student Office", txt: "Bus pass pickup hours?", cat: "student", team: "student", handoff: "Confirm pickup hours at counter.", upd: "Pickup available 1-2 PM." },
        { sub: "Scholarship receipt", loc: "", txt: "Scholarship fee receipt copy requested.", cat: "accounts", team: "accounts", handoff: "Verify fee ledger and issue copy.", upd: "Receipt copy issued at Accounts." },
        { sub: "Exam room query", loc: "Room A302", txt: "Exam timetable room confirmation.", cat: "exams", team: "exams", handoff: "Verify official seating sheet.", upd: "Confirmed Room A302." },
        { sub: "Lab workstation mouse", loc: "Lab C109", txt: "Workstation missing mouse in lab.", cat: "lab", team: "labs", handoff: "Replace spare mouse in lab.", upd: "Provided spare mouse." },
        { sub: "Hostel laundry slot", loc: "Vindhya Hostel", txt: "Hostel laundry slot sheet outdated.", cat: "residence", team: "facilities", handoff: "Update laundry sheet.", upd: "Posted updated sheet." },
    ];
    for (let i = 0; i < 500; i++) {
        const tpl = templates[i % templates.length];
        const ts = new Date(baseMs + i * 70 * 60 * 1000).toISOString(); // spread across ~24 days
        const isResolved = i < 470;
        synthetic.push(makeTicket(`SYN-${i}`, {
            subject: tpl.sub,
            location: tpl.loc,
            text: `${tpl.txt} Ticket ref ${i}.`,
            sender: `Student ${i % 60}`,
            studentId: `stu-${i % 60}`,
            status: isResolved ? "resolved" : "new",
            category: tpl.cat,
            team: isResolved ? tpl.team : "",
            handoff: isResolved ? tpl.handoff : "",
            updates: isResolved ? [{ text: tpl.upd, author: "Meghna Rao", at: ts }] : [],
            receivedAt: ts,
        }));
    }

    // Plus 40 multi-day rising water complaints in Satpura Hostel across final 5 days
    const finalBase = Date.parse("2026-12-10T08:00:00+05:30");
    for (let j = 0; j < 40; j++) {
        const ts = new Date(finalBase - (j % 5) * 24 * 3600 * 1000 + (j * 15 * 60 * 1000)).toISOString();
        synthetic.push(makeTicket(`SYN-W-${j}`, {
            subject: "Water supply stopped",
            location: `Satpura Hostel Room ${100 + (j % 10)}`,
            text: "Satpura hostel water supply has stopped.",
            sender: `Hostel Student ${j % 20}`,
            studentId: `hstu-${j % 20}`,
            status: j < 20 ? "resolved" : "new",
            team: j < 20 ? "facilities" : "",
            handoff: j < 20 ? "Inspect main valve and pump in Satpura Hostel." : "",
            updates: j < 20 ? [{ text: "Reset booster pump and valve.", author: "Meghna Rao", at: ts }] : [],
            receivedAt: ts,
        }));
    }

    // Plus 10 active multi-zone Wi-Fi ripple + 1 high-priority lab crisis at end of dataset
    for (let k = 0; k < 9; k++) {
        const locs = ["Neelkanth Hostel Room 217", "Hostel Room 305", "Library", "Computer Lab"];
        const loc = locs[k % locs.length];
        synthetic.push(makeTicket(`SYN-NET-${k}`, {
            subject: "Wi-Fi failure",
            location: loc,
            text: `Wi-Fi failure in ${loc}.`,
            sender: `Net User ${k}`,
            studentId: `net-${k}`,
            status: "new",
            priority: k === 0 ? "high" : "",
            receivedAt: new Date(finalBase + (k * 5 * 60 * 1000)).toISOString(),
        }));
    }
    synthetic.push(makeTicket("SYN-FIRE", {
        subject: "Lab fire alarm",
        location: "Lab C204",
        text: "Lab fire alarm in C204 and burnt smell.",
        sender: "Lab Reporter",
        studentId: "lab-rep-1",
        status: "new",
        receivedAt: new Date(finalBase - 4 * 3600 * 1000).toISOString(),
    }));

    check(synthetic.length === 550, `Expected 550 synthetic records, got ${synthetic.length}`);
    const nowRef = new Date(finalBase + 2 * 3600 * 1000).toISOString();

    const tR0 = performance.now();
    const ripOut = detectRippleEffects(synthetic);
    const tR = Number((performance.now() - tR0).toFixed(2));

    const tP0 = performance.now();
    const pulOut = analyzeCampusPulse(synthetic, { referenceDate: nowRef });
    const tP = Number((performance.now() - tP0).toFixed(2));

    const tC0 = performance.now();
    const criOut = detectSilentCrises(synthetic, { now: nowRef });
    const tC = Number((performance.now() - tC0).toFixed(2));

    const tS0 = performance.now();
    const srOut = recommendResolution(synthetic[synthetic.length - 2], synthetic);
    const tS = Number((performance.now() - tS0).toFixed(2));

    const tI0 = performance.now();
    const intOut = analyzeCampusIntelligence(synthetic, { now: nowRef });
    const tI = Number((performance.now() - tI0).toFixed(2));

    console.log(`   [Benchmark 550 records] ripple=${tR}ms | pulse=${tP}ms | crisis=${tC}ms | smartRes=${tS}ms | intelligence=${tI}ms`);

    check(ripOut.length >= 1, "550-record test detects active multi-zone Wi-Fi ripple");
    check(pulOut.hotspots.length >= 1 && pulOut.risingIssues.length >= 1, "550-record test detects Satpura water hotspot & rising trend");
    check(criOut.alerts.some(a => a.ticketId === "SYN-FIRE"), "550-record test detects high-priority lab fire crisis");
    check(intOut.status === "correlated-incidents-detected" && intOut.incidents.length >= 2, "550-record intelligence correlates findings cleanly");
    check(intOut.incidents.every(i => i.priorityScore >= 0 && i.priorityScore <= 100 && i.combinedConfidenceScore >= 0 && i.combinedConfidenceScore <= 100),
        "All scores stay within 0-100 at scale");
    check(tI < 2000, `End-to-end intelligence on 550 records should finish well under 2s (took ${tI}ms)`);
});

console.log("\n=== PHASE 7 SUMMARY ===");
console.log(`Scenarios: ${results.filter(r => r.status === "PASS").length}/${results.length} passed`);
console.log(`Assertions: ${passedAssertions}/${totalAssertions} passed (${failedAssertions} failed)`);
if (failedAssertions > 0) process.exit(1);

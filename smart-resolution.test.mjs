import fs from "node:fs";
import path from "node:path";
import { filterResolvedWithEvidence, recommendResolution } from "./smart-resolution.js";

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
    sender = "Aman Verma",
    studentId = "aman",
    receivedAt = "2026-12-01T08:00:00+05:30",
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
        studentId,
        receivedAt,
        review: { status, category, priority, team, handoff, updates },
    };
}

// 1. Strong historical match in the same location
test("1. Strong historical match in same location yields high-confidence evidence and advisory recommendation", () => {
    const target = makeTicket("NEW-1", {
        subject: "WiFi down in room 217",
        location: "Neelkanth Hostel Room 217",
        text: "WiFi connects then says no internet in Neelkanth hostel room 217.",
        receivedAt: "2026-12-10T09:00:00+05:30",
    });
    const history = [
        makeTicket("RES-1", {
            subject: "WiFi down in room 217",
            location: "Neelkanth Hostel Room 217",
            text: "WiFi in Neelkanth hostel room 217 connects then says no internet.",
            status: "resolved",
            category: "network",
            team: "network",
            handoff: "Network team: Reset second-floor AP and check DHCP pool in Room 217.",
            updates: [{ text: "Restarted AP-2F and renewed DHCP lease; Wi-Fi restored.", author: "Meghna Rao", at: "2026-12-01T10:00:00+05:30" }],
            receivedAt: "2026-12-01T08:00:00+05:30",
        }),
        makeTicket("RES-2", {
            subject: "No internet in Neelkanth room 217",
            location: "Hostel Room 217",
            text: "No internet on WiFi in room 217.",
            status: "resolved",
            category: "network",
            team: "network",
            handoff: "Network team: Reboot AP-2F router port for Room 217.",
            updates: [{ text: "Rebooted AP-2F switch port.", author: "Meghna Rao", at: "2026-12-04T11:00:00+05:30" }],
            receivedAt: "2026-12-04T09:00:00+05:30",
        }),
    ];
    const res = recommendResolution(target, history);
    assert(res.hasRecommendation === true, "Expected recommendation");
    assert(res.confidenceLevel === "high" && res.confidenceScore >= 75, `Expected high confidence, got ${res.confidenceScore}`);
    assert(res.documentedEvidence.length === 2, "Expected 2 documented evidence items");
    assert(res.inferredRecommendation.verified === false && res.inferredRecommendation.advisoryOnly === true,
        "Must set verified: false and advisoryOnly: true");
});

// 2. Strong historical match across different rooms
test("2. Strong historical match across different rooms recommends proven solution with lower location weight", () => {
    const target = makeTicket("NEW-2", {
        subject: "WiFi disconnecting in Room 305",
        location: "Hostel Room 305",
        text: "WiFi keeps disconnecting in Hostel Room 305 and says no internet.",
        receivedAt: "2026-12-10T09:00:00+05:30",
    });
    const history = [
        makeTicket("RES-10", {
            subject: "WiFi disconnecting in Room 108",
            location: "Hostel Room 108",
            text: "WiFi keeps disconnecting in Hostel Room 108 and says no internet.",
            status: "resolved",
            team: "network",
            handoff: "Check router/AP power and DHCP lease.",
            updates: [{ text: "Restarted floor access point and cleared DHCP.", author: "Meghna Rao", at: "2026-12-02T10:00:00+05:30" }],
        }),
        makeTicket("RES-11", {
            subject: "WiFi no internet in Library",
            location: "Library",
            text: "WiFi connects then says no internet in Library.",
            status: "resolved",
            team: "network",
            handoff: "Restart access point and verify DHCP.",
            updates: [{ text: "Reset access point.", author: "Meghna Rao", at: "2026-12-03T10:00:00+05:30" }],
        }),
    ];
    const res = recommendResolution(target, history);
    assert(res.hasRecommendation === true && res.inferredRecommendation.suggestedTeam === "network",
        "Cross-room WiFi fix should recommend network team");
    assert(res.documentedEvidence[0].similarityScore >= 50, "Cross-room similarity should exceed 50");
});

// 3. Same room but different issue must NOT match
test("3. Same room but different issue (water vs wifi in Room 217) does not match", () => {
    const target = makeTicket("NEW-3", {
        subject: "Water supply stopped in Room 217",
        location: "Neelkanth Hostel Room 217",
        text: "Water supply stopped in Neelkanth hostel room 217 since morning.",
    });
    const wifiOnlyHistory = [
        makeTicket("RES-W", {
            subject: "WiFi down in Room 217",
            location: "Neelkanth Hostel Room 217",
            text: "WiFi down in Neelkanth hostel room 217.",
            status: "resolved",
            team: "network",
            handoff: "Reset AP in room 217.",
        }),
    ];
    const res = recommendResolution(target, wifiOnlyHistory);
    assert(res.hasRecommendation === false && res.documentedEvidence.length === 0,
        "Water ticket must never match resolved WiFi ticket in same room");
});

// 4. Unresolved tickets must NOT become historical evidence
test("4. Unresolved tickets (new, assigned, active, waiting) are excluded from historical evidence", () => {
    const target = makeTicket("NEW-4", { subject: "WiFi down", text: "WiFi is down in Room 217." });
    const unresolved = ["new", "assigned", "active", "waiting"].map((status, i) => makeTicket(`UN-${i}`, {
        subject: "WiFi down",
        location: "Hostel Room 217",
        text: "WiFi is down in Room 217.",
        status,
        team: "network",
        handoff: "Reset router.",
        updates: [{ text: "Working on it", author: "Meghna Rao", at: "2026-12-02T10:00:00+05:30" }],
    }));
    assert(filterResolvedWithEvidence(unresolved).length === 0, "No unresolved tickets should pass filter");
    assert(recommendResolution(target, unresolved).hasRecommendation === false, "Must return no recommendation");
});

// 5. Resolved tickets without documented actions must NOT generate recommendations
test("5. Resolved tickets lacking handoff and updates never invent resolution steps", () => {
    const target = makeTicket("NEW-5", { subject: "Projector broken", text: "Classroom projector is not working." });
    const silentResolved = [
        makeTicket("SR-1", {
            subject: "Projector broken",
            location: "Classroom A101",
            text: "Classroom projector is not working.",
            status: "resolved",
            team: "facilities",
            handoff: "",
            updates: [],
        }),
    ];
    assert(filterResolvedWithEvidence(silentResolved).length === 0, "Silent resolved tickets must be filtered out");
    const res = recommendResolution(target, silentResolved);
    assert(res.hasRecommendation === false && res.inferredRecommendation === null,
        "Silent resolved tickets must return hasRecommendation: false");
});

// 6. English and Hinglish issue matching
test("6. Hinglish query matches English resolved water-supply solution and vice versa", () => {
    const target = makeTicket("NEW-6", {
        subject: "Hostel room 217 mein paani nahi aa raha",
        location: "Hostel Room 217",
        text: "Hostel room 217 mein paani nahi aa raha hai.",
        receivedAt: "2026-12-10T08:00:00+05:30",
    });
    const history = [
        makeTicket("RES-H1", {
            subject: "No water in Hostel Room 217",
            location: "Hostel Room 217",
            text: "Water supply stopped in Hostel Room 217.",
            status: "resolved",
            team: "facilities",
            handoff: "Inspect pipeline valve and booster pump for Room 217.",
            updates: [{ text: "Opened main wing valve and bled air from pipeline.", author: "Meghna Rao", at: "2026-12-01T11:00:00+05:30" }],
        }),
    ];
    const res = recommendResolution(target, history);
    assert(res.hasRecommendation === true && res.inferredRecommendation.suggestedTeam === "facilities",
        "Hinglish water query should match English resolved water ticket");
});

// 7 & 8. Multiple resolutions supporting one action & confidence score calculation
test("7-8. Multiple resolved tickets supporting same action score higher than single match; breakdown sums accurately", () => {
    const target = makeTicket("NEW-7", {
        subject: "ID card printer ribbon out",
        location: "Student Office Desk 2",
        text: "ID card printer at student office desk 2 ran out of blue ribbon.",
        receivedAt: "2026-12-10T09:00:00+05:30",
    });
    const single = [
        makeTicket("R-ID1", {
            subject: "ID card printer out of ribbon",
            location: "Student Office Desk 2",
            text: "ID card printer at student office desk 2 needs blue ribbon.",
            status: "resolved",
            team: "student",
            handoff: "Replace blue ribbon in desk 2 printer.",
            updates: [{ text: "Replaced ribbon and printed pending cards.", author: "Meghna Rao", at: "2026-12-01T11:00:00+05:30" }],
        }),
    ];
    const triple = [
        ...single,
        makeTicket("R-ID2", {
            subject: "Printer ribbon finished at desk 2",
            location: "Student Office Desk 2",
            text: "ID card printer at desk 2 out of blue ribbon.",
            status: "resolved",
            team: "student",
            handoff: "Restock ribbon in printer.",
            updates: [{ text: "Installed spare ribbon at desk 2.", author: "Meghna Rao", at: "2026-12-03T11:00:00+05:30" }],
            receivedAt: "2026-12-03T09:00:00+05:30",
        }),
        makeTicket("R-ID3", {
            subject: "ID card printer stopped",
            location: "Student Office Desk 2",
            text: "Student office desk 2 id card printer blue ribbon empty.",
            status: "resolved",
            team: "student",
            handoff: "Check desk 2 printer ribbon.",
            updates: [{ text: "Replaced ribbon cartridge.", author: "Meghna Rao", at: "2026-12-06T11:00:00+05:30" }],
            receivedAt: "2026-12-06T09:00:00+05:30",
        }),
    ];
    const res1 = recommendResolution(target, single);
    const res3 = recommendResolution(target, triple);
    assert(res3.confidenceScore > res1.confidenceScore && res3.confidenceLevel === "high",
        "3 consistent matches should score higher than 1 match");
    const sum3 = Object.values(res3.scoreBreakdown).reduce((a, b) => a + b, 0);
    assert(res3.confidenceScore === Math.min(100, sum3), "Confidence score must equal sum of scoreBreakdown");
    assert(res3.resolutionPatterns[0].supportCount === 3 && res3.resolutionPatterns[0].actionTheme === "student_office_supply",
        "All 3 resolutions should group into student_office_supply pattern");
});

// 9 & 13. Conflicting/recurring post-resolution failures reduce confidence and suppress weak single contested matches
test("9 & 13. Post-resolution recurrence lowers stability score and suppresses weak contested recommendations", () => {
    const target = makeTicket("NEW-9", {
        subject: "Water cooler not cooling",
        location: "Hostel Ground Floor",
        text: "Hostel ground floor water cooler is not cooling water.",
        receivedAt: "2026-12-10T10:00:00+05:30",
    });
    const weakContestedPool = [
        makeTicket("RES-C1", {
            subject: "Water cooler issue",
            location: "Hostel Block B",
            text: "Water cooler not cooling properly.",
            status: "resolved",
            team: "facilities",
            handoff: "Toggle cooler power switch.",
            receivedAt: "2026-12-01T10:00:00+05:30",
        }),
        // Subsequent recurrence makes RES-C1 contested (postResolutionStable: false)
        makeTicket("FOLLOW-UP", {
            subject: "Water cooler still warm",
            location: "Hostel Block B",
            text: "Water cooler not cooling again.",
            status: "new",
            receivedAt: "2026-12-03T10:00:00+05:30",
        }),
    ];
    const contestedRes = recommendResolution(target, weakContestedPool);
    assert(contestedRes.hasRecommendation === false && contestedRes.confidenceLevel === "insufficient",
        `Weak single contested resolution should fall below 50 threshold (got ${contestedRes.confidenceScore})`);

    // Strong same-location contested match still surfaces stability warning with reduced stability score (0)
    const sameLocContested = [
        makeTicket("RES-C2", {
            subject: "Water cooler not cooling",
            location: "Hostel Ground Floor",
            text: "Hostel ground floor water cooler is not cooling water.",
            status: "resolved",
            team: "facilities",
            handoff: "Reset cooler switch.",
            receivedAt: "2026-12-01T10:00:00+05:30",
        }),
        makeTicket("RES-C3", {
            subject: "Water cooler warm",
            location: "Hostel Ground Floor",
            text: "Water cooler not cooling water on hostel ground floor.",
            status: "resolved",
            team: "facilities",
            handoff: "Check cooler switch.",
            receivedAt: "2026-12-04T10:00:00+05:30",
        }),
        makeTicket("FOLLOW-UP-2", {
            subject: "Cooler still not cooling",
            location: "Hostel Ground Floor",
            text: "Water cooler on hostel ground floor is not cooling again.",
            status: "new",
            receivedAt: "2026-12-06T10:00:00+05:30",
        }),
    ];
    const resContested2 = recommendResolution(target, sameLocContested);
    assert(resContested2.hasRecommendation === true && resContested2.scoreBreakdown.postResolutionStability === 0,
        "Contested resolutions must receive 0 stability bonus");
    assert(resContested2.resolutionPatterns[0].contestedCount === 2 && resContested2.inferredRecommendation.summary.includes("recurrence"),
        "Summary must warn about follow-up recurrence");
});

// 10 & 11. Missing locations, missing timestamps, empty & malformed inputs
test("10-11. Missing location/timestamps and empty/malformed inputs handled safely", () => {
    for (const bad of [null, undefined, {}, { text: 123 }]) {
        assert(recommendResolution(bad, []).hasRecommendation === false, "Malformed target safely returns no recommendation");
    }
    const targetNoLoc = makeTicket("ML-1", { subject: "Portal locked", text: "College portal locked, cannot login.", receivedAt: "bad" });
    const historyNoLoc = [
        null,
        {},
        makeTicket("ML-R1", {
            subject: "College portal account locked",
            text: "Cannot login because college portal account is locked.",
            status: "resolved",
            team: "accounts",
            handoff: "Verify identity and unlock student portal account.",
            receivedAt: "",
        }),
    ];
    const res = recommendResolution(targetNoLoc, historyNoLoc);
    assert(res.hasRecommendation === true && res.inferredRecommendation.suggestedTeam === "accounts",
        "Missing location/timestamps still match safely on strong portal_access text");
});

// 12. Privacy sanitization (including names embedded inside handoffs and updates)
test("12. Privacy sanitization scrubs sender, studentId, and update author names even when embedded inside text", () => {
    const target = makeTicket("PR-TARGET", {
        subject: "WiFi down in room 217",
        location: "Neelkanth Hostel Room 217",
        text: "WiFi down in Neelkanth hostel room 217.",
        sender: "Priya Nair",
        studentId: "stu-priya-88",
    });
    const history = [
        makeTicket("PR-RES", {
            subject: "WiFi down in room 217",
            location: "Neelkanth Hostel Room 217",
            text: "WiFi down in Neelkanth hostel room 217.",
            sender: "Rohan Deshmukh",
            studentId: "stu-rohan-44",
            status: "resolved",
            team: "network",
            handoff: "Reset AP-2F for Rohan Deshmukh (stu-rohan-44) in Room 217.",
            updates: [{ text: "Meghna Rao restarted AP-2F and notified Rohan.", author: "Meghna Rao", at: "2026-12-01T10:00:00+05:30" }],
        }),
    ];
    const serialized = JSON.stringify(recommendResolution(target, history));
    for (const secret of ["Priya Nair", "stu-priya-88", "Rohan Deshmukh", "Rohan", "stu-rohan-44", "Meghna Rao"]) {
        assert(!serialized.includes(secret), `Privacy leak detected: found "${secret}" in output`);
    }
    assert(serialized.includes("[student]") && serialized.includes("[staff]"), "Expected redacted placeholders in sanitized excerpts");
});

// 14. Immutability: original target and candidate ticket objects remain unchanged
test("14. Original target and candidate objects are never mutated", () => {
    const target = makeTicket("IM-1", { subject: "WiFi down", location: "Hostel Room 217", text: "WiFi down in room 217." });
    const history = [
        makeTicket("IM-2", {
            subject: "WiFi down",
            location: "Hostel Room 217",
            text: "WiFi down in room 217.",
            status: "resolved",
            team: "network",
            handoff: "Reset AP.",
            updates: [{ text: "Restarted AP.", author: "Meghna Rao", at: "2026-12-01T10:00:00+05:30" }],
        }),
    ];
    const targetBefore = JSON.stringify(target);
    const historyBefore = JSON.stringify(history);
    recommendResolution(target, history);
    assert(JSON.stringify(target) === targetBefore && JSON.stringify(history) === historyBefore,
        "Original target and candidate objects must remain completely unmodified");
});

// 15. All 40 original seed records (none are resolved -> zero fabricated recommendations)
test("15. All 40 seed records (unresolved) produce zero fabricated recommendations", () => {
    const seedPath = path.join(process.cwd(), "data", "messages.json");
    const seedRows = JSON.parse(fs.readFileSync(seedPath, "utf8")).map(entry => ({
        ...entry,
        subject: entry.text.split(/\r?\n/, 1)[0].slice(0, 78),
        location: "",
        review: { status: "new", category: "", priority: "", team: "", handoff: "", updates: [] },
    }));
    for (const row of seedRows) {
        const res = recommendResolution(row, seedRows);
        assert(res.hasRecommendation === false, `Seed ${row.id} should have no recommendation when no resolved tickets exist`);
    }
});

console.log(`ALL ${passed} SMART RESOLUTION TESTS PASSED.`);

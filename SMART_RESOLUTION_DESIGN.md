# Smart Resolution Intelligence — Design Document (Campus Helpdesk)

- **Project:** Campus Helpdesk (`Synapse_Kit2`)
- **Branch:** `hackathon-debugging`
- **Status:** Design Specification Only (Not Yet Implemented)
- **Proposed New Module:** `smart-resolution.js`
- **Proposed Test Suite:** `smart-resolution.test.mjs`
- **Constraint Compliance:** Preserves project name (`Campus Helpdesk`), existing UI/CSS/layout, all 9 completed bug fixes (`BUG-01`–`BUG-09`), independent `ripple.js`, `campus-pulse.js`, and `silent-crisis.js` modules, deterministic JavaScript only, zero external AI APIs or dependencies, and strict student/staff privacy.

---

## 1. Purpose & Differentiation

Staff frequently resolve recurring problems (Wi-Fi drops, water-cooler faults, portal errors, ID card printer jams, fee receipt corrections) and record what worked in `review.team`, `review.handoff`, and `review.updates`. Currently, that institutional memory stays buried in old resolved tickets.

**Smart Resolution Intelligence** is the fifth complementary layer in **Campus Helpdesk**, focused on **learning advisory resolution options strictly from documented, resolved historical tickets**:

| Capability | Module | Primary Input Pool | Core Question Answered |
| :--- | :--- | :--- | :--- |
| **Duplicate Detector (`BUG-06`)** | `ai.js` (`findSimilarRequests`) | Same-room/desk ticket pairs | *"Is this ticket a duplicate of another report for the same room/counter?"* |
| **Ripple Effect Detector (6.1)** | `ripple.js` (`detectRippleEffects`) | Unresolved acute tickets (`6h`–`24h`) across 3+ locations | *"Is an upstream fault affecting multiple campus locations right now?"* |
| **Campus Pulse (6.2)** | `campus-pulse.js` (`analyzeCampusPulse`) | Multi-week history (`7d`–`30d`) across zones & categories | *"Which locations and categories are chronic hotspots or rising over time?"* |
| **Silent Crisis Detector (6.3)** | `silent-crisis.js` (`detectSilentCrises`) | Active ticket SLAs, updates, & post-resolution bounce-backs | *"Which serious or stalled complaints are quietly going neglected?"* |
| **Smart Resolution Intelligence (6.4)** | `smart-resolution.js` (`recommendResolution`) | **Historical `resolved` tickets with documented handoffs/updates** | *"How did staff successfully resolve similar issues before, and with what evidence?"* |

### Key Difference from `BUG-06` (Cross-Location Learning)
- `BUG-06` **forbids** matching Room 217 with Room 305 because they are *separate incidents*.
- **Smart Resolution Intelligence** *allows* learning from a resolved Wi-Fi fix in Room 217 when a new ticket arrives for Room 305—assigning higher contextual score to same-room/same-building matches while still leveraging proven fixes for the same issue signature across rooms.

---

## 2. Architecture & Data Flow

### 2.1 Standalone Deterministic Module
`smart-resolution.js` will be a pure, side-effect-free ES module consuming a target ticket and the historical request list from `store.js` (`allRequests(seed)`), reusing `categoryFor` from `rules.js` (read-only):

```text
targetTicket + allRequests(seed) ──▶ smart-resolution.js (Staff-only advisory)
                                       ├── filterResolvedWithEvidence()
                                       ├── computeResolutionSimilarity()
                                       ├── analyzeSuccessPatterns()
                                       ├── computeRecommendationConfidence()
                                       └── recommendResolution()
```

### 2.2 Fields Used from Existing `store.js` Schema
- From `target`: `id`, `subject`, `location`, `text`, `receivedAt`, `review.category`, `review.priority`.
- From historical `candidates` where `review.status === "resolved"`:
  - `id`, `subject`, `location`, `text`, `receivedAt`
  - `review.category`, `review.team`, `review.handoff`, `review.updates[]` (`text`, `at`)
  - Plus remaining `candidates` (used *read-only* to detect whether a resolved ticket was followed by a bounce-back at the same `(location, issueKey)`!).

### 2.3 Privacy Boundary
- Never exposes `sender`, `studentId`, or `updates[].author`.
- Before surfacing sanitized excerpts from `review.handoff` or `review.updates[].text`, scrubs any occurrence of the ticket's `sender` name or `updates[].author` name (replacing matched tokens with `"[student]"` / `"[staff]"`), preventing accidental leakage inside quoted staff notes.

---

## 3. Historical Solution Matching & Contextual Similarity

### 3.1 Candidate Filtering & Hard Exclusions
Only tickets meeting **all** of the following enter the matching pool:
1. `candidate.id !== target.id`
2. `candidate.review?.status === "resolved"`
3. **Documented resolution filter:** At least `review.handoff.trim()` OR one valid `review.updates[].text.trim()` exists. *(Resolved tickets closed silently with empty handoff and zero updates cannot supply evidence and are never used to invent steps.)*
4. **Domain compatibility:** Target and candidate share compatible `(category, issueKey)` (e.g., `wifi_outage` vs `wifi_outage`, `water_supply` vs `water_supply`, `id_card_printer` vs `id_card_printer`). Two complaints in the same room with *different* problems (e.g., Room 217 Wi-Fi vs Room 217 water leak) or broad shared nouns (`id card printer` vs `id card spelling`) are **strictly excluded**.

### 3.2 Deterministic Contextual Similarity Score (`0 – 100`)
For each compatible resolved candidate:
1. **Category & Issue-Signature Alignment (`0 – 40` pts):**
   - Exact `issueKey` match (`wifi_outage`, `water_supply`, `portal_access`, `id_card_printer`, etc.): `+30`
   - Same `category` (`network`, `residence`, `accounts`, `student`, `lab`, `exams`): `+10`
2. **Concept & Keyword Overlap (`0 – 35` pts):**
   - Normalized English + Hinglish domain concepts (`conceptGroups`, e.g., `water`/`paani`, `wifi`, `printer`, `ribbon`, `portal`, `locked`, `cooler`, `fan`) + Jaccard overlap of filtered non-stopword tokens (`length >= 4`).
   - Requires meaningful text/concept agreement (`>= 1` specific shared issue concept and `conceptOverlap + wordOverlap >= threshold`) so coincidental category overlap is rejected.
3. **Location Context Bonus (`0 – 20` pts):**
   - Exact same `locationKey` (e.g., `Neelkanth Hostel Room 217`): `+20`
   - Same `zoneKey` / building (e.g., `Neelkanth Hostel` or `Student Office`): `+12`
   - Different building/location: `+0` (still eligible if `issueKey` + text similarity is strong, e.g., >= `45` from points 1+2!).
4. **Symptom / Context Cue Match (`0 – 5` pts):**
   - Shared symptom state (`slow`, `disconnecting`, `stopped`, `typo`, `not opening`, `ribbon out`).

**Minimum Match Threshold:** Candidates scoring **`< 50`** are discarded (`50` requires exact `issueKey` + same `category` + strong concept/word overlap even across different rooms, or `>= 50` with same-zone/room boost).

---

## 4. Resolution Success Patterns & Post-Resolution Stability

Across the matching resolved tickets (top `5` matches by similarity):
1. **Action Theme Normalization (`extractActionThemes`):**
   Deterministically tags documented staff actions inside `handoff` and `updates[].text` without inventing steps:
   - `network_reset_ap`: `"restart/reset router/AP"`, `"access point"`, `"DHCP"`, `"re-authenticate"`, `"forget network"`
   - `network_auth_config`: `"2FA"`, `"verification phone"`, `"guest pass"`, `"sponsor email"`
   - `water_plumbing_repair`: `"valve"`, `"pipeline"`, `"pump"`, `"cooler compressor/filter"`, `"tap washer"`
   - `electrical_isolation`: `"breaker"`, `"switchboard"`, `"socket"`, `"isolation"`, `"maintenance"`
   - `lab_roster_equipment`: `"batch list"`, `"inventory"`, `"hardware check"`, `"workstation"`
   - `portal_account_fix`: `"unlock account"`, `"reset access"`, `"re-issue receipt"`, `"split instalment"`
   - `student_office_supply`: `"replace ribbon"`, `"reprint"`, `"verify counter slip"`
   - Fallback: preserves the sanitized documented `handoff` / `updates` excerpt verbatim under `documentedEvidence` without synthesizing ungrounded actions.
2. **Post-Resolution Stability Check:**
   - Inspects the full request list to see if another complaint for the *same* `(locationKey, issueKey)` arrived *after* that resolved ticket (`subsequent.receivedMs > candidate.receivedMs`).
   - If **no** follow-up recurrence exists → `postResolutionStable: true` (**proven resolution pattern**).
   - If a recurrence followed → `postResolutionStable: false` (**contested / temporary fix** — penalized in pattern ranking and flagged transparently to staff so they don't repeat an ineffective fix!).
3. **Pattern Aggregation:**
   Groups matching resolved tickets by `(team, actionTheme)` and reports `supportCount`, `stableCount`, `contestedCount`, and `supportingTicketIds`.

---

## 5. Confidence Scoring & Insufficient-Evidence Gate

Every recommendation computes a transparent `confidenceScore` (`0 – 100`) and `confidenceLevel`:

| Factor | Max Points | Rule |
| :--- | :--- | :--- |
| **1. Match Quality** | `0 – 45` | Scaled from top match similarity (`0–30`) and mean similarity across top matches (`0–15`). |
| **2. Evidence Quantity** | `0 – 30` | `1` documented resolved match: `12`; `2` matches: `22`; `3+` matches: `30`. |
| **3. Pattern Consistency** | `0 – 15` | Agreement on receiving `team` and `actionTheme` (`15` when `>= 75%` agree; `8` when partial; `0` when conflicting/single diverse note). |
| **4. Post-Resolution Stability** | `0 – 10` | `10` when all supporting matches remained stable (no bounce-back); `5` if mixed; `0` if contested. |

### Confidence Levels & Safety Gate
- **`High` (`75 – 100`):** Strong similarity, `2+` documented stable resolutions agreeing on team and action.
- **`Moderate` (`50 – 74`):** Solid documented match(es) with clear historical evidence.
- **`Low / Insufficient` (`< 50`):**
  - If `matchedTickets.length === 0`, `documentedCount === 0`, or `confidenceScore < 50`:
  - Returns **`hasRecommendation: false`**, **`recommendation: null`**, **`confidenceLevel: "insufficient"`**, and a clear explanation (e.g., *"No similar resolved tickets with documented resolution steps were found. Proceed with standard manual triage."*).
  - **Never** fabricates fallback instructions when resolved evidence is missing!

---

## 6. Evidence Trail & Separation of Documented vs. Inferred Output

The output object enforces a strict structural boundary between **facts found in historical records** and **inferred recommendations**:

```js
{
    ticketId: "REQ-405",
    hasRecommendation: true,
    confidenceScore: 84,
    confidenceLevel: "high",
    scoreBreakdown: {
        matchQuality: 41,
        evidenceQuantity: 22,
        patternConsistency: 15,
        postResolutionStability: 10
    },
    // 1. VERIFIED HISTORICAL RECORDS (Sanitized excerpts from actual resolved tickets)
    documentedEvidence: [
        {
            ticketId: "M01",
            similarityScore: 92,
            team: "network",
            matchReasons: [
                "Same issue signature (wifi outage)",
                "Same category (Network)",
                "Same zone (Neelkanth Hostel)",
                "Shared details: wifi, down, internet"
            ],
            documentedHandoff: "Network team: Check the reported connectivity issue at Neelkanth hostel, room 217...",
            documentedUpdates: [
                "Reset second-floor AP and cleared DHCP lease; connectivity restored."
            ],
            postResolutionStable: true
        }
    ],
    // 2. RECURRING RESOLUTION PATTERNS
    resolutionPatterns: [
        {
            team: "network",
            actionTheme: "network_reset_ap",
            label: "Reset / inspect floor access point & DHCP lease",
            supportCount: 2,
            stableCount: 2,
            contestedCount: 0,
            ticketIds: ["M01", "M02"]
        }
    ],
    // 3. INFERRED ADVISORY RECOMMENDATION (Clearly separated & unverified)
    inferredRecommendation: {
        suggestedTeam: "network",
        summary: "Based on 2 stable resolved tickets (M01, M02), Network Services previously resolved similar Wi-Fi outages by inspecting/resetting the floor access point and verifying DHCP connectivity.",
        candidateHandoffBasis: "Derived from documented resolutions in M01, M02 — adapt to current location before saving.",
        verified: false,
        advisoryOnly: true
    }
}
```

### Hard Safety Invariants
1. **Read-Only:** Never mutates `target`, `candidates`, `localStorage`, `review.status`, or `review.handoff`.
2. **Never auto-resolves or auto-assigns:** Staff must manually review, edit, and save triage (`BUG-07` rules still apply).
3. **No invention:** Never generates room numbers, hardware components, or root causes not found in `target` or `documentedEvidence`.
4. **Clear labeling:** `verified` is always `false`, `advisoryOnly` is always `true`, and `documentedEvidence` is separated from `inferredRecommendation`.

---

## 7. False-Positive Protections

| Risk | Protection Mechanism |
| :--- | :--- |
| **Unresolved tickets leaking into solutions** | Strictly filters `review.status === "resolved"` before scoring. |
| **Resolved tickets with zero notes inventing fixes** | Requires `handoff.trim()` or `updates[].text.trim()`; empty resolved tickets are ignored and `hasRecommendation: false` is returned. |
| **Different issue in same room (`water` vs `wifi` in 217)** | Hard `issueKey` / domain compatibility check rejects mismatched problem types even in the exact same room. |
| **Superficial keyword overlap (`id card spelling` vs `id card printer`)** | Specific `issueKey` (`id_card_record` vs `id_card_printer`) prevents cross-contamination. |
| **Recommending a fix that previously failed** | Post-resolution stability check detects follow-up bounce-backs, strips stability bonus, and flags `"contested"` patterns. |
| **Weak 1-word matches on vague complaints** | Minimum similarity (`>= 50`) and confidence (`>= 50`) thresholds return `hasRecommendation: false` rather than a noisy guess. |
| **Missing location or partial text** | Safely handled; cross-room matching relies on strong `issueKey` + concept overlap without crashing. |

---

## 8. Realistic Campus Helpdesk Examples

### Example 1 — High-Confidence Cross-Room Wi-Fi Solution
- **Target (`REQ-501`):** *"Wi-Fi disconnects in Neelkanth Hostel Room 305"* (`New`).
- **History:** `M01` (Room 217, `Resolved`, `team: "network"`, `handoff: "...check connectivity..."`, `updates: ["Restarted 2nd-floor AP and renewed DHCP pool; signal stable."]`) and `RES-109` (Room 302, `Resolved`, `updates: ["Reset hostel 3rd-floor AP port."]`), neither followed by recurrence.
- **Output:** `hasRecommendation: true`, `confidenceLevel: "high"`, cites `M01` and `RES-109` under `documentedEvidence`, identifies `network_reset_ap` pattern (`2/2` stable), and proposes routing to `network` (`verified: false`).

### Example 2 — Insufficient Documented Evidence (Safe No-Op)
- **Target (`REQ-502`):** *"Projector cable missing in seminar room"*.
- **History:** 1 old resolved ticket for `"Projector issue"` that was marked `Resolved` with `handoff: ""` and `updates: []`.
- **Output:** `hasRecommendation: false`, `inferredRecommendation: null`, `reason: "Insufficient documented resolution evidence — matching resolved tickets contain no recorded handoff or update notes."`

### Example 3 — Contested Resolution Warning
- **Target (`REQ-503`):** *"Hostel water cooler not cooling on ground floor"*.
- **History:** `RES-201` (same location & `water_cooler`, `updates: ["Restarted cooler switch"]`) followed 2 days later by `REQ-490` (same complaint recurring!).
- **Output:** Flags `RES-201` with `postResolutionStable: false` (`contestedCount: 1`), lowering confidence so staff know merely toggling the switch did not permanently fix it.

### Example 4 — All 40 Seed Messages (`data/messages.json`)
- Because all 40 initial seed messages start with `status: "new"` and `updates: []`, `recommendResolution(target, seed)` cleanly returns `hasRecommendation: false` with `0` fabricated recommendations.

---

## 9. Testing Strategy (For Future `smart-resolution.test.mjs`)

1. **Strong Historical Match:** Matching resolved tickets with `handoff` + `updates` → returns `hasRecommendation: true`, `confidenceLevel: "high"`/`"moderate"`, separated `documentedEvidence` & `inferredRecommendation`, `verified: false`.
2. **Cross-Room Learning vs. Wrong-Domain Rejection:** Room 217 Wi-Fi fix matches Room 305 Wi-Fi (`score >= 50`), while Room 217 water fix does **not** match Room 217 Wi-Fi.
3. **Empty / Undocumented Resolved Tickets:** Resolved tickets lacking `handoff` and `updates` → `hasRecommendation: false` (never invents steps).
4. **Insufficient Evidence / Unrelated Pool:** No matching resolved tickets or weak score `< 50` → `hasRecommendation: false`.
5. **Post-Resolution Stability / Contested Pattern:** Resolved fix followed by recurrence → `postResolutionStable: false` and lower stability score vs. clean resolution.
6. **Immutability / Read-Only Safety:** Deep-equals snapshot confirms `target` and `candidates` are never modified.
7. **Privacy Scrubbing:** Student `sender`, `studentId`, and update `author` names (even when embedded inside update/handoff text) are absent from serialized output.
8. **Empty / Malformed Inputs & Seed Check:** `[]`, `null`, malformed entries, and all 40 `data/messages.json` (`status: "new"`) return `hasRecommendation: false` safely.

---

## 10. Limitations & Possible Future Integration

### Limitations
1. **Depends on Staff Documentation Quality:** Because `store.js` does not enforce resolution notes upon setting `status: "resolved"`, tickets closed silently provide no reusable evidence.
2. **Browser-Local History Scope:** Only sees resolved tickets in the local browser's `localStorage` (plus any resolved seed records).
3. **Deterministic Phrase Extraction:** Action themes rely on deterministic keyword patterns; custom technical actions not matching a theme still surface safely via sanitized `documentedEvidence` verbatim excerpts.

### Possible Future Non-Intrusive Integration
- **Staff-Only Ticket Panel (`view.js`, inside `#ticket`):** When `staff` opens an unresolved ticket and `recommendResolution(request, allRequests)` returns `hasRecommendation: true`, render a compact `[data-section="resolution-hints"]` panel (using existing `.assistant` / `.recommendation` / `.pill` CSS classes in `desk.css`) showing `documentedEvidence` ticket IDs, confidence badge, and an optional `"Copy team & basis to triage"` action—preserving `BUG-07` validation and `BUG-08` draft preservation, with zero changes to the student UI or CSS.

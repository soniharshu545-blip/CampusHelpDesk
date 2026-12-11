# Campus Incident Intelligence — Design Document (Campus Helpdesk)

- **Project:** Campus Helpdesk (`Synapse_Kit2`)
- **Branch:** `hackathon-debugging`
- **Status:** Design Specification Only (Not Yet Implemented)
- **Proposed New Module:** `campus-intelligence.js`
- **Proposed Test Suite:** `campus-intelligence.test.mjs`
- **Constraint Compliance:** Preserves project name (`Campus Helpdesk`), existing UI/CSS/layout, all 9 completed bug fixes (`BUG-01`–`BUG-09`), and all four standalone Phase 6 modules (`ripple.js`, `campus-pulse.js`, `silent-crisis.js`, `smart-resolution.js`) completely unmodified. Deterministic JavaScript only, zero external AI APIs or dependencies, and strict student/staff privacy.

---

## 1. Purpose & Role in Campus Helpdesk

The four Phase 6 modules each inspect Campus Helpdesk data through a specialized lens:
1. **Ripple Effect Detector (`ripple.js`):** Acute cross-location outages across `3+` locations.
2. **Campus Pulse (`campus-pulse.js`):** Multi-day/week recurring problems, spatial hotspots, category trends, and rising issues.
3. **Silent Crisis Detector (`silent-crisis.js`):** Individual ticket SLA neglect, stagnation, unresolved emergencies, and post-resolution bounce-backs.
4. **Smart Resolution Intelligence (`smart-resolution.js`):** Documented historical fixes, action patterns, and post-resolution stability from prior `resolved` tickets.

Without a correlation layer, staff viewing these outputs separately could see **fragmented alerts** for the same underlying campus issue (e.g., a Ripple outage, a Hotspot entry, 3 Silent Crisis duplicate warnings, and a Smart Resolution hint all talking about the same Wi-Fi failure in Neelkanth Hostel) or **double-count** the exact same tickets across modules.

**Campus Incident Intelligence** (`campus-intelligence.js`) correlates findings across all four modules into unified, deduplicated, conflict-checked, explainable **Incident Intelligence Briefs** for staff—without ever confirming an unverified root cause or mutating any ticket.

---

## 2. Architecture & Data Flow

```text
allRequests(seed) ──┬──▶ ripple.js           (detectRippleEffects)       ──┐
                    ├──▶ campus-pulse.js     (analyzeCampusPulse)        ──┤
                    ├──▶ silent-crisis.js    (detectSilentCrises)        ──┼──▶ campus-intelligence.js (NEW)
                    └──▶ smart-resolution.js (recommendResolution / top) ──┘      ├── normalizeModuleSignals()
                                                                                  ├── correlateIncidentGroups()
                                                                                  ├── suppressDuplicatesAndConflicts()
                                                                                  ├── scoreIncidentPriority()
                                                                                  ├── computeCombinedConfidence()
                                                                                  └── buildStaffAdvisory()
```

### Dual Input Mode (Testable & Composable)
`analyzeCampusIntelligence(requests, options = {})` supports:
1. **End-to-end mode:** Pass `requests` (and optional `{ now, referenceDate, windowDays }`) and `campus-intelligence.js` calls the four standalone modules cleanly (evaluating `recommendResolution` lazily on the primary representative unresolved ticket of each candidate group to avoid redundant $O(N^2)$ work).
2. **Pre-computed / injected mode:** Pass pre-computed `{ rippleIncidents, campusPulse, silentCrises, resolutionHints }` via `options.moduleOutputs` so deterministic correlation, conflict handling, and double-counting suppression can also be unit-tested in isolation.

---

## 3. Input / Output Contracts of the Four Modules

### 3.1 `ripple.js` → `detectRippleEffects(requests, options)`
- **Input:** Array of normalized request objects (`{ id, subject, location, text, sender, studentId, receivedAt, review }`).
- **Output (`RippleIncident[]`):**
  ```js
  {
      incidentId, symptomKey, symptomLabel, category,
      scope,         // "multi-zone" | "building-wide" | "centralized"
      confidence,    // "high" | "moderate"
      affectedCount, estimatedAffectedStudents,
      distinctLocations, zones,
      timeSpan: { start, end, spanMinutes, sharedClockCues },
      ticketIds, explanation, hypothesis, recommendedCheck,
      verified: false
  }
  ```

### 3.2 `campus-pulse.js` → `analyzeCampusPulse(requests, options)`
- **Input:** Array of normalized request objects + `{ referenceDate, windowDays, episodeGapMs }`.
- **Output:**
  - `dataQuality`: `{ totalRequests, validTimestampCount, missingTimestampCount, locatedCount, missingLocationCount, spanDays, sufficientForRecurrence, sufficientForTrends, sufficientForHotspots, warnings }`
  - `recurringProblems[]`: `{ location, zone, category, subDomain, issueKey, episodeCount, rawTicketCount, distinctDays, resolvedCount, unresolvedCount, spanDays, confidence ("high"|"moderate"|"low"), ticketIds, explanation }`
  - `hotspots[]`: `{ level ("zone"|"floor"|"location"), locationKey, locationLabel, episodeCount, rawTicketCount, sharePercent, relativeFactor, confidence, topCategories, topSubDomains, resolvedCount, unresolvedCount, ticketIds, explanation }`
  - `risingIssues[]`: `{ kind ("category"|"subDomain"|"location"), key, label, baselineCount, recentCount, delta, growthRatio, recentDistinctDays, windowDays, ticketIds, explanation }`
  - `maintenanceSuggestions[]`: `{ source, target, subDomain, category, confidence, suggestion, evidence, verified: false }`

### 3.3 `silent-crisis.js` → `detectSilentCrises(requests, options)`
- **Input:** Array of normalized request objects + `{ now }`.
- **Output:**
  - `dataQuality`: `{ totalRequests, activeRequests, resolvedRequests, missingTimestampCount, consolidatedDuplicates, referenceTime, warnings }`
  - `alerts[]`: `{ ticketId, category, effectivePriority, status, location, ageHours, hoursSinceLastUpdate, updateCount, neglectScore (0-100), riskLevel ("critical"|"high"|"moderate"|"low"), alertTypes, scoreBreakdown, relatedTicketIds, priorResolvedTicketIds, reasons, recommendedAction, verified: false }`

### 3.4 `smart-resolution.js` → `recommendResolution(target, candidates)`
- **Input:** Target ticket object + full candidate history array.
- **Output:**
  ```js
  {
      ticketId, hasRecommendation, confidenceScore (0-100),
      confidenceLevel, // "high" | "moderate" | "insufficient"
      scoreBreakdown,
      documentedEvidence: [{ ticketId, similarityScore, team, matchReasons, documentedHandoff, documentedUpdates, postResolutionStable }],
      resolutionPatterns: [{ team, teamLabel, actionTheme, label, supportCount, stableCount, contestedCount, ticketIds }],
      inferredRecommendation: { suggestedTeam, summary, candidateHandoffBasis, verified: false, advisoryOnly: true } | null,
      reason
  }
  ```

---

## 4. Incident Grouping Algorithm & Conflict Handling

### Step 1: Signal Normalization (`normalizeModuleSignals`)
Each module finding is wrapped into a common internal `Signal` structure:
- `sourceModule`: `"ripple"` | `"campus_pulse"` | `"silent_crisis"` | `"smart_resolution"`
- `signalType`: `"ripple_incident"` | `"pulse_recurring"` | `"pulse_hotspot"` | `"pulse_rising"` | `"crisis_alert"` | `"resolution_hint"`
- `category`: normalized category (`network`, `residence`, `accounts`, `student`, `lab`, `exams`, `other`)
- `subDomain`: normalized operational domain (`wifi_network`, `water`, `electricity`, `hostel_mess`, `labs_equipment`, `portal_accounts`, `academics_exams`, `student_services`)
- `activeTicketIds`: `Set` of currently involved active/cluster ticket IDs (`ticketId` + `relatedTicketIds` for Silent Crisis; `ticketIds` for Ripple/Pulse; `targetTicketId` for Smart Resolution).
- `historicalTicketIds`: `Set` kept **strictly separate** (`priorResolvedTicketIds` + `documentedEvidence[].ticketId`) so resolved history never inflates active ticket counts.
- `locations` / `zones`: normalized location and building labels.
- `originalConfidence`: preserved verbatim (`confidence`, `confidenceLevel`, `riskLevel`, `neglectScore`, `confidenceScore`).

### Step 2: Grouping & Compatibility Rules (`correlateIncidentGroups`)
Two active signals $S_1$ and $S_2$ merge into the same correlated incident group if and only if **all** compatibility checks pass:
1. **Domain / Sub-Domain Compatibility (Conflict Guard):**
   - If both signals have specific `subDomain`s (`!== "other"`), they **must match** (or belong to directly compatible pairs, e.g., `electricity` + `labs_equipment` when both reference the same lab electrical fault).
   - *Prevents false merging:* A `Neelkanth Hostel` `water` signal and a `Neelkanth Hostel` `wifi_network` signal NEVER merge even if both touch a `Neelkanth Hostel` zone hotspot!
2. **Location / Scope Compatibility (Conflict Guard):**
   - If neither signal is a multi-zone `ripple` or centralized `portal_outage` and both specify distinct numbered rooms (e.g., `Room 217` vs `Room 305`), they **do not merge** unless linked by an active `ripple` signal covering both rooms!
   - *Zone-level hotspot splitting:* If a `Campus Pulse` zone hotspot (e.g., `Neelkanth Hostel`) covers multiple sub-domains (`wifi_network` + `water`), it attaches as supporting spatial context only to groups matching its `topSubDomains`, without merging `wifi_network` and `water` into one incident!
3. **Link Criteria (at least one must hold):**
   - **Shared Active Ticket:** `intersect(S1.activeTicketIds, S2.activeTicketIds).length > 0` (with domain compatibility verified), **OR**
   - **Same Location & Same Sub-Domain:** Both share `(locationKey, subDomain)` (e.g., `Silent Crisis` at `Room 217` + `Campus Pulse` recurring at `Room 217`), **OR**
   - **Covered by Active Ripple:** A `ripple` incident for `(subDomain)` includes `S2`'s `location`/`zone` and `activeTicketIds`.

### Step 3: Attaching `Smart Resolution` Hints
- For each correlated group, select the top active representative ticket (highest neglect/severity or earliest open ticket) and evaluate `recommendResolution(repTicket, allRequests)` (or use pre-supplied `resolutionHints`).
- If `hasRecommendation === true`, attach under `resolutionGuidance` for that matching `(category, subDomain)` group—never creating a standalone incident without an active problem signal and never merging historical resolved IDs into `activeTicketIds`.

---

## 5. Duplicate Suppression (Zero Double-Counting)

To prevent the same ticket or incident from inflating severity or count:
1. **Union of Active Tickets (`Set`):** `activeTicketIds = union(signal.activeTicketIds)` ensures `M01` appearing in Ripple + Pulse Recurring + Pulse Hotspot + Silent Crisis is counted **once** (`1`), not `4`.
2. **Union of Historical Tickets (`Set`):** `historicalTicketIds = union(priorResolvedTicketIds, documentedEvidenceIds)` stays completely separate from active counts.
3. **Union of Locations & Zones (`Set`):** `distinctLocations` and `zones` deduplicate identical room labels across modules (preserving generic `"Hostel Room 217"` ≡ `"Neelkanth Hostel Room 217"`).
4. **Module-Level Dedup Inside Evidence Quality:** Corroboration counts **distinct contributing modules** (`1` to `4`), not total signal rows emitted by the same module (e.g., 2 Pulse findings—recurring + hotspot—still count as `1` contributing module `"campus_pulse"` for corroboration!).

---

## 6. Incident Priority Score & Combined Confidence Formulas

### 6.1 Incident Priority Score (`0 – 100`)
Computed transparently per correlated group (`priorityBreakdown`):

| Factor | Max Points | Deterministic Rule |
| :--- | :--- | :--- |
| **1. Max Severity** | `30` | Critical emergency (`isEmergencyHazard` / `mess_illness` / `power_electrical` / Silent Crisis `critical`): `30`; `high` priority: `24`; `medium`: `14`; `low`: `6`. |
| **2. Spatial Spread** | `20` | Multi-zone `ripple` (`>= 3` zones: `20`, `2` zones: `16`); building-wide `ripple` / `zone` hotspot (`14`); floor/room hotspot or single room (`8`); unlocated/centralized (`5`). |
| **3. Unresolved Pressure & Neglect** | `25` | `Math.min(12, unresolvedActiveCount * 3)` + `Math.round(maxNeglectScore * 0.13)` (using max `Silent Crisis` `neglectScore` in the group). |
| **4. Recurrence & Trend Persistence** | `15` | Post-resolution bounce-back (`+10` max) or `Campus Pulse` recurrence (`high`: `15`, `moderate`: `10`, `low`: `5`) or `rising` trend (`+8`), capped at `15`. |
| **5. Multi-Module Evidence Quality** | `10` | Distinct active evidence modules (`1` module: `3`, `2`: `6`, `3+`: `10`). |

- **Priority Levels:** `Critical` (`75 – 100`), `High` (`55 – 74`), `Moderate` (`35 – 54`), `Low` (`0 – 34`).

### 6.2 Preserved Module Confidences & Combined Confidence (`0 – 100`)
- **Preservation:** `moduleConfidences` records each contributing module's exact native output (`ripple.confidence`, `campusPulse.confidence`, `silentCrisis.neglectScore`/`riskLevel`, `smartResolution.confidenceScore`/`confidenceLevel`).
- **Combined Confidence (`confidenceBreakdown`):**
  1. **Base Module Confidence (`0 – 55`):** Weighted average of normalized module confidence scores (`high`/`critical` → `1.0`, `moderate` → `0.7`, `low`/`early` → `0.4`, numeric scores `/ 100`) scaled to `55`.
  2. **Cross-Module Corroboration (`0 – 25`):** `1` contributing module: `5`; `2` distinct modules: `15`; `3+` distinct modules: `25`.
  3. **Data Completeness & Stability (`0 – 20`):** Starts at `20`; subtracts `-5` if `Campus Pulse` flags `missingTimestampCount > 0` or `missingLocationCount > 0`, `-5` if `dataQuality.sufficientForTrends === false` on trend-dependent findings, and `-5` if `Smart Resolution` reports contested post-resolution recurrence.
- **Combined Confidence Levels:** `high` (`>= 75`), `moderate` (`50 – 74`), `low` (`< 50`).

### 6.3 Insufficient-Evidence Result
If **no** active findings exist across `ripple`, `campus_pulse`, and `silent_crisis` (or all signals are `low`-confidence noise below minimum threshold with zero active crises), `analyzeCampusIntelligence` returns:
```js
{
    status: "insufficient-evidence",
    incidents: [],
    summary: {
        correlatedIncidentCount: 0,
        uniqueActiveTicketCount: 0,
        contributingModules: [],
    },
    dataQuality: { ... },
    reason: "Insufficient corroborating module findings to identify a correlated campus incident."
}
```

---

## 7. Explainable Staff Output & Non-Assertive Recommendations

```js
{
    status: "correlated-incidents-detected",
    summary: {
        correlatedIncidentCount: 1,
        uniqueActiveTicketCount: 4,
        contributingModules: ["ripple", "campus_pulse", "silent_crisis", "smart_resolution"]
    },
    incidents: [
        {
            incidentId: "INTEL-WIFI_NETWORK-1",
            title: "Correlated Wi-Fi & Network incident across Neelkanth Hostel, Library, Computer Lab",
            category: "network",
            subDomain: "wifi_network",
            priorityScore: 81,
            priorityLevel: "critical",
            priorityBreakdown: { severity: 30, spatialSpread: 20, unresolvedNeglect: 16, recurrencePersistence: 5, evidenceQuality: 10 },
            combinedConfidenceScore: 88,
            combinedConfidenceLevel: "high",
            confidenceExplanation: "Supported by 4 independent modules (ripple, campus_pulse, silent_crisis, smart_resolution) with consistent network outage evidence.",
            moduleConfidences: {
                ripple: { confidence: "high" },
                campusPulse: { confidence: "moderate" },
                silentCrisis: { maxNeglectScore: 68, riskLevel: "high" },
                smartResolution: { confidenceScore: 84, confidenceLevel: "high" }
            },
            activeTicketIds: ["REQ-101", "REQ-102", "REQ-103", "REQ-104"],
            historicalTicketIds: ["M01", "RES-109"],
            distinctLocations: ["Neelkanth Hostel Room 217", "Hostel Room 305", "Library", "Computer Lab"],
            zones: ["Neelkanth Hostel", "Library", "Computer Lab"],
            evidenceTrail: [
                { module: "ripple", findingType: "multi-zone", confidence: "high", ticketIds: ["REQ-101", "REQ-102", "REQ-103", "REQ-104"], summary: "..." },
                { module: "silent_crisis", findingType: "unresolved_crisis", confidence: "high (score 68)", ticketIds: ["REQ-101"], summary: "..." },
                { module: "smart_resolution", findingType: "resolution_guidance", confidence: "high (84)", ticketIds: ["M01", "RES-109"], summary: "..." }
            ],
            recommendations: [
                "Inspect shared campus network controller/ISP uplink (Ripple Effect hypothesis — unverified).",
                "Escalate stalled ticket REQ-101 to Network Services and update affected students (Silent Crisis alert).",
                "Review documented past AP/DHCP resolution steps from M01, RES-109 before dispatching room visits (Smart Resolution advisory)."
            ],
            verified: false,
            advisoryOnly: true
        }
    ],
    dataQuality: { ... }
}
```

---

## 8. Realistic Campus Helpdesk Examples

### Example 1 — Multi-Module Convergent Network Incident
- **Signals:** `Ripple` flags `Room 217`, `Room 305`, `Library`, `Computer Lab` (`high` confidence); `Silent Crisis` flags `REQ-101` as high-neglect (`score: 68`); `Smart Resolution` finds `M01` & `RES-109` (`confidence: 84`).
- **Correlation:** Grouped into `1` incident (`activeTicketIds: 4` deduplicated, `historicalTicketIds: ["M01", "RES-109"]` separated), `priorityLevel: "critical"`, `combinedConfidenceLevel: "high"`, `verified: false`.

### Example 2 — Conflict Guard: Same Hostel, Different Problems (`Wi-Fi` vs. `Water`)
- **Signals:** `Neelkanth Hostel` has a `Campus Pulse` water hotspot (`W1`–`W4`, `water`) AND a `Silent Crisis` Wi-Fi alert (`N1`, `wifi_network`).
- **Correlation:** Kept strictly as **2 separate incidents** (`water` vs `wifi_network`), never merged despite sharing `"Neelkanth Hostel"`.

### Example 3 — Seed Dataset (`data/messages.json`, 40 Messages)
- **Module results:** `Ripple` = `0`, `Campus Pulse` = `0` recurring/rising (short 5h span), `Silent Crisis` = `M05` (critical lab fire alarm), `M17` (high mess vomiting), `M27` (high lab electrical smoke), `Smart Resolution` = `0` (all `status: "new"`).
- **Correlation:** Produces `3` distinct single-module critical/high Silent Crisis incidents (`M05` Lab C204 `fire_hazard`, `M17` Mess `medical_illness`, `M27` Lab C207 `electrical_hazard`), properly separated by location and sub-domain, with `0` phantom merges or double-counting.

### Example 4 — Insufficient Evidence (Clean Empty Queue or 2 Fresh Low Tickets)
- All 4 modules return empty/low results → `campus-intelligence.js` returns `status: "insufficient-evidence"`, `incidents: []`.

---

## 9. Privacy, Safety & Performance Considerations

### Privacy & Safety Protections
- **Zero PII:** `sender`, `studentId`, `updates[].author`, and raw personal complaint prose are never copied into correlated incidents (inheriting privacy guarantees from all four modules + running a defensive sanitization pass on any custom strings).
- **Non-Assertive & Read-Only:** Every incident carries `verified: false` and `advisoryOnly: true`; never asserts confirmed root cause, never auto-assigns or resolves tickets, and never mutates input arrays/objects.

### Performance Considerations
- Runs `detectRippleEffects`, `analyzeCampusPulse`, and `detectSilentCrises` once each (`O(N log N)` for sorting by timestamp), rather than per-ticket.
- Calls `recommendResolution` lazily at most once per correlated incident group (on the top representative active ticket), keeping worst-case complexity linear in the number of correlated groups rather than $O(N^2)$ over all tickets.
- For typical Campus Helpdesk queues (`40`–`500` tickets), execution completes in a few milliseconds on the client main thread.

---

## 10. Independent Testing Strategy (For Future `campus-intelligence.test.mjs`)

1. **Multi-Module Convergence:** Combine Ripple + Pulse + Silent Crisis + Smart Resolution on a shared network outage → merges into `1` incident, preserves all 4 module confidences, deduplicates `activeTicketIds`, keeps `historicalTicketIds` separate.
2. **Duplicate Suppression:** Verify overlapping ticket IDs across 3–4 modules are counted exactly once (`uniqueActiveTicketCount`).
3. **Conflict Guards:** Verify same-building different-domain findings (`water` vs `wifi` in Neelkanth Hostel) and different-room non-ripple findings (`Room 217` vs `Room 305` water vs key) stay separate.
4. **Priority & Confidence Formulas:** Assert `priorityScore` (`0–100`), `priorityBreakdown` sum, `combinedConfidenceScore`, `verified: false`, and `advisoryOnly: true`.
5. **Insufficient Evidence & Malformed Inputs:** Empty `[]`, `null`, `undefined`, fresh `low` tickets → returns `status: "insufficient-evidence"`, `incidents: []`.
6. **Privacy & Immutability:** Verify zero student names, `studentId`s, or staff `author` names appear in serialized output and inputs remain unmutated.
7. **Seed Dataset (`data/messages.json`):** Run end-to-end on all 40 seed messages and verify `M05`, `M17`, `M27` surface as distinct, unmerged crisis items with zero false merges.

---

## 11. Limitations & Future Integration Proposal

### Limitations
1. **Browser-Local Data Horizon:** Inherits `localStorage` single-browser boundaries until backed by a shared campus server.
2. **No Automatic Telemetry Ground Truth:** Correlated hypotheses still require human verification (AP/valve/server checks).
3. **Rule-Based Semantic Linking:** Cross-module correlation relies on normalized `subDomain` and `locationKey` extractors; unlocated or ambiguously phrased complaints remain unmerged to avoid false correlations.

### Future Non-Intrusive Integration Proposal (Not Implemented)
When approved in a future integration phase—without redesigning `index.html` or `desk.css`:
- **Staff-Only Intelligence Summary (`view.js` / `desk.js`):** Render a single collapsible `<details class="assistant">` panel at the top of `#main` (visible only when `isStaff()` is true and `status === "correlated-incidents-detected"`), listing correlated incident cards with `priorityLevel`, `combinedConfidenceLevel`, clickable ticket ID `.pill`s, `evidenceTrail`, and advisory `recommendations`.
- **Ticket-Level Link:** When staff views a ticket belonging to a correlated incident, display a compact `[data-section="intelligence"]` badge linking to the correlated brief inside `syncTicketInPlace()` without disturbing unsaved forms (`BUG-08`) or student views (`!staff`).

# Campus Pulse — Recurring Problem & Hotspot Intelligence Design Document

- **Project:** Campus Helpdesk (`Synapse_Kit2`)
- **Branch:** `hackathon-debugging`
- **Status:** Design Specification Only (Not Yet Implemented)
- **Proposed New Module:** `campus-pulse.js`
- **Proposed Test Suite:** `campus-pulse.test.mjs`
- **Constraint Compliance:** Preserves project name (`Campus Helpdesk`), existing UI/CSS/layout, all 9 completed bug fixes (`BUG-01`–`BUG-09`), independent `ripple.js` / `ripple.test.mjs`, deterministic JavaScript only, zero external AI APIs or dependencies, and strict student privacy.

---

## 1. Purpose & Motivation

Campus Helpdesk needs three complementary levels of operational intelligence, each answering a fundamentally different question:

| Capability | Module | Primary Time Horizon | Spatial Scope | Ticket Statuses Analyzed | Core Question Answered |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Duplicate Incident Detector (`BUG-06`)** | `ai.js` (`findSimilarRequests`) | Same incident / ~24h | **Same** room, desk, or specific area | All (shows resolved status) | *"Are two tickets reporting the exact same localized incident right now?"* |
| **Ripple Effect Detector (Phase 6.1)** | `ripple.js` (`detectRippleEffects`) | Short acute burst (`6h`–`24h`) | **Multiple distinct** locations / zones | **Unresolved only** | *"Is one ongoing upstream fault hitting multiple campus locations simultaneously?"* |
| **Campus Pulse (Phase 6.2)** | `campus-pulse.js` (`analyzeCampusPulse`) | **Longer-term** (`days` to `weeks`, e.g., `7d`–`30d`) | **Single chronic locations**, zones/floors, and campus-wide categories | **Both resolved and unresolved** | *"Which problems, locations, and categories keep recurring, concentrating, or rising over time?"* |

### Why Campus Pulse Must Include Resolved Tickets
If Room 217 Wi-Fi drops 4 separate times across 3 weeks and staff resolve each individual ticket, `ripple.js` sees zero active outages (`status === "resolved"` excluded) and `BUG-06` only pairs adjacent tickets. **Campus Pulse** inspects the full history—resolved and unresolved—to detect chronic repeat failures, spatial hotspots, and rising category volumes so staff can schedule **preventive maintenance** rather than repeatedly patching symptoms.

---

## 2. Architecture & Data Flow

### 2.1 Standalone Module Placement
`campus-pulse.js` will be a pure, deterministic, zero-side-effect ES module alongside `rules.js`, `ai.js`, and `ripple.js`:

```text
data/messages.json + localStorage ──▶ store.js (allRequests)
                                           │
                                           ▼
                                  campus-pulse.js (NEW, Staff-only analytics)
                                    ├── normalizePulseRecords()
                                    ├── detectRecurringProblems()
                                    ├── detectHotspots()
                                    ├── analyzeCategoryTrends()
                                    ├── detectRisingIssues()
                                    └── buildMaintenanceSuggestions()
```

### 2.2 Reusing Existing Campus Helpdesk Logic Conceptually
- Reuses `categoryFor(text)` from `rules.js` as the base category classifier (respecting `BUG-03` normalization and `BUG-05` routing keywords) when `request.review?.category` is unset.
- Also computes a finer operational **sub-domain** (`water`, `electricity`, `wifi_network`, `hostel_fixtures`, `mess_food`, `labs_equipment`, `portal_accounts`, `academics_exams`, `student_services`) so utilities like **water** and **electricity** are tracked individually rather than hidden inside the shared `residence` (`Hostel & Mess`) category.
- Reuses hierarchical location parsing concepts (`zone`, `floor`, `room`/`lab`/`desk` tokens) and internal reporter deduplication (`studentId || normalizedSender`) without duplicating or altering `ripple.js` or `ai.js`.

### 2.3 Privacy Boundary
- **Strict Non-Exposure Rule:** `campus-pulse.js` output objects contain **zero** student names (`sender`), **zero** `studentId` values, and **zero** raw personal free-text excerpts that might embed names/phone numbers.
- Output includes only aggregated counts (`ticketCount`, `episodeCount`, `distinctDays`, `estimatedUniqueReporters`), normalized locations/zones, categories/sub-domains, date ranges, ticket IDs (`M01`, `REQ-...`), quantitative comparisons, and evidence-backed investigative recommendations.
- Intended exclusively for **Staff** (`actor.role === "Staff"`).

---

## 3. Data Preparation, Missing Fields & Small-Dataset Handling

### 3.1 Record Normalization (`normalizePulseRecords(requests, options)`)
Each input request is validated safely without throwing on malformed inputs (`null`, missing fields, non-array input):
- **Timestamps:**
  - Parse `receivedAt` (`Date.parse(request.receivedAt)`).
  - If invalid or missing: increment `dataQuality.missingTimestampCount`, mark `hasValidTime: false`. Such records are **excluded** from time-window trend/rising calculations and multi-day recurrence spans (never placed at epoch `1970` or fabricated as `Date.now()`), while still counted transparently in overall static totals if needed.
- **Reference Anchor Time (`referenceMs`):**
  - Uses explicit `options.referenceDate` if provided, otherwise defaults to the **latest valid `receivedAt`** in the dataset (`max(validTimestamps)`).
  - *Why:* Anchoring windows (`recentWindow` vs. `baselineWindow`) to the dataset's latest timestamp allows deterministic evaluation of both live browser data and historical fixtures (such as 2027 seed timestamps) without clock drift causing flaky results.
- **Locations:**
  - Extract `{ zoneKey, zoneLabel, floorKey, floorLabel, locationKey, locationLabel }` from `[location, text, subject]`.
  - If no location is found: mark `hasLocation: false` and increment `dataQuality.missingLocationCount`. Missing-location complaints **never** enter spatial hotspot rankings and **never** create a fake `"Unknown"` hotspot.
- **Episode Deduplication (`episodeId`):**
  - Multiple reports for the same `(locationKey, issueKey)` occurring within an **episode cooldown** (default: **`12 hours`**) or on the same burst event collapse into **1 distinct incident episode** (`episodeCount`), while preserving `rawTicketCount`.
  - *Why:* Prevents 4 students filing duplicate tickets on the same morning (`M01`–`M03`) from looking like 4 separate chronic breakdowns over weeks.

### 3.2 Small-Dataset & Coverage Guardrails (`dataQuality`)
Every `analyzeCampusPulse()` response includes a `dataQuality` metadata block:
```js
dataQuality: {
    totalRequests: 40,
    validTimestampCount: 40,
    missingTimestampCount: 0,
    locatedCount: 25,
    missingLocationCount: 15,
    spanDays: 0.21,           // (maxMs - minMs) / 86400000
    sufficientForRecurrence: false, // requires spanDays >= 2
    sufficientForTrends: false,     // requires validTimestampCount >= 8 && spanDays >= 4
    sufficientForHotspots: true,    // requires locatedCount >= 6 && distinctLocations >= 2
    warnings: [
        "Complaint history spans less than 2 days; multi-day recurring issues and trend shifts are suppressed."
    ]
}
```
When history is too short (`spanDays < 2` for recurrence, `spanDays < 4` or `< 8` valid records for trends) or too sparse (`locatedCount < 6`), Campus Pulse **suppresses** trend/recurrence claims instead of presenting weak noise as an actionable trend.

---

## 4. Core Detection Algorithms, Windows & Thresholds

### 4.1 Recurring Problem Detection (`detectRecurringProblems`)
- **Purpose:** Identify the *same underlying issue* happening repeatedly at the *same location* (room, floor, lab, counter) or *same service* over days or weeks.
- **Grouping Key:** `(locationKey, subDomainIssueKey)` for location-bound issues (e.g., `neelkanth_hostel:room_217 + wifi_outage`, `lab_c207 + electrical_hazard`, `student_office:desk_2 + id_card_printer`), or `(zoneKey, subDomainIssueKey)` for building/zone-level recurring utility issues.
- **Episode Clustering:** Sort group timestamps ascending; start a new **episode** whenever the gap from the previous episode exceeds `episodeGapMs` (**`12 hours`** default) OR an intervening ticket was marked `resolved`.
- **Qualifying Thresholds:**
  - `distinctDays >= 2` (complaints appear on at least 2 different calendar days) **AND**
  - `episodeCount >= 3` (or `episodeCount >= 2` spanning `>= 3 days` flagged at `"low"` / `"emerging"` confidence) **AND**
  - `spanDays >= 2` (total span between first and latest episode is at least 48 hours, preventing midnight-straddling same-night bursts like `23:55` + `00:05` from counting as multi-day recurrence!).
- **Confidence Classification:**
  - `"high"`: `episodeCount >= 4` and `distinctDays >= 3` (spanning `>= 3` days).
  - `"moderate"`: `episodeCount >= 3` and `distinctDays >= 2` (spanning `>= 2` days).
  - `"low"`: `episodeCount === 2` spanning `>= 3` days (clearly labeled `"early recurring signal — monitor"`).
- **Output per finding:** `{ location, zone, category, subDomain, episodeCount, rawTicketCount, distinctDays, resolvedCount, unresolvedCount, firstSeen, lastSeen, spanDays, ticketIds, confidence, explanation }`.

### 4.2 Campus Hotspot Analysis (`detectHotspots`)
- **Purpose:** Identify buildings, hostels, floors, labs, or desks generating an unusually high share of distinct complaint episodes over the analysis window (default: **`30 days`**).
- **Spatial Levels Evaluated Separately:**
  1. **Zone / Building level** (e.g., `Neelkanth Hostel`, `Academic Labs`, `Student Office`)
  2. **Floor / Sub-zone level** (e.g., `Neelkanth Hostel 2nd Floor`)
  3. **Specific Room / Lab / Desk level** (e.g., `Room 217`, `Lab C207`, `Desk 2`)
- **Scoring & Outlier Metric (Episode-Weighted, Not Duplicate-Inflated):**
  - Uses **`episodeCount`** (after collapsing same-day/12h duplicate floods of the same issue) rather than raw ticket count alone so 1 morning's 5 duplicate Wi-Fi reports in Room 217 count as `1` episode, while 4 distinct episodes (or 3 distinct issue types like Wi-Fi + water + electrical) make a true hotspot!
  - Computes `sharePercent = Math.round((zoneEpisodes / totalLocatedEpisodes) * 100)` and `relativeFactor = zoneEpisodes / medianPeerEpisodes`.
- **Qualifying Thresholds:**
  - Dataset minimum: `locatedCount >= 6` and at least `2` distinct peer locations at that spatial level (`peers.length >= 2`).
  - Zone hotspot: `episodeCount >= 4` AND (`sharePercent >= 30%` OR `relativeFactor >= 1.8`).
  - Specific room/floor/lab hotspot: `episodeCount >= 3` AND (`distinctIssues >= 2` OR `distinctDays >= 2` OR `relativeFactor >= 2.0`).
- **Output per hotspot:** `{ level ("zone" | "floor" | "location"), locationLabel, episodeCount, rawTicketCount, sharePercent, relativeFactor, topCategories, topSubDomains, unresolvedCount, resolvedCount, ticketIds, explanation }`.

### 4.3 Category & Operational Sub-Domain Trends (`analyzeCategoryTrends`)
- **Purpose:** Track complaint volume and direction across both:
  - **Core Campus Helpdesk categories (`rules.js`):** `network`, `residence`, `accounts`, `student`, `lab`, `exams`, `other`.
  - **Operational sub-domains:** `wifi_network`, `water`, `electricity`, `hostel_mess`, `academics_exams`, `labs_equipment`, `portal_accounts`, `student_services`.
- **Comparison Windows (Configurable, Default `windowDays = 7`):**
  - **Current Window (`recent`):** `(referenceMs - windowMs, referenceMs]`
  - **Previous Window (`baseline`):** `(referenceMs - 2 * windowMs, referenceMs - windowMs]`
  - *(Also supports `14d` or `30d` windows via `options.windowDays`; requires `dataQuality.spanDays >= windowDays + 1` or at least baseline + recent coverage before claiming directional trends!)*
- **Metrics Reported:**
  - `recentCount`, `baselineCount`, `delta` (`recentCount - baselineCount`), `shareOfRecentPercent`, `growthRatio` (`recentCount / Math.max(baselineCount, 1)`), `direction` (`"rising"`, `"declining"`, `"stable"`, `"insufficient-data"`), and `ticketIds` in the recent window.

### 4.4 Rising Issue Detection (`detectRisingIssues`)
- **Purpose:** Highlight categories, sub-domains, or locations whose complaint frequency is meaningfully increasing.
- **Anti-Noise Thresholds (Small-Number Protection):**
  A category, sub-domain, or location is flagged as **rising** ONLY when **all** of the following hold:
  1. `dataQuality.sufficientForTrends === true` (valid span covers both baseline and recent periods, `validTimestampCount >= 8`).
  2. `recentEpisodeCount >= 3` (at least 3 distinct complaint episodes in the recent window; going `0 → 1` or `1 → 2` never triggers an alarm).
  3. `delta >= 2` (`recentEpisodeCount - baselineEpisodeCount >= 2`).
  4. `growthRatio >= 1.5` (at least a `+50%` increase over baseline, using `Math.max(baselineEpisodeCount, 1)`).
  5. Spread across `>= 2` distinct days (`recentDistinctDays >= 2`) so a single-day duplicate spike is handled by `BUG-06` / `ripple.js` rather than labeled a multi-week rising trend.
- **Transparent Reporting:** Reports exact `"from N episodes in prior 7d to M episodes in recent 7d (+delta)"` rather than misleading `"Infinity%"` or `"+200%"` from tiny baselines.

### 4.5 Preventive Maintenance Suggestions (`buildMaintenanceSuggestions`)
Every qualifying recurring problem, hotspot, or rising issue produces an **evidence-based, non-assertive** suggestion tailored to the team and domain:
- **Network recurrence (`wifi_network` in Room/Floor):** *"Evidence shows `<N>` separate connectivity episodes across `<D>` days at `<Location>`. Consider inspecting the local access point, PoE switch port, and cabling during a scheduled check."*
- **Water recurrence (`water` in Hostel/Floor):** *"Repeated water/cooler disruptions (`<N>` episodes over `<spanDays>` days) at `<Location>`. Consider preventive plumbing, valve, or cooler compressor/filter inspection."*
- **Electrical / Lab hotspot (`electricity` / `labs_equipment`):** *"Repeated electrical or equipment faults (`<N>` episodes) in `<Location>`. Consider auditing circuit load, switchboards, and bench power sockets before upcoming lab schedules."*
- **Portal / Exam spike (`portal_accounts` / `academics_exams`):** *"Rising portal/exam complaints (`<baseline>` → `<recent>` episodes over `<windowDays>` days). Consider reviewing portal server capacity, form validation, and timetable synchronization ahead of peak deadlines."*
- **Generic fallback:** *"Investigate recurring `<category/subDomain>` issues at `<Location>` (`<N>` episodes across `<D>` days; `<unresolved>` currently open)."*

---

## 5. False-Positive Protections Summary

| False-Positive Risk | Protection Built Into Campus Pulse |
| :--- | :--- |
| **Same-day duplicate flood mistaken for chronic recurrence** | `episodeGapMs = 12h` + `distinctDays >= 2` + `spanDays >= 2` collapses morning duplicate floods (`M01`–`M03`) into 1 episode on 1 day. |
| **Midnight straddling (`23:55` + `00:05`) mistaken for 2-day recurrence** | Requires actual elapsed `spanDays >= 2` (`>= 48h` between first and last episode) in addition to `distinctDays >= 2`. |
| **Small-number percentage spikes (`0 → 1`, `1 → 2`)** | Rising issue rules require `recentEpisodeCount >= 3`, `delta >= 2`, `growthRatio >= 1.5`, and `recentDistinctDays >= 2`. |
| **Short-history datasets (`data/messages.json` spanning 5 hours)** | `dataQuality.sufficientForRecurrence` and `sufficientForTrends` automatically suppress multi-day trend/recurrence outputs when `spanDays < 2`. |
| **Missing locations creating an `"Unknown"` hotspot** | Unlocated requests are tracked only in `missingLocationCount` and category trends—excluded from spatial hotspot rankings. |
| **Missing/corrupt timestamps polluting recent trends** | Invalid `receivedAt` entries are counted in `missingTimestampCount` and excluded from temporal trend windows. |
| **Single reporter filing repeated tickets** | Tracks `estimatedUniqueReporters` via internal `reporterKey`; recurring/hotspot flags note single-reporter vs. multi-reporter counts and avoid exaggerating impact. |
| **Duplicate-skewed hotspot counts** | Hotspot ranking uses `episodeCount` (12h episode-collapsed) rather than raw ticket count alone. |

---

## 6. Realistic Campus Helpdesk Examples

### Example 1 — Chronic Wi-Fi Failure in Room 217 Over 3 Weeks
- **Input history:**
  - `Dec 01`: Room 217 Wi-Fi down (`Resolved` Dec 02)
  - `Dec 06`: Room 217 Wi-Fi disconnects (`Resolved` Dec 07)
  - `Dec 10`: Room 217 Wi-Fi no internet (`Resolved` Dec 10)
  - `Dec 14`: Room 217 Wi-Fi down again (`New`)
- **Campus Pulse Output:**
  - **Recurring Problem:** `Neelkanth Hostel Room 217` (`wifi_network`), `4` episodes across `4` distinct days (`13` day span, `3` resolved / `1` open), `confidence: "high"`.
  - **Suggestion:** *"Evidence shows 4 separate connectivity episodes across 4 days at Neelkanth Hostel Room 217 (3 previously resolved, 1 open). Consider inspecting the local access point, PoE switch port, and cabling."*

### Example 2 — Existing `data/messages.json` Seed Dataset (40 Messages, 5-Hour Window)
- **Input history:** All 40 records span `2027-01-12T07:49` to `2027-01-12T12:55` (`spanDays ≈ 0.21`).
- **Campus Pulse Output:**
  - `dataQuality.sufficientForRecurrence === false`, `sufficientForTrends === false`.
  - **Recurring problems:** `[]` (`0` false chronic problems; `M01`–`M03` and `M10`–`M12` collapse into `1` episode each on `1` day).
  - **Rising issues:** `[]` (`0` false rising trends).
  - **Category snapshot:** Accurately summarizes static category distribution (`residence`, `network`, `student`, `accounts`, `lab`, `exams`, `other`) with explicit warning that history spans `< 2` days.

### Example 3 — Rising Hostel Water Complaints Before Summer Break
- **Input history:**
  - Prior 7 days (`Day 1–7`): `1` water episode in Hostel Block.
  - Recent 7 days (`Day 8–14`): `5` distinct water episodes across `4` days in Hostel Rooms `104`, `208`, `217`, `Ground Floor`, and `Washroom`.
- **Campus Pulse Output:**
  - **Rising Issue:** `water` sub-domain (`1 → 5` episodes, `+4`, `5.0x` increase across `4` days).
  - **Hotspot:** `Hostel` zone (`6` total episodes over 14d, high share).
  - **Suggestion:** *"Water supply complaints in Hostel rose from 1 episode in the prior 7 days to 5 episodes across 4 days in the recent 7 days. Consider preventive inspection of the hostel main supply line, booster pump, and overhead tanks."*

### Example 4 — Tiny Dataset (3 Tickets Total)
- **Input history:** 3 unrelated tickets over 2 days.
- **Campus Pulse Output:**
  - `dataQuality.sufficientForTrends === false`, `sufficientForHotspots === false`.
  - Returns empty `recurringProblems`, `hotspots`, and `risingIssues` with a clear `dataQuality.warnings` note (`"Dataset has fewer than 6 located / 8 timestamped requests; insufficient history for hotspots or trends."`).

---

## 7. Testing Strategy (For Future `campus-pulse.test.mjs`)

1. **Recurring Problem Tests:**
   - Multi-week recurrence across `3+` days (including previously `resolved` tickets) → detected with accurate `episodeCount`, `distinctDays`, `spanDays`, and `confidence`.
   - Same-day duplicate flood (`4` tickets within `1h`) and midnight-crossing burst (`23:50` + `00:10`) → collapsed to `1` episode, `0` false chronic recurrences.
2. **Hotspot Tests:**
   - Zone/floor/room concentration with episode deduplication → identifies true hotspot with `sharePercent` and `relativeFactor`.
   - Missing locations excluded from hotspot rankings (never produces `"Unknown"` hotspot).
3. **Category Trends & Rising Issue Tests:**
   - Baseline vs. recent 7d windows (`1 → 5` episodes across `4` days) → flags `"rising"` with exact delta.
   - Noise guard (`0 → 1`, `1 → 2`, or single-day burst `0 → 3` on 1 day) → suppressed.
   - Declining (`5 → 1`) and stable (`4 → 4`) categories classified accurately.
4. **Data Quality & Edge Cases:**
   - Empty `[]`, `null`, `undefined`, malformed entries, missing/invalid `receivedAt`, small datasets (`< 6` tickets), and all `40` records in `data/messages.json` (verifying `0` false multi-day recurrences or rising trends).
5. **Privacy Tests:**
   - Assert `JSON.stringify(analyzeCampusPulse(...))` contains zero `sender` names and zero `studentId` identifiers.
6. **Non-Regression:**
   - Verify `rules.js`, `ai.js`, `ripple.js`, `store.js`, `view.js`, `desk.js` remain completely untouched.

---

## 8. Risks & Limitations

1. **Browser-Local History Scope:** In the local demo, `localStorage` holds only tickets submitted in the current browser (plus static seed messages). True cross-semester longitudinal insights require persistent backend storage in production.
2. **Keyword/Rule Coverage:** Unmapped phrasing or severe typos may fall into `other` or miss granular sub-domain grouping until added to the rule dictionaries.
3. **Free-Text Location Omissions:** Complaints omitting building/room names reduce spatial hotspot coverage (mitigated by disclosing `missingLocationCount` in `dataQuality`).
4. **Correlation ≠ Root Cause:** Rising volume or recurring tickets indicate *where* to inspect, not *proven* mechanical or IT faults; suggestions remain explicitly advisory.

---

## 9. Possible Future Non-Intrusive Integration

When ready to integrate in a future phase—without redesigning `index.html` or `desk.css`:
- **Staff-Only Collapsible Insights Panel:** Add a single collapsible `<details class="assistant">` block (e.g., `"Campus Pulse · Recurring & Hotspot Summary"`) in `#main` above `.desk-grid` or inside `.requests` when `isStaff()` is true, reusing existing `.assistant`, `.pill`, `.recommendation`, `.row-meta`, and `.update` CSS rules.
- **Contextual Ticket Indicator (Optional):** Inside `renderTicket()` (`view.js`), if a selected ticket's location/sub-domain matches a recurring problem or hotspot, display a compact `[data-section="pulse"]` note alongside `[data-section="duplicates"]` without touching form inputs (`syncTicketInPlace()`).
- **Student Isolation:** Never computed or rendered when `!isStaff()`, preserving zero exposure to other students' histories or campus analytics.

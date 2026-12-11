# Phase 8 Integration Plan — Campus Helpdesk

## 1. Purpose & Scope

This document presents the **Phase 8.1** technical inspection and safe, incremental integration plan for connecting the five standalone intelligence modules into **Campus Helpdesk** (`Synapse_Kit2`) without altering the project name, disrupting the existing student/staff UI, introducing external dependencies, or regressing `BUG-01`–`BUG-09` and Phase 6–7 capabilities.

- **Status:** Planning & architecture inspection complete (**zero application code changes implemented in Phase 8.1**)
- **Target Branch:** `hackathon-debugging`
- **Five Modules Covered:**
  1. `ripple.js` — Cross-Location Ripple Effect Detector
  2. `campus-pulse.js` — Recurring Problem & Hotspot Intelligence
  3. `silent-crisis.js` — Unresolved Crisis & Neglect Risk Detector
  4. `smart-resolution.js` — Historical Resolution Pattern Intelligence
  5. `campus-intelligence.js` — Multi-Module Incident Correlation Engine

---

## 2. Existing Application Architecture

Campus Helpdesk is a **zero-dependency, client-side vanilla HTML/CSS/ES-Module** application served via local static HTTP (`python -m http.server 8000 --bind 127.0.0.1`). There is no backend server or database.

| File | Role | Key Exports / Responsibilities |
|---|---|---|
| `index.html` | App Shell & Semantics | `#signin` (`#signin-form`, `#account-picker`), `#workspace` (`aside.rail` nav + `#main`), `#intake` `<dialog>` modal (`reporter`, `subject`, `location`, `message`). Loads `./desk.css` and `<script type="module" src="./desk.js">`. |
| `desk.css` | Design System & Layout | Evergreen/paper CSS variables (`--ink`, `--muted`, `--paper`, `--surface`, `--line`, `--evergreen`, `--accent`), `.shell` grid (`217px minmax(0, 1fr)`), `.desk-grid`, `.assistant`, `.pill` status/priority badges, `@media` responsive breakpoints (`930px`, `650px`). |
| `rules.js` | Deterministic Classification | Exports `categories`, `priorities`, `categoryFor(text)`, `priorityFor(text)`. Implements English/Hinglish emergency precedence, negated-urgency filtering, whitespace/multiline normalization, and precedence-resolved keyword classification. |
| `ai.js` | Rule-Based Triage & Duplicate Matching | Exports `suggestTriage({ subject, location, text })` and `findSimilarRequests(target, candidates)`. Generates rule-based team handoffs preserving location/timing cues and scores likely duplicate/related tickets. |
| `store.js` | Persistence, Validation & Demo Auth | Storage key `campus-helpdesk-workspace-v2` (`{ submissions, reviews }`). Exports `accounts`, `statuses`, `teams`, `availablePriorities`, `readStorageState()`, `readSeed()`, `allRequests(seed)`, `submitRequest(input, actor)`, `validateReview(changes)`, `saveReview(id, changes, actor)`, `sendUpdate(id, text, actor)`. Protects corrupted `localStorage` from silent overwrites. |
| `view.js` | Safe DOM Rendering & Draft Sync | Uses `textContent` / `el()` (no `innerHTML`). Exports `el()`, `options()`, `renderList()`, `clearReviewDraft()`, `clearReplyDraft()`, `renderTicket()`. Uses `syncTicketInPlace()` and `state.drafts` to preserve unsaved staff review/reply inputs across re-renders. Gates AI triage, manual review, reply composer, duplicates card, and requester names behind `staff === true`. |
| `desk.js` | Application State & Controller | Session key `campus-helpdesk-demo-account` in `sessionStorage`. Manages `state = { actor, selected, seed, seedError, drafts }`, `isStaff()`, role workspace initialization (`openWorkspace`), intake submission, filter listeners (`#query`, `#status-filter`, `#priority-filter`), `storage` cross-tab sync, and async `await readSeed()`. |
| `data/messages.json` | Seed Dataset | 40 realistic campus messages (`M01`–`M40`) spanning `2027-01-12T07:49+05:30` to `2027-01-12T12:55+05:30` with `id`, `sender`, `role`, `receivedAt`, and `text`. |

### 2.1 Existing Data Storage & Request Record Schema

When `readSeed()` fetches `./data/messages.json` and `allRequests(state.seed)` merges seed records with `localStorage["campus-helpdesk-workspace-v2"]`, every normalized ticket passed to UI renderers has the shape:

```js
{
  id: "M01" | "REQ-XXXXXXXX",
  sender: "Aman Verma",
  role: "Student" | "Staff",          // present on seed items; submissions have channel instead
  studentId: "aman" | "sara" | "",
  subject: "First line up to 78 chars" | "<form subject>",
  location: "" | "<form location>",
  text: "<full complaint description>",
  channel: "Imported message" | "Student portal" | "Desk intake",
  receivedAt: "ISO-8601 timestamp string",
  review: {
    status: "new" | "assigned" | "active" | "waiting" | "resolved",
    category: "" | "network" | "residence" | "accounts" | "student" | "lab" | "exams" | "other",
    priority: "" | "high" | "medium" | "low",
    team: "" | "network" | "facilities" | "accounts" | "student" | "labs" | "exams",
    handoff: "",
    updates: [{ text: "...", author: "Meghna Rao", at: "ISO-8601" }]
  }
}
```

### 2.2 Existing Student & Staff Authorization Model

- **Session Persistence:** Selected demo account ID is saved in `sessionStorage` under `"campus-helpdesk-demo-account"` (`desk.js`). Accounts (`store.js`):
  - `staff` (`Meghna Rao`, `role: "Staff"`)
  - `aman` (`Aman Verma`, `role: "Student"`)
  - `sara` (`Sara Khan`, `role: "Student"`)
- **Controller-Level Scoping (`desk.js`):**
  - `isStaff()` evaluates `state.actor?.role === "Staff"`.
  - Line 66: `const owned = allRequests(state.seed).filter(request => staff || request.studentId === state.actor.id);` ensures students only see tickets matching their own `studentId`, whereas staff see all 40 seed items plus all submissions.
  - `#priority-field` is hidden for students; `renderList` omits reporter names and priority badges for students; `renderTicket` omits `duplicatesSection`, `assistant`, `manualReview`, and `updateComposer` when `!staff`.
- **Store-Level Mutation Guards (`store.js`):**
  - `saveReview(id, changes, actor)` and `sendUpdate(id, text, actor)` explicitly throw unless `actor?.role === "Staff"`.
  - **Important Constraint:** `allRequests(seed)` in `store.js` does not accept an `actor` parameter or enforce read ACLs itself; enforcement relies on `desk.js` filtering and DOM gating (appropriate for a local demo, provided future intelligence features never bypass `!isStaff()`).

---

## 3. Five Innovation Module APIs & Runtime Compatibility

Inspection confirmed all five modules use pure browser-compatible ES Module syntax (`./rules.js` and sibling relative `./...js` imports) with **zero Node built-ins**, **zero external dependencies**, **zero network calls**, and **strict non-mutation of inputs**.

### 3.1 `ripple.js`
- **Imports:** `categoryFor` from `./rules.js`
- **Exports:**
  - `extractRippleProfile(request)`
  - `buildRippleHypothesis(symptomKey, cluster, index = 1)`
  - `detectRippleEffects(requests, options = {})`
- **Options:** `{ minComplaints = 3, minLocations = 3, minReporters = 2, windowMs }`
- **Return Shape (`detectRippleEffects`):** Sorted array of advisory incident objects:
  - `incidentId`, `symptomKey`, `symptomLabel`, `category`, `scope` (`"multi-zone" | "building-wide" | "centralized"`), `confidence` (`"high" | "moderate"`), `affectedCount`, `estimatedAffectedStudents`, `distinctLocations[]`, `zones[]`, `timeSpan { start, end, spanMinutes, sharedClockCues[] }`, `ticketIds[]`, `explanation`, `hypothesis`, `recommendedCheck`, `verified: false`.

### 3.2 `campus-pulse.js`
- **Imports:** `categories`, `categoryFor` from `./rules.js`
- **Exports:**
  - `normalizePulseRecords(requests, options = {})`
  - `deduplicateEpisodes(records, episodeGapMs = 12 * 3600 * 1000)`
  - `detectRecurringProblems(episodes, dataQuality, options = {})`
  - `detectHotspots(episodes, dataQuality, options = {})`
  - `analyzeCategoryTrends(episodes, dataQuality, referenceMs, options = {})`
  - `detectRisingIssues(episodes, categoryTrends, dataQuality, referenceMs, options = {})`
  - `buildMaintenanceSuggestions({ recurringProblems, hotspots, risingIssues })`
  - `analyzeCampusPulse(requests, options = {})`
- **Options (`analyzeCampusPulse`):** `{ episodeGapMs, referenceDate, windowDays = 7 }`
- **Return Shape (`analyzeCampusPulse`):**
  - `dataQuality`: `{ totalRequests, validRecordCount, validTimestampCount, missingTimestampCount, locatedCount, missingLocationCount, spanDays, distinctCalendarDays, sufficientForRecurrence, sufficientForTrends, sufficientForHotspots, warnings[] }`
  - `summary`: `{ totalEpisodes, recurringCount, hotspotCount, risingCount, suggestionCount }`
  - `recurringProblems[]`, `hotspots[]`, `categoryTrends{}`, `risingIssues[]`, `maintenanceSuggestions[]` (each suggestion marked `verified: false`).

### 3.3 `silent-crisis.js`
- **Imports:** `categoryFor`, `priorityFor` from `./rules.js`
- **Exports:**
  - `computeTicketMetrics(ticket, referenceMs = null)`
  - `buildRepeatContext(metricsList)`
  - `scoreNeglectRisk(metrics, repeatContext = {})`
  - `detectSilentCrises(requests, options = {})`
- **Options (`detectSilentCrises`):** `{ now }` (ISO string or ms; defaults to max timestamp across requests/updates if omitted)
- **Return Shape (`detectSilentCrises`):**
  - `alerts[]`: sorted descending by `neglectScore`, containing `ticketId`, `category`, `effectivePriority`, `status`, `location`, `ageHours`, `hoursSinceLastUpdate`, `updateCount`, `neglectScore` (`0–100`), `riskLevel` (`"critical" | "high" | "moderate" | "low"`), `alertTypes[]` (`unresolved_crisis`, `priority_escalation`, `stagnation`, `repeated_failure`), `scoreBreakdown { severity, age, staleness, statusPenalty, repeatFactor }`, `relatedTicketIds[]`, `priorResolvedTicketIds[]`, `reasons[]`, `recommendedAction`, `verified: false`.
  - `dataQuality`: `{ totalRequests, activeRequests, resolvedRequests, missingTimestampCount, consolidatedDuplicates, referenceTime, warnings[] }`.

### 3.4 `smart-resolution.js`
- **Imports:** `categories`, `categoryFor` from `./rules.js`
- **Exports:**
  - `filterResolvedWithEvidence(candidates)`
  - `computeResolutionSimilarity(targetProfile, candProfile)`
  - `analyzeSuccessPatterns(documentedMatches)`
  - `computeRecommendationConfidence(documentedMatches, patterns)`
  - `recommendResolution(target, candidates)`
- **Return Shape (`recommendResolution`):**
  - `ticketId`, `hasRecommendation`, `confidenceScore` (`0–100`), `confidenceLevel` (`"high" | "moderate" | "low" | "insufficient"`), `scoreBreakdown { matchQuality, evidenceQuantity, patternConsistency, postResolutionStability }`, `documentedEvidence[]` (`ticketId`, `similarityScore`, `team`, `matchReasons[]`, `documentedHandoff`, `documentedUpdates[]`, `postResolutionStable`), `resolutionPatterns[]`, `inferredRecommendation { suggestedTeam, summary, candidateHandoffBasis, verified: false, advisoryOnly: true } | null`, `reason`.

### 3.5 `campus-intelligence.js`
- **Imports:** `detectRippleEffects` from `./ripple.js`, `analyzeCampusPulse` from `./campus-pulse.js`, `detectSilentCrises` from `./silent-crisis.js`, `recommendResolution` from `./smart-resolution.js`
- **Exports:**
  - `normalizeModuleSignals({ rippleIncidents, campusPulse, silentCrises }, requests)`
  - `correlateIncidentGroups(signals)`
  - `analyzeCampusIntelligence(requests = [], options = {})`
- **Options (`analyzeCampusIntelligence`):** `{ now, rippleOptions, pulseOptions, crisisOptions, moduleOutputs }`
- **Return Shape (`analyzeCampusIntelligence`):**
  - `status`: `"insufficient-evidence" | "correlated-incidents-detected"`
  - `summary`: `{ correlatedIncidentCount, uniqueActiveTicketCount, contributingModules[] }`
  - `incidents[]`: sorted by `priorityScore` / `combinedConfidenceScore`, each with `incidentId`, `title`, `category`, `subDomain`, `priorityScore`, `priorityLevel`, `priorityBreakdown`, `combinedConfidenceScore`, `combinedConfidenceLevel`, `confidenceBreakdown`, `confidenceExplanation`, `moduleConfidences`, `conflicts[]`, `activeTicketIds[]`, `unresolvedCount`, `historicalTicketIds[]`, `distinctLocations[]`, `zones[]`, `evidenceTrail[]`, `recommendations[]`, `verified: false`, `advisoryOnly: true`.
  - `dataQuality`: `{ pulse, silentCrisis }`, plus `reason`.

---

## 4. Proposed Integration Architecture & Data Flow

### 4.1 Safest Location for Staff-Only Campus Intelligence Dashboard

**Recommended Placement:** A **dedicated, hidden-by-default staff workspace tab** (`#intelligence-view`) inside `<main id="main">`, navigated from a hidden-by-default third rail button (`#intelligence-nav`) inside `<aside class="rail"><nav aria-label="Workspace">`.

**Why this location is the safest option:**
1. **Zero Student Impact:** `#intelligence-nav` and `#intelligence-view` stay `[hidden]` whenever `state.actor?.role !== "Staff"`. The existing Student experience (`Requests`, `New request`, filters, list, and ticket detail) remains unchanged down to the DOM structure.
2. **Draft & Workflow Preservation:** Wrapping the existing `.filters` + `.desk-grid` in `<section id="requests-view">` allows toggling `[hidden]` between `#requests-view` and `#intelligence-view` without calling `.replaceChildren()` on `#ticket` or clearing `state.drafts`.
3. **Compute Isolation:** Intelligence calculations run lazily when staff activate the **Campus Intelligence** view or press a manual **Refresh** button — never on every search keystroke (`#query` input) or priority filter change.
4. **Click-Through Triage Loop:** Clicking any `activeTicketIds`, `historicalTicketIds`, or `ticketId` pill inside an Intelligence card switches back to `#requests-view`, resets filters if necessary so the ticket is visible, and invokes the existing `select(id)` function.
5. **Natural Separation of Queue vs Ticket Intelligence:**
   - **Global Intelligence View (`#intelligence-view`):** Surfaces `analyzeCampusIntelligence(...)` correlated incidents, upstream `detectRippleEffects(...)` clusters, `detectSilentCrises(...)` neglected emergencies/stagnant tickets, and `analyzeCampusPulse(...)` multi-day recurrence/hotspots & data-quality banners.
   - **Per-Ticket Smart Resolution (Secondary/Optional Phase):** `recommendResolution(request, allRequests)` evaluates resolved precedent for a **single open ticket**, making it best suited later inside the staff-only `.assistant` panel in `view.js` (`#ticket`) as an explicit advisory evidence box alongside `suggestTriage`, leaving manual edits in full control.

### 4.2 Proposed Data Flow

```text
data/messages.json ──(readSeed)──┐
                                 ├─▶ store.allRequests(state.seed)
localStorage workspace ──────────┘           │
                                             ├── [!isStaff()] ──▶ Filtered to studentId only.
                                             │                    Zero intelligence modules invoked.
                                             │                    #intelligence-nav & #intelligence-view hidden & cleared.
                                             │
                                             └── [isStaff() === true]
                                                    │
                    ┌───────────────────────────────┴───────────────────────────────┐
                    ▼                                                               ▼
        Requests View (#requests-view)                            Campus Intelligence View (#intelligence-view)
        - desk.js -> view.js (existing)                           - Activated lazily on tab click / Refresh
        - Optional Phase: smart-resolution.js                     - Runs:
          inside staff .assistant when viewing                      1. detectRippleEffects(owned)
          an unresolved ticket                                      2. analyzeCampusPulse(owned, { referenceDate })
                                                                    3. detectSilentCrises(owned, { now })
                                                                    4. analyzeCampusIntelligence(owned, {
                                                                         moduleOutputs: { rippleIncidents, campusPulse, silentCrises },
                                                                         now
                                                                       })
                                                                  - Renders via intelligence-view.js (XSS-safe DOM):
                                                                    Correlated Incidents, Ripples, Silent Crises,
                                                                    Pulse Trends/Hotspots, Data Quality & Conflict warnings
                                                                  - Ticket ID clicks ──▶ resetFilters() + switch to Requests + select(id)
```

> **Key Optimization in Data Flow:** Passing `{ moduleOutputs: { rippleIncidents, campusPulse, silentCrises } }` into `analyzeCampusIntelligence` avoids running `ripple`, `campus-pulse`, and `silent-crisis` twice when rendering both correlated incidents and individual module drill-downs!

---

## 5. Minimum Files Requiring Modification in Later Phases

| File | Action in Later Phases | Scope of Change |
|---|---|---|
| `intelligence-view.js` *(New File)* | **Create** | Pure DOM renderer (matching `view.js` helpers: `el()`, `textContent`, zero `innerHTML`) for correlated incident cards, upstream Ripple/Silent Crisis/Campus Pulse sections, data-quality warnings, advisory badges (`verified: false`, `advisoryOnly: true`), and ticket jump buttons. Also hosts reference-time helper logic. |
| `index.html` | **Minimal Edit** | Add `<button id="intelligence-nav" type="button" hidden>Intelligence</button>` in `.rail nav`; wrap `.filters` + `.desk-grid` in `<div id="requests-view">`; add sibling `<section id="intelligence-view" hidden>` inside `<main id="main">`. Optionally tighten `.page-head` `#new-request` visibility cleanly on intelligence view. |
| `desk.js` | **Minimal Edit** | Track `state.view` (`"requests" | "intelligence"`); show/hide `#intelligence-nav` on sign-in/sign-out via `isStaff()`; clear `#intelligence-view` DOM on sign-out or student login; compute & render `#intelligence-view` lazily when selected or updated; wire ticket-ID navigation back to `#requests-view` + `select(id)`. |
| `desk.css` | **Additive Edit Only** | Add styles for `.intel-summary`, `.intel-grid`, `.intel-card`, `.intel-badge-advisory`, `.intel-breakdown`, and `.intel-banner` using existing palette tokens without changing any existing selectors or layout breakpoints. |
| `view.js` *(Optional, separate sub-phase)* | **Minimal Edit (Optional)** | Only needed if integrating `recommendResolution(request, allRequests)` directly into the `#ticket` `.assistant` panel for unresolved requests (kept intact by `syncTicketInPlace()` so dirty triage/reply drafts remain preserved). |
| `rules.js`, `ai.js`, `store.js`, `ripple.js`, `campus-pulse.js`, `silent-crisis.js`, `smart-resolution.js`, `campus-intelligence.js`, `data/messages.json` | **No Changes Required** | Core classification, storage, regression fixes, and the five intelligence modules remain untouched (see Section 7 for `campus-intelligence.js` `pulseOptions` handling via caller options in `desk.js`). |

---

## 6. Step-by-Step Phase 8 Rollout Plan

1. **Phase 8.2 — Reference-Time & Adapter Strategy Definition:**
   - Finalize the reference-clock strategy for mixing `2027-01-12` seed rows with live `new Date()` submissions (see Risk 7.1) and verify passing precomputed `{ moduleOutputs }` into `analyzeCampusIntelligence` cleanly.
2. **Phase 8.3 — Navigation & Empty Staff Shell (`index.html`, `desk.css`, `desk.js`):**
   - Add `#requests-view` wrapper, hidden `#intelligence-nav`, and hidden `#intelligence-view` section.
   - Wire view switching in `desk.js` with strict `isStaff()` checks, sign-out cleanup, and preservation of `state.drafts` when switching between Requests and Intelligence.
   - Verify all existing automated checks and confirm zero visual change for students and existing Requests screens.
3. **Phase 8.4 — Staff Intelligence Dashboard (`intelligence-view.js` + `desk.js`):**
   - Build `intelligence-view.js` rendering:
     - Summary bar (correlated incident count, active silent crises, active ripples, trend sufficiency status).
     - Advisory disclaimer + `dataQuality.warnings` banners.
     - Correlated Incidents section (`verified: false`, `advisoryOnly: true`, priority/confidence scores & breakdowns, conflict notices, contributing modules, clickable active/historical ticket IDs, and historical resolution pattern hints).
     - Focused sub-views/sections for **Silent Crises** (sorted by `neglectScore`), **Ripple Alerts**, and **Campus Pulse** (recurring problems, hotspots, rising issues, preventive suggestions).
   - Wire into `desk.js` so Intelligence updates when opening the tab, pressing Refresh, or saving triage/updates while viewing Intelligence.
4. **Phase 8.5 — Optional Per-Ticket Smart Resolution Assistance (`view.js` + `desk.js`):**
   - Inside staff `#ticket` `.assistant` (for non-resolved tickets), compute `recommendResolution(request, allRequests)` cleanly on explicit action or lazy reveal, display documented resolved ticket citations + stability/conflict notes, and allow optional manual copy into editable triage fields (`handoff`, `team`) without auto-saving.
   - Ensure `syncTicketInPlace()` preserves dirty form inputs whenever updates/saves happen.
5. **Phase 8.6 — Integrated Testing & Regression Audit:**
   - Run `node --check` on all modules (`rules.js`, `ai.js`, `store.js`, `view.js`, `desk.js`, `intelligence-view.js`, and all 5 innovation `.js` files).
   - Re-run all Phase 6–7 suites (`ripple.test.mjs`, `campus-pulse.test.mjs`, `silent-crisis.test.mjs`, `smart-resolution.test.mjs`, `campus-intelligence.test.mjs`, `phase7-comprehensive.test.mjs`) and `final_audit.mjs`.
   - Perform live browser QA in Chrome (`http://127.0.0.1:8000/`) for Student isolation, Staff intelligence rendering, ticket jump navigation, `state.drafts` preservation across tabs, and `localStorage` persistence.

---

## 7. Compatibility, Privacy & Performance Risks and Recommendations

### 7.1 Compatibility Risks
1. **32-Day Seed Clock Skew (`data/messages.json` vs `new Date().toISOString()`):**
   - *Risk:* Seed rows in `data/messages.json` are dated `2027-01-12T07:49..12:55+05:30`. When a student submits a new request on a system clock in late `2026` (e.g., `2026-12-11` via `store.js:272`), `store.submitRequest` writes a `2026-12-11` timestamp while seed rows carry `2027-01-12`.
   - *Consequence if unhandled:* Calling `detectSilentCrises` without explicit `now` selects `maxMs` (`2027-01-12`), making a brand-new live `2026-12-11` submission appear **~772 hours (~32 days) old** (`age = 25`, `staleness = 20`, false `stagnation` alert). Conversely, passing real-world `now = 2026-12-11` clamps `ageHours` on `2027-01-12` seed emergencies (`M05`, `M17`, `M27`, `M36`) to `0` (`unresolved_crisis` requires `ageHours >= triageSla` / `>= 4`), hiding seed crises, while the 32-day gap between live (`2026`) and seed (`2027`) creates artificial multi-day spans in `Campus Pulse`.
   - *Recommendation:* Compute a consistent reference time in the `desk.js` / `intelligence-view.js` integration adapter (or allow staff to toggle / inspect **All Demo + Live** vs **Dataset Timeline `Math.max(Date.now(), maxTicketMs)`** vs explicitly surfacing dataset clock skew warnings), AND pass `pulseOptions: { referenceDate }` explicitly. Avoid altering `data/messages.json` unless intentionally approved in a separate fix phase.
2. **Option-Forwarding Gap in `campus-intelligence.js` (`line 780` vs `line 784`):**
   - *Risk:* `analyzeCampusIntelligence(requests, options)` forwards `options.now` into `detectSilentCrises` (`options.crisisOptions ?? { now: options.now }`) but not into `analyzeCampusPulse` (`options.pulseOptions ?? {}`).
   - *Recommendation:* In the integration controller, invoke `detectRippleEffects`, `analyzeCampusPulse(..., { referenceDate })`, and `detectSilentCrises(..., { now })` once and pass them into `analyzeCampusIntelligence(owned, { now, moduleOutputs })`. This avoids both double execution and the `pulseOptions.referenceDate` omission without editing `campus-intelligence.js`.
3. **Async Seed Initialization Race (`desk.js:187-195`):**
   - *Risk:* If an already signed-in staff account loads while `await readSeed()` is still in flight, initial workspace render executes with `state.seed = []`.
   - *Recommendation:* Trigger `#intelligence-view` render again once `await readSeed()` resolves (if staff are currently viewing `#intelligence-view`), and display a subtle status message if `state.seedError === true`.
4. **Cross-Tab `storage` Event & Corrupted Storage Mode (`store.js` / `desk.js:179`):**
   - *Risk:* If `localStorage` is corrupted (`readStorageState().status === "corrupted"`), recoverable partial submissions still load, while `state.seedError` or blocked writes emit notices in `#notice`.
   - *Recommendation:* Keep `#notice` visible in `#main` above both `#requests-view` and `#intelligence-view` so corrupted-storage warnings and seed-load errors remain visible to staff in either tab.
5. **Cold Seed Dataset Has Zero Resolved Tickets:**
   - *Risk:* All 40 seed rows default to `review.status = "new"`, so `smart-resolution.js` returns `hasRecommendation: false` until staff mark at least one ticket `"resolved"` with a `handoff` or `updates` entry.
   - *Recommendation:* Render a clean neutral empty state (`"No resolved historical tickets with documented actions match yet"`) rather than an error.

### 7.2 Privacy Risks
1. **Client-Side Only Access Control:**
   - *Risk:* Student isolation (`desk.js:66`) runs in browser JS; any student could read `data/messages.json` or `localStorage` via DevTools in a local demo, and cross-student insights derived from other students' tickets would leak into the DOM if rendered for non-staff roles.
   - *Recommendation:* Gate **both** DOM visibility **and** module invocation strictly behind `isStaff()` (`state.actor?.role === "Staff"`), verify `account?.role === "Staff"` before reading `owned` into any module, and clear `#intelligence-view.replaceChildren()` immediately on sign-out or account switch.
2. **Inline Free-Text PII Inside Locations or Descriptions:**
   - *Risk:* The five modules strip `sender`, `studentId`, `author`, and honorific-matched tokens, but free-form names or phone numbers typed inside complaint bodies or raw `location` strings (e.g., `"Room 217 near Aman's bed - call 98..."`) could propagate if descriptions were copied verbatim.
   - *Recommendation:* Display only the structured anonymized module fields (`explanation`, `hypothesis`, `reasons`, `recommendedAction`, sanitized `documentedHandoff`, `distinctLocations`, anonymized counts) via safe `.textContent` — never display `sender`, `studentId`, or raw update `author` in intelligence summaries, and preserve `verified: false` / `advisoryOnly: true` notices.

### 7.3 Performance Risks
1. **Unnecessary Re-Computation on Typing / Filtering:**
   - *Risk:* Running `analyzeCampusIntelligence` on every `desk.js:render()` call would re-execute all 4 modules + per-group `recommendResolution` scans (~`474 ms` at 550 tickets) on every `#query` keystroke.
   - *Recommendation:* Compute dashboard output **only** when `#intelligence-view` is open (lazy evaluation) and cache results against a lightweight snapshot key (`seed.length` + raw `localStorage["campus-helpdesk-workspace-v2"]` string) so re-entering the tab without intervening mutations renders instantaneously.
2. **Repeated `recommendResolution` Corpus Scans Inside `attachResolutionHints`:**
   - *Risk:* At 550 records in Phase 7 testing, standalone `ripple` (`2.68 ms`), `campus-pulse` (`19.41 ms`), and `silent-crisis` (`17.04 ms`) were negligible, whereas `analyzeCampusIntelligence` (`474.02 ms`) spent most of its budget scanning candidates once per active incident group for resolution hints. If local history scales past 1,500–2,000+ tickets, synchronous rendering on tab open could briefly block the main thread.
   - *Recommendation:* Keep Intelligence in a separate tab behind a manual/lazy load trigger rather than inline on initial page load, and wrap computation cleanly inside `requestAnimationFrame` / button disabled state (`Preparing intelligence…`, mirroring `.assistant` UX) if dataset size grows large.

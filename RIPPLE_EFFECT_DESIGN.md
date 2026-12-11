# Ripple Effect Detector — Design Document (Campus Helpdesk)

- **Project:** Campus Helpdesk (`Synapse_Kit2`)
- **Branch:** `hackathon-debugging`
- **Status:** Design Specification Only (Not Yet Implemented)
- **Constraint Compliance:** Preserves project name (`Campus Helpdesk`), existing UI/CSS/layout, all existing functionality (`BUG-01`–`BUG-09`), deterministic vanilla JavaScript architecture, strict student privacy, and zero external APIs or dependencies.

---

## 1. Purpose & Motivation

Currently, **Campus Helpdesk** detects:
1. **Single-ticket triage (`rules.js`, `ai.js` → `suggestTriage`)**: Category, priority (including critical emergencies), receiving team, and actionable handoff per request.
2. **Same-location duplicate/repeat reports (`ai.js` → `findSimilarRequests`, `BUG-06`)**: Multiple reports of the *same* issue at the *same* room or counter (e.g., `M01`, `M02`, `M03` all reporting Wi-Fi down in Neelkanth Hostel Room 217).

By design, `findSimilarRequests()` intentionally excludes complaints from *different* rooms or buildings (`bothHaveIds && !sharedIds.length => skip`) so unrelated room issues are never merged. However, this leaves a blind spot when an upstream infrastructure fault causes a **ripple effect** across multiple locations:
- Student A reports Wi-Fi failure in **Hostel Room 217**.
- Student B reports Wi-Fi failure in **Hostel Room 305**.
- Student C reports internet failure in the **Library**.
- Student D reports network failure in the **Computer Lab**.

The **Ripple Effect Detector** acts as a complementary, read-only, deterministic analysis layer for **helpdesk staff** (`Meghna Rao`) that correlates unresolved complaints *across distinct locations* within a bounded time window and surfaces an evidence-backed, **unverified** root-cause hypothesis—without ever auto-merging, deleting, hiding, or modifying student tickets.

---

## 2. Architecture

### 2.1 High-Level Module Placement
The feature follows the existing buildless ES module architecture (`<script type="module">`) with pure, side-effect-free analysis separated from DOM rendering and storage:

```text
data/messages.json ──▶ store.js (readSeed, readLocal, allRequests)
                              │
                              ▼
                        desk.js (Staff controller: isStaff() === true)
                              │
          ┌───────────────────┼────────────────────┐
          ▼                   ▼                    ▼
     ai.js (per-ticket)   ripple.js (NEW)      view.js (rendering)
  - suggestTriage()     - detectRippleEffects() - renders staff-only
  - findSimilarRequests - buildRippleHypothesis   ripple evidence card
```

### 2.2 Architectural Principles
- **Zero external dependencies or APIs:** Implemented purely in deterministic ES2022+ JavaScript.
- **Complementary to `BUG-06`:**
  - Same-room clusters (e.g., 3 reports for Room 217) collapse into **1 distinct location** for ripple counting, so localized duplicates are handled by `findSimilarRequests()` and do **not** falsely trigger a campus-wide ripple alert.
- **Staff-only visibility & Student Privacy:**
  - Ripple insights are computed and rendered **only** when `actor.role === "Staff"`.
  - Ripple summaries **never** expose `sender` names, `studentId`, or personal details. Aggregations track only anonymized counts (deduplicated reporter count computed internally), location labels, ticket IDs, timestamps, and symptom evidence.
- **Read-only / Advisory:** Never modifies `localStorage`, ticket statuses, assignments, or student submission capability.

---

## 3. Data Flow

1. **Ticket Ingestion (Unchanged):**
   - Student or staff submits a complaint (`desk.js` → `store.js` → `submitRequest()`) or seed data loads (`readSeed()`).
   - `allRequests(state.seed)` merges `localStorage` submissions and `data/messages.json` into normalized request objects:
     `{ id, subject, location, text, sender, studentId, channel, receivedAt, review }`.
2. **Staff Queue Analysis (On `render()` when `isStaff()` is true):**
   - `desk.js` passes the full list of requests (`owned`) to `detectRippleEffects(owned, options)` in the proposed `ripple.js`.
   - `detectRippleEffects()` filters out `resolved` tickets when forming active clusters (optionally referencing recently resolved matches only as historical context), extracts location/zone/symptom/time profiles, clusters matching cross-location complaints, and outputs `RippleIncident[]`.
3. **Staff UI Display (Read-Only):**
   - `view.js` displays any detected `RippleIncident` associated with the currently selected ticket (or a compact collapsible summary above the queue) using existing `desk.css` primitives.
   - Staff read the evidence, jump to linked ticket IDs via existing `select(id)`, verify the upstream infrastructure, and manually perform triage/updates as usual.

---

## 4. Detection Algorithm & Incident Grouping Logic

### Step 1: Request Profiling (`extractRippleProfile(request)`)
For each request with `request.review?.status !== "resolved"`:
1. **Effective Category:** `request.review?.category || categoryFor(fullText)` (reusing `rules.js`).
2. **Systemic Symptom Signature (`symptomKey`):**
   Maps complaint text into a specific *upstream-propagating* symptom domain (separate from localized/personal issues). Examples:
   - `network_outage`: Wi-Fi / internet / LAN down, disconnecting, slow, no connectivity (`wi-fi`, `internet`, `network`, `broadband`, `ethernet`, `down`, `disconnect`, `nahi chal raha`).
   - `network_auth`: Network login / captive portal / guest pass / 2FA code errors (`login`, `guest`, `verification`, `sponsor`, `password`).
   - `water_outage`: Water supply stopped, low pressure, water cooler warm (`water supply`, `paani nahi`, `no water`, `water cooler`).
   - `power_electrical`: Power outage, feeder trip, voltage surge, sparking across outlets (`power outage`, `no power`, `bijli`, `blackout`, `voltage`).
   - `portal_outage`: College / fees / exam portal down, download/form unavailable (`portal`, `not opening`, `button gayab`, `server error`).
   - `mess_illness`: Food/water-borne illness symptoms (`vomiting`, `ulti`, `food poisoning`, `tabiyat kharab` + `mess`/`paani`/`khana`).
   - `exam_systemic`: Mass timetable clash, portal hall-ticket missing (`hall ticket`, `admit card`, `timetable` + portal/schedule).
   - *Excluded (non-propagating):* Personal/single-item requests (`cupboard key`, `id card spelling`, `id card photo`, `lost umbrella`, `scholarship typo`, `borrow chairs`, `bus pass pickup`) map to `null` and never enter ripple clustering.
3. **Hierarchical Location Normalization (`extractLocationScope`):**
   Produces two levels of granularity:
   - **`exactLocation`:** Specific room/desk/sub-location (e.g., `neelkanth_hostel:room_217`, `neelkanth_hostel:room_305`, `academic:lab_c204`, `library:main`, `computer_lab:main`).
   - **`zone` (Building / Campus Sector):** Macro zone (e.g., `neelkanth_hostel`, `hostel`, `library`, `computer_lab`, `academic_labs`, `mess`, `student_office`, or `unknown`).
4. **Timestamp & Clock Cue:**
   - Primary timestamp: `Date.parse(request.receivedAt)`.
   - Explicit clock cue (when present): e.g., `7:40`, `since yesterday`.

### Step 2: Temporal & Symptom Clustering
1. Group active requests by `symptomKey`.
2. Sort each group by `receivedAt` ascending.
3. Partition into **time-bounded clusters** using a domain-appropriate sliding window `windowMs`:
   - Acute IT / power / portal / medical alerts: **`6 hours`** (or **`12 hours`** configurable window).
   - Infrastructure / water supply disruptions: **`24 hours`**.
   - Reports with missing/invalid `receivedAt` are excluded from tight temporal clustering (or evaluated conservatively only with explicit matching timing tokens).

### Step 3: Location Diversity & Threshold Evaluation
Within each `(symptomKey, timeWindow)` candidate cluster:
1. Deduplicate **`distinctLocations`** (using `exactLocation`, falling back to `zone` if no room ID exists; complaints with `"unknown"` location do **not** increment `distinctLocations`).
2. Deduplicate **`distinctZones`** (excluding `"unknown"`).
3. Deduplicate **`uniqueReporterCount`** internally using `studentId || normalizedSender` (without exposing PII in output).
4. **Activation Rule (Multi-Location Ripple Criterion):**
   A cluster qualifies as a **Ripple Incident** if and only if:
   - `affectedCount >= 3` (at least 3 unresolved matching complaints in the time window), **AND**
   - `distinctLocations.size >= 3` (at least 3 distinct rooms/facilities affected — preventing just 1–2 rooms from triggering a wide alert), **AND**
   - `uniqueReporterCount >= 2` (deduplicated by `studentId` / normalized `sender` internally so one student submitting multiple tickets cannot manufacture a ripple).
   *(Clusters with `distinctZones.size >= 2` are classified as `"multi-zone"` campus patterns; clusters with `distinctZones.size === 1` and `distinctLocations.size >= 3` are classified as `"building-wide"` patterns.)*

   **Why this distinguishes isolated/duplicate complaints from ripple incidents:**
   - 1–2 isolated locations (e.g., `Room 217` + `Common room`) → `distinctLocations < 3` → **Isolated / Monitored**.
   - 3 students in Room 217 (`M01`, `M02`, `M03`) → `distinctLocations = 1`, `distinctZones = 1` → **Same-Room Duplicate (`BUG-06`), NOT a ripple**.
   - 3 rooms in Neelkanth Hostel (`217`, `219`, `305`) → `affectedCount >= 3`, `distinctLocations = 3`, `distinctZones = 1` → **Building-Level Ripple** (e.g., Hostel switch/floor AP or hostel water main).
   - `Room 217` + `Room 305` + `Library` + `Computer Lab` → `affectedCount >= 3`, `distinctLocations = 4`, `distinctZones = 3` → **Multi-Zone Campus Ripple** (e.g., core network / ISP / campus feeder).

### Step 4: Hypothesis & Evidence Generation (`buildRippleHypothesis`)
For each qualifying cluster, generate a deterministic, **non-assertive** summary:
- **Scope label:**
  - `distinctZones.size >= 2` → `"Multi-zone campus pattern"` (lists affected zones).
  - `distinctZones.size === 1 && distinctLocations.size >= 3` → `"Building-wide pattern in <Zone>"` (lists affected rooms).
- **Hypothesis text (always hedged / verification-oriented):**
  - `network_outage` (multi-zone): *"Possible shared campus network, core switch, DNS/DHCP, or ISP outage affecting multiple campus zones. Unverified hypothesis — verify core link and controller status before dispatching separate room visits."*
  - `network_outage` (single hostel, multiple rooms): *"Possible building-level Wi-Fi controller, access switch, or uplink fault in `<Zone>`. Unverified hypothesis — inspect shared uplink/switch before checking individual rooms."*
  - `water_outage`: *"Possible shared water pipeline, pump, or overhead tank disruption across `<Locations>`. Unverified hypothesis — inspect main supply valve and pump status."*
  - `power_electrical`: *"Possible shared feeder, distribution panel, or phase outage across `<Locations>`. Unverified hypothesis — coordinate with electrical maintenance and safety staff."*
  - `portal_outage`: *"Possible shared server, authentication, or portal service disruption affecting multiple users."*
  - `mess_illness`: *"Possible shared food or drinking-water contamination incident linked to `<Zone>`. Unverified hypothesis — prioritize student medical check and inspect source immediately."*
- **Supporting Evidence Payload:**
  ```js
  {
      incidentId: "RIPPLE-NETWORK_OUTAGE-1",
      symptomKey: "network_outage",
      category: "network",
      scope: "multi-zone", // or "building-wide"
      confidence: "high",  // "moderate" | "high" based on location/zone count & time tightness
      affectedCount: 4,    // total matching tickets (never exposes student names)
      estimatedAffectedStudents: 4, // deduplicated internal reporter count
      distinctLocations: ["Neelkanth Hostel Room 217", "Hostel Room 305", "Library", "Computer Lab"],
      zones: ["Neelkanth Hostel", "Library", "Computer Lab"],
      timeSpan: { start: "...", end: "...", spanMinutes: 38, sharedClockCues: ["7:40"] },
      ticketIds: ["REQ-...", "REQ-...", "REQ-...", "REQ-..."],
      explanation: "4 unresolved network connectivity reports across 4 distinct locations in 3 campus zones within 38 minutes.",
      hypothesis: "Possible shared campus network backbone, controller, or ISP issue...",
      recommendedCheck: "Verify core network/ISP status and campus Wi-Fi controller before room-level troubleshooting.",
      verified: false
  }
  ```

---

## 5. False-Positive Prevention

| Risk | Prevention Mechanism |
| :--- | :--- |
| **Same-room duplicates masquerading as a wide outage** | Multiple complaints mapping to the same `exactLocation` (e.g., `M01`, `M02`, `M03` all in Room 217) collapse to `distinctLocations = 1` and are left to `BUG-06` (`findSimilarRequests`). |
| **Unrelated complaints in the same broad category** | Grouping uses specific `symptomKey` (`network_outage` vs. `network_auth` vs. `water_outage` vs. `mess_menu`), never raw category alone. `M04` (2FA phone change) never groups with `M01` (Wi-Fi down). |
| **Non-systemic individual complaints** | Single-item issues (`cupboard key`, `id card spelling/photo`, `lost item`, `bus pass`, `scholarship typo`) return `symptomKey: null` and are excluded from ripple clustering. |
| **Complaints missing location** | Tickets with `"unknown"` location cannot increment `distinctLocations` or `distinctZones`. A missing-location ticket can be linked as *supporting context* only when an active multi-location ripple already exists in that `symptomKey` + time window, or only for centralized non-location services like `portal_outage` / `exam_systemic` when `uniqueReporterCount >= 3`. |
| **Single reporter spamming multiple tickets** | `uniqueReporterCount >= 2` ensures one user filing 3 tickets cannot manufacture a multi-user ripple incident. |
| **Old / historical complaints colliding** | Strict sliding time window (`6h` for acute outages, `24h` for utilities/illness) prevents Monday's complaint from merging with Friday's. |
| **Already resolved incidents re-triggering alerts** | Only tickets where `review.status !== "resolved"` participate in active ripple clusters. |
| **Overconfident / fabricated diagnosis** | Every output sets `verified: false` and uses neutral wording (*"Possible..."*, *"Unverified hypothesis — verify..."*). |

---

## 6. Example Scenarios

### Scenario A — Campus-Wide Network Outage (Prompt Example)
- **Inputs (within 45 mins):**
  1. `REQ-101`: *"Wi-Fi failure in Hostel Room 217"* (`location: "Hostel Room 217"`)
  2. `REQ-102`: *"Wi-Fi failure in Hostel Room 305"* (`location: "Hostel Room 305"`)
  3. `REQ-103`: *"Internet failure in the library"* (`location: "Library"`)
  4. `REQ-104`: *"Network failure in the computer lab"* (`location: "Computer Lab"`)
- **Detection Result:**
  - `symptomKey`: `network_outage`
  - `distinctLocations`: `4` (`Room 217`, `Room 305`, `Library`, `Computer Lab`), `distinctZones`: `3` (`Hostel`, `Library`, `Computer Lab`)
  - **Detected:** Multi-zone campus network ripple (`confidence: "high"`).
  - **Hypothesis:** Possible shared campus backbone, controller, DNS/DHCP, or ISP outage.
  - **Privacy check:** Output lists 4 estimated reporters and ticket IDs; zero student names appear.

### Scenario B — Same-Room Duplicate Cluster (Not a Ripple)
- **Inputs (`M01`, `M02`, `M03` from `data/messages.json`):**
  - Three students (Aman, Sara, Yash) report Wi-Fi down in **Neelkanth Hostel Room 217** at `7:40`.
- **Detection Result:**
  - `distinctLocations`: `1` (`neelkanth_hostel:room_217`), `distinctZones`: `1`.
  - Fails ripple threshold (`distinctZones < 2` and `distinctLocations < 3`).
  - **Outcome:** Handled by `BUG-06` (`findSimilarRequests`) as localized same-room duplicates; **no** false campus-wide ripple triggered.

### Scenario C — Building-Scoped Water Supply Disruption
- **Inputs (within 3 hours):**
  1. `"Hostel room 217 mein paani nahi aa raha"`
  2. `"Water supply stopped on hostel ground floor"`
  3. `"No water in hostel room 108 washroom"`
- **Detection Result:**
  - `symptomKey`: `water_outage`, `distinctZones`: `1` (`hostel`), `distinctLocations`: `3` (`room 217`, `ground floor`, `room 108`).
  - **Detected:** Building-wide water supply ripple in Hostel (`confidence: "moderate"`).
  - **Hypothesis:** Possible shared hostel water supply pipeline, pump, or tank issue.

### Scenario D — Same Category, Different Underlying Problems (False-Positive Guard)
- **Inputs:**
  1. `M01`: *"wifi is down in room 217"* → `network_outage`
  2. `M04`: *"logged into wifi fine, change verification phone"* → `network_auth`
  3. `M19`: *"guest passes expire after an hour"* → `network_auth`
  4. `M08`: *"wifi won't join from common room"* → `network_outage`
- **Detection Result:**
  - `M04` and `M19` map to `network_auth`, staying completely separate from `network_outage` (`M01` and `M08`).
  - Even with `M01`–`M03` (`Room 217`) and `M08` (`Common room`) occurring within 56 minutes, they represent only `2` distinct locations (`Room 217` and `Common room`), which is below `distinctLocations.size >= 3`.
  - **Outcome:** `M01`–`M03` remain handled by `BUG-06` (`findSimilarRequests`), `M04`/`M19` never mix with `network_outage`, and **zero** false campus-wide ripple alarms fire on `data/messages.json`.

### Scenario E — Out-of-Window Complaints (No Ripple)
- **Inputs:**
  - Room 217 Wi-Fi down on Monday 07:40; Library internet slow on Friday 14:00 (4+ days later).
- **Detection Result:**
  - Exceeds `6h` acute window (`> 6h`). Split into separate 1-ticket groups → **no ripple detected**.

---

## 7. Testing Strategy (For Future Implementation)

1. **Unit Tests (`ripple-tests.mjs` via Node.js ESM):**
   - **Positive multi-zone ripple:** Prompt example (`Room 217`, `Room 305`, `Library`, `Computer Lab`) detects 1 cluster with `4` locations, `3` zones, `4` estimated students, and non-assertive network hypothesis.
   - **Positive building-wide ripple:** 3+ rooms in the same hostel reporting water outage (`English` + `Hinglish`) triggers building-wide utility hypothesis.
   - **Localized duplicate separation:** `M01`, `M02`, `M03` (same room 217) yields `0` ripple incidents.
   - **Same-category separation:** Mixed `network_outage` + `network_auth` tickets do not merge.
   - **Temporal cutoff:** Reports outside the time window do not cluster together.
   - **Resolved exclusion:** Marking cluster tickets `resolved` drops the cluster count below threshold and clears the active ripple alert.
   - **Single-reporter spam guard:** 3 tickets across 3 rooms from the exact same `studentId` do not trigger (`uniqueReporterCount < 2`).
   - **Privacy assertion:** Verify `JSON.stringify(detectRippleEffects(...))` contains zero student `sender` names (`"Aman Verma"`, `"Sara Khan"`, etc.) and zero `studentId` strings.
2. **Seed Dataset Regression (`data/messages.json`):**
   - Run `detectRippleEffects()` on all 40 seed messages and confirm `0` false campus-wide ripple alarms while `BUG-01`–`BUG-09` tests remain 100% unchanged.
3. **DOM / UI Integration Tests:**
   - Verify ripple summary renders only when `isStaff()` is true, never renders for students, preserves unsaved form drafts (`BUG-08`), and lets staff jump to related tickets via `select(id)`.

---

## 8. Proposed New Files for Future Implementation

| File | Responsibility |
| :--- | :--- |
| `ripple.js` | Pure deterministic detector (`extractRippleProfile`, `detectRippleEffects`, `buildRippleHypothesis`) reusing `categoryFor` from `rules.js` and location/concept primitives. |
| `ripple-tests.mjs` *(or scratch test script)* | Standalone Node.js ESM verification suite covering positive ripples, false-positive guards, privacy checks, and `data/messages.json` compatibility. |

*(Only minimal wiring in `desk.js` and `view.js` would be needed in a future implementation phase—no changes to `rules.js`, `store.js`, `index.html`, or `desk.css` are required.)*

---

## 9. Risks & Limitations

1. **Browser-Local Data Scope:** Because the demo stores new submissions only in browser `localStorage`, Ripple Effect Detector can only correlate complaints stored in the current browser (plus `data/messages.json`). True multi-student cross-device correlation requires a shared backend in production.
2. **Seed vs. Live Timestamp Gap:** `data/messages.json` uses timestamps in `2027-01-12`, whereas live browser submissions use `new Date().toISOString()` (e.g., `2026-12-11`). Live submissions will cluster with other live submissions, not with 2027 seed records unless normalized or tested with matching timestamps.
3. **Free-Text Location Omissions:** If multiple students omit room/building details when reporting an outage, location diversity cannot be inferred reliably; the detector prioritizes precision over recall by not guessing missing locations.
4. **Heuristic Keyword Coverage:** Novel slang, abbreviations, or unmapped Hinglish terms outside `conceptGroups` / `symptomKey` rules may not cluster until added to the deterministic dictionary.
5. **No Ground-Truth Infrastructure Telemetry:** Without live router/controller/valve telemetry, the detector can only propose *unverified* hypotheses for human staff verification.

---

## 10. Non-Intrusive Future Integration (Preserving Existing UI)

The existing UI (`index.html` and `desk.css`) already provides semantic containers and styling classes (`.assistant`, `.request-body`, `.pill`, `.update`, `.row-meta`, `.badges`) that require **zero CSS or layout redesign**:

1. **Ticket-Level Contextual Alert (Inside `#ticket`, Staff Only):**
   - In `view.js`, right alongside `[data-section="duplicates"]`, render an optional `[data-section="ripple"]` block using `.assistant` or `.request-body` styling **only** when the selected ticket belongs to an active `RippleIncident`.
   - Displays:
     - Heading: `"Possible wider campus pattern (4 locations · 3 zones)"`
     - Explanation & unverified hypothesis (`"Unverified hypothesis: ..."`).
     - Clickable ticket ID `.pill` buttons (using existing `onSelect(id)` navigation) and estimated affected count (no student names).
   - Participates cleanly in `syncTicketInPlace()` (`BUG-08`) so unsaved triage/reply inputs are never wiped when incidents update.
2. **Optional Collapsible Queue Banner (Inside `.requests` above `#request-list`, Staff Only):**
   - A compact `<details class="assistant">` summary line (collapsed by default or single-line pill count when `ripples.length > 0`) showing active ripple alerts without shifting `.desk-grid`, `#query`, filters, or student views.
3. **Zero Student Impact:**
   - When `!staff`, no ripple detection runs and no ripple DOM is rendered, preserving student privacy and keeping the student UI completely unchanged.

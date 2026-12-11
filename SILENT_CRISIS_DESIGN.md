# Silent Crisis Detector — Design Document (Campus Helpdesk)

- **Project:** Campus Helpdesk (`Synapse_Kit2`)
- **Branch:** `hackathon-debugging`
- **Status:** Design Specification Only (Not Yet Implemented)
- **Proposed New Module:** `silent-crisis.js`
- **Proposed Test Suite:** `silent-crisis.test.mjs`
- **Constraint Compliance:** Preserves project name (`Campus Helpdesk`), existing UI/CSS/layout, all 9 completed bug fixes (`BUG-01`–`BUG-09`), independent `ripple.js` and `campus-pulse.js` modules, deterministic JavaScript only, zero external AI APIs or dependencies, and strict student privacy.

---

## 1. Purpose & Differentiation

In a busy campus helpdesk queue, the most dangerous failures are often **quiet**: an emergency left in `New`, a serious complaint assigned to a team that never responds, a ticket bouncing back after a premature `Resolved` status, or a routine request stagnating indefinitely without updates.

**Silent Crisis Detector** is the fourth complementary intelligence layer in **Campus Helpdesk**, focused specifically on **individual ticket SLA risk, neglect scoring, stagnation, and post-resolution bounce-backs**:

| Capability | Module | Primary Scope | Focus Question |
| :--- | :--- | :--- | :--- |
| **Duplicate Detector (`BUG-06`)** | `ai.js` (`findSimilarRequests`) | Same room/desk ticket pairs | *"Are two tickets reporting the same localized problem?"* |
| **Ripple Effect Detector (6.1)** | `ripple.js` (`detectRippleEffects`) | Short burst (`6h`–`24h`) across 3+ distinct locations | *"Is one upstream fault causing outages across multiple locations right now?"* |
| **Campus Pulse (6.2)** | `campus-pulse.js` (`analyzeCampusPulse`) | Multi-day/week history (`7d`–`30d`) across zones & categories | *"Which locations and categories are chronic hotspots or rising over weeks?"* |
| **Silent Crisis Detector (6.3)** | `silent-crisis.js` (`detectSilentCrises`) | **Individual ticket lifecycle**, SLA age, update staleness, & post-resolution bounce-backs | *"Which serious or stalled complaints are quietly going neglected or failing repeatedly after resolution?"* |

---

## 2. Architecture & Data Flow

### 2.1 Standalone Deterministic Module
`silent-crisis.js` will be implemented as a pure, side-effect-free ES module consuming the standard normalized request objects returned by `store.js` (`allRequests(seed)`), reusing `categoryFor` and `priorityFor` from `rules.js` (to catch untriaged emergencies even when `review.priority` has not yet been set by staff!):

```text
allRequests(seed) ──▶ silent-crisis.js (Staff-only monitoring)
                        ├── computeTicketMetrics(ticket, nowMs)
                        ├── detectRepeatedFailures(tickets)
                        ├── scoreNeglectRisk(metrics, repeatContext)
                        └── detectSilentCrises(requests, options)
```

### 2.2 Fields Used from Existing `store.js` Schema
- `id` (ticket reference)
- `subject`, `location`, `text` (used to infer `effectivePriority` via `priorityFor()` and `effectiveCategory` via `categoryFor()` when `review.priority`/`review.category` are still blank)
- `receivedAt` (creation timestamp)
- `review.status` (`new`, `assigned`, `active`, `waiting`, `resolved`)
- `review.priority` (`high`, `medium`, `low`, or `""`)
- `review.team` (assigned team or `""`)
- `review.updates` (array of `{ text, author, at }` staff reply timestamps)

*(Note: `store.js` currently does not record `statusChangedAt` or `resolvedAt` timestamps; Section 9 documents this schema limitation and how the detector works deterministically using `receivedAt` and `updates[].at`.)*

### 2.3 Privacy Boundary
- Output alerts **never** include `sender`, `studentId`, reporter email/phone, or staff `author` names from `updates`.
- Alerts expose only `ticketId`, sanitized `location` label, `category`, `effectivePriority`, `status`, elapsed time metrics (`ageHours`, `hoursSinceLastUpdate`), `neglectScore`, `riskLevel`, `alertTypes`, `reasons`, and `recommendedAction`.

---

## 3. Core Detection Capabilities & Thresholds

All time comparisons measure elapsed hours relative to `referenceMs = options.now ?? maxValidTimestampInDataset` (supporting both live wall-clock monitoring via `Date.now()` and deterministic offline evaluation of static historical snapshots).

### 3.1 Unresolved Crisis Detection
Flags any complaint where `status !== "resolved"` and **effective priority** is `high` (`review.priority === "high"` or `priorityFor(combinedText) === "high"`) that exceeds safety response thresholds:
- **Critical Untriaged Crisis:** `status === "new"` AND `effectivePriority === "high"` AND `ageHours >= 0.5` (30+ minutes without even initial staff triage — e.g., fire alarm, smoking switchboard, lift entrapment, or acute illness sitting untriaged).
- **Extended Unresolved High-Priority Crisis:** `status !== "resolved"` AND `status !== "waiting"` AND `effectivePriority === "high"` AND `ageHours >= 4` (or `hoursSinceUpdate >= 4`).

### 3.2 Escalation Intelligence
Identifies tickets needing faster escalation before they become severe incidents:
- **Untriaged Emergency Mismatch:** `review.priority` is empty or `low`/`medium`, while `priorityFor(combinedText)` evaluates to `high` (catches high-risk emergencies like `M05`, `M17`, `M27`, `M36` immediately before manual triage!).
- **Assigned Without Team Action:** `status === "assigned"` on a `high` or `medium` ticket with `0` staff updates after SLA (`>= 2h` for `high`, `>= 18h` for `medium`).
- **Duplicate Pressure Escalation:** An unresolved ticket shares the exact `(locationKey, issueKey)` with `>= 2` other unresolved complaints (multiple students waiting on the same stalled incident).

### 3.3 Stagnation Detection
Detects tickets stuck in a non-terminal status without progress updates (`hoursSinceUpdate = (referenceMs - lastActivityMs) / 3600000`, where `lastActivityMs = max(receivedAt, ...updates[].at)`):

| Effective Priority | `new` (Untriaged) Threshold | `assigned` / `active` Stagnation Threshold | `waiting` (Legitimate Student Hold) Threshold |
| :--- | :--- | :--- | :--- |
| **`high`** | `>= 0.5h` (30 min) | `>= 4h` without update | `>= 48h` (gentle follow-up check) |
| **`medium`** | `>= 12h` | `>= 24h` without update | `>= 120h` (5 days) |
| **`low`** | `>= 48h` (2 days) | `>= 72h` without update | `>= 168h` (7 days) |

- **Legitimate `"waiting"` protection:** Tickets in `status === "waiting"` (`Waiting on student`) are **exempt** from short-term stagnation alerts; they trigger only after extended dormancy (`48h`/`120h`/`168h`) and are labeled `"Dormant (waiting on student)"` rather than staff neglect.

### 3.4 Repeated Failure Detection (Post-Resolution Bounce-Back)
Unlike **Campus Pulse** (which requires 3+ episodes across multi-day history), **Silent Crisis Detector** flags **even a single recurrence** after resolution:
- Matches an **active** ticket (`status !== "resolved"`) against any **resolved** ticket (`status === "resolved"`) sharing the same `(locationKey, issueKey)` (or matching normalized problem signature when location is centralized, e.g., `portal_access`).
- Marks `postResolutionFailure: true` and attaches `priorResolvedTicketIds` (e.g., `["M01"]`).
- *Reason surfaced:* `"Similar issue at <Location> returned after ticket <ID> was marked Resolved — previous fix may not have held."`

---

## 4. Transparent Neglect Risk Score (`0 – 100`)

Every active (`status !== "resolved"`) ticket receives an explicit, auditable score breakdown (`scoreBreakdown`) capped at `100`:

| Factor | Weight Range | Scoring Rule |
| :--- | :--- | :--- |
| **1. Severity / Effective Priority** | `0 – 35` pts | Emergency hazard (`isEmergency`-level / high fire, smoke, illness, entrapment): `35`; explicit `high`: `30`; `medium`: `15`; `low`: `5`. |
| **2. Ticket Age (`ageHours`)** | `0 – 25` pts | Scaled against priority SLA: e.g., `high` (`>= 1h`: `10`, `>= 4h`: `18`, `>= 12h`: `25`); `medium` (`>= 12h`: `10`, `>= 24h`: `18`, `>= 48h`: `25`); `low` (`>= 48h`: `8`, `>= 72h`: `16`, `>= 120h`: `25`). |
| **3. Time Since Last Update (`hoursSinceUpdate`)** | `0 – 20` pts | Scaled against update staleness SLA (`0` pts when `status === "waiting"` within grace window; `5`–`20` pts when past status stagnation threshold with no recent update). |
| **4. Status Stagnation Penalty** | `0 – 10` pts | `new` past triage SLA (`+10`); `assigned` with `0` updates past SLA (`+7`); `active` stalled past SLA (`+5`); `waiting` (`0` within grace window, `+3` if dormant). |
| **5. Repeat / Post-Resolution Factor** | `0 – 10` pts | Post-resolution recurrence (`+10`); `>= 2` concurrent unresolved duplicates for same location/issue (`+5`). |

### Risk Levels & Alert Threshold
- **`Critical` (`75 – 100`):** Immediate crisis or severe SLA breach (`priority: high` unresolved/stagnated).
- **`High` (`55 – 74`):** Urgent escalation or repeated post-resolution failure.
- **`Moderate` (`35 – 54`):** Stagnated `medium` ticket or neglected `low` ticket beyond multi-day SLA.
- **`Low / Normal` (`0 – 34`):** Healthy / within SLA — **does not generate a crisis alert**.

An alert is emitted when `neglectScore >= 35` **OR** an explicit trigger fires (`unresolved_crisis`, `escalation_needed`, `stagnation`, `repeated_failure`), ensuring normal fresh tickets never create alert noise.

---

## 5. Explainable Alerts Output Format

Each alert returned by `detectSilentCrises(requests, options)` has a consistent, deterministic, privacy-safe structure:

```js
{
    ticketId: "M05",
    category: "lab",
    effectivePriority: "high",
    status: "new",
    location: "Lab C204",
    ageHours: 4.67,
    hoursSinceLastUpdate: 4.67,
    updateCount: 0,
    neglectScore: 78,
    riskLevel: "critical",
    alertTypes: ["unresolved_crisis", "escalation_needed", "stagnation"],
    scoreBreakdown: {
        severity: 35,
        age: 18,
        staleness: 15,
        statusPenalty: 10,
        repeatFactor: 0
    },
    relatedTicketIds: [],
    priorResolvedTicketIds: [],
    reasons: [
        "Emergency-level lab fire/burning report remains untriaged in status New for 4.7 hours.",
        "No staff update has been sent since submission (4.7 hours ago).",
        "Review priority is currently unset despite high-severity indicators."
    ],
    recommendedAction: "Escalate immediately to Labs team/security, verify safety, and send a status update.",
    verified: false
}
```

---

## 6. False-Positive Protections

| Risk | Protection Mechanism |
| :--- | :--- |
| **Resolved tickets triggering alerts** | Tickets with `status === "resolved"` never emit active crisis alerts; they only contribute historical context to `repeated_failure`. |
| **Legitimate `waiting` (`Waiting on student`) tickets** | Exempt from short-term staleness penalties (`0` staleness/status penalty inside 48h/120h/168h grace windows); dormant follow-ups are clearly marked `"waiting on student"`, never staff neglect. |
| **Missing or malformed timestamps** | Excluded from age/staleness scoring (`ageHours: null`, `age: 0`, `staleness: 0`) and flagged in `dataQuality.missingTimestampCount`. Never uses `1970` epoch or fake dates. |
| **Duplicate flood multiplying alerts** | Multiple unresolved duplicates for the exact same `(locationKey, issueKey)` (`M01`–`M03`) consolidate into the primary (earliest) ticket alert with `relatedTicketIds` rather than emitting 3 duplicate alerts. |
| **Small datasets / fresh tickets** | Fresh `low` or `medium` tickets (`< 12h` old) score `< 35` and emit `0` alerts; only real emergencies or genuinely stale tickets fire. |
| **Unverified certainty** | All escalation and post-resolution failure notes remain advisory (`verified: false`) for staff judgment. |

---

## 7. Realistic Campus Helpdesk Examples

### Example 1 — `data/messages.json` Evaluated at End of Morning Shift (`2027-01-12T12:55+05:30`)
- **`M05`** (`08:15`, `"lab fire alarm kept going in C204..."`, untriaged `New`): `ageHours = 4.67`, emergency severity (`35`) + age (`18`) + staleness (`15`) + untriaged `New` (`10`) = **Score `78` (`critical`)** → `unresolved_crisis`, `escalation_needed`, `stagnation`.
- **`M17`** (`09:57`, `"mess ka paani... vomiting"`, untriaged `New`): `ageHours = 2.97`, emergency severity (`35`) + age (`10`) + staleness (`10`) + untriaged `New` (`10`) = **Score `65` (`high`)** → `unresolved_crisis`, `escalation_needed`.
- **`M27`** (`11:21`, `"sparking socket... smoking"`, untriaged `New`): `ageHours = 1.57`, emergency severity (`35`) + age (`10`) + staleness (`5`) + untriaged `New` (`10`) = **Score `60` (`high`)**.
- **`M40`** (`12:55`, `"wifi is fine... asks every morning"`, `low` priority, `ageHours = 0`): Score `5` (`low`) → **No alert emitted**.

### Example 2 — Assigned Ticket Stagnating Without Updates
- Student submits `medium` priority hostel water outage (`REQ-205`). Staff assigns it to `Facilities & Hostel` at `09:00`, sends `0` updates, and 30 hours pass.
- **Result:** `status === "assigned"`, `hoursSinceLastUpdate = 30h >= 24h`, `neglectScore >= 50` (`moderate`/`high`) → `stagnation` alert explaining `"Assigned 30.0h ago with no updates sent."`

### Example 3 — Ticket Legitimately `Waiting on student`
- Staff sends update *"Which hostel room number?"*, sets `status: "waiting"`, and 20 hours pass.
- **Result:** Within `waiting` grace window (`< 120h` for `medium`), `neglectScore < 35` → **No alert emitted** (avoids false positive!).

### Example 4 — Post-Resolution Repeated Failure
- `M01` (Neelkanth Hostel Room 217 Wi-Fi) is marked `Resolved` on Monday. On Wednesday, `REQ-310` reports Wi-Fi down again in Neelkanth Hostel Room 217 (`New`, 2h old).
- **Result:** `repeated_failure` triggered (`priorResolvedTicketIds: ["M01"]`, `+10` repeat points) → alerts staff that the previous fix may not have resolved the underlying fault.

---

## 8. Testing Strategy (For Future `silent-crisis.test.mjs`)

1. **Unresolved Crisis & Escalation Tests:**
   - High-priority / emergency ticket untriaged past `30m` and `4h` → `critical`/`high` alert with `scoreBreakdown`.
   - Untriaged emergency where `review.priority` is blank (`""`) → caught via `priorityFor(text)`.
2. **Stagnation & Legitimate Waiting Tests:**
   - `assigned` / `active` ticket with `0` updates past SLA → `stagnation` alert.
   - `waiting` ticket within grace period (`20h`, `48h` for medium/low) → `0` false alerts.
   - `waiting` ticket dormant past extended threshold (`> 7 days`) → gentle dormant follow-up alert.
3. **Resolved & Repeated Failure Tests:**
   - Resolved tickets alone → `0` active crisis alerts.
   - Unresolved ticket matching an earlier `resolved` ticket at the same location & issue → `repeated_failure` alert listing `priorResolvedTicketIds`.
4. **Duplicate Pressure & Deduplication:**
   - Same-room duplicate cluster (`M01`–`M03`) consolidates into 1 primary alert with `relatedTicketIds` instead of 3 duplicate alerts.
5. **Missing Timestamps, Small Datasets & Privacy:**
   - Missing/invalid `receivedAt` or `updates[].at` handled safely (`ageHours: null`, no crash).
   - Fresh `low`/`medium` tickets (`< 12h`) → `0` alerts.
   - Empty `[]`, `null`, malformed objects → `alerts: []`.
   - Privacy test: `JSON.stringify` contains zero `sender` names, `studentId`s, or update `author` names.

---

## 9. Proposed New Files & Limitations

### Proposed New Files
| File | Role |
| :--- | :--- |
| `silent-crisis.js` | Standalone deterministic SLA/neglect, stagnation, repeated-failure, and risk-scoring engine (`detectSilentCrises`, `scoreNeglectRisk`, `computeTicketMetrics`). |
| `silent-crisis.test.mjs` | Independent Node.js ESM test suite verifying all thresholds, scoring factors, false-positive guards, seed behavior, and privacy invariants. |

### Limitations
1. **No Status-Transition Timestamps in `store.js`:** `store.js` stores `receivedAt` and `updates[].at` but not `assignedAt`, `activeAt`, or `resolvedAt`. Stagnation and post-resolution comparisons therefore measure from `max(receivedAt, lastUpdateAt)` (documented transparently in `dataQuality`). Adding `updatedAt`/`resolvedAt` in a future backend or `store.js` upgrade would sharpen phase-duration accuracy.
2. **Static vs. Live Reference Time:** Without an explicit `options.now`, offline evaluation defaults to the latest valid timestamp in the dataset; live UI integration should pass `{ now: Date.now() }`.
3. **Rule-Based Repeat Matching:** Post-resolution failure linking uses normalized location + issue tokens rather than semantic embeddings.

---

## 10. Possible Future Non-Intrusive Integration

When approved for future UI integration—without changing `index.html` layout or `desk.css`:
- **Ticket-Level Alert (`view.js`, Staff only):** When staff selects a flagged ticket, display a compact `[data-section="crisis"]` notice alongside `[data-section="duplicates"]` using existing `.assistant` / `.pill-waiting` / `.row-meta` styling showing the `riskLevel`, `neglectScore`, `reasons`, and `recommendedAction`.
- **Queue Priority Badge or Collapsible Summary (`view.js` / `desk.js`, Staff only):** Optionally show a small `"Needs attention"` pill on flagged rows in `#request-list` or a collapsed `<details class="assistant">` summary for staff, leaving the student portal (`!staff`) completely unchanged.

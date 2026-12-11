# Bug Analysis Report — Synapse_Kit2 (Campus Helpdesk)

- **Branch:** `hackathon-debugging`
- **Base Commit:** `8aff344` (`Document the helpdesk challenge`)
- **Date:** 2026-12-11
- **Status:** Analysis only — no source files modified, no bugs fixed, no features added.

---

## 1. Previously Reported Bugs & Verification Results

All 7 reported issues were executed and verified against `ai.js` and `rules.js` using Node.js (`v24.18.0`) ESM imports and `data/messages.json`.

### Bug 1: `"not urgent"` incorrectly receives `High` priority
- **File & Function:** `rules.js` → `priorityFor(text)` (lines 43–49)
- **Root Cause:** `const note = text.toLowerCase(); if (note.includes("urgent")) return "high";` performs a naive substring match on `"urgent"` without checking for negation (`"not urgent"`, `"no urgency"`, `"urgent care form"`).
- **Expected Behavior:** Reports explicitly marked `"not urgent"` (e.g., `M04`: `"not urgent, I logged into wifi fine..."`) or referencing non-urgent forms (`M07`: `"hostel urgent care form is missing..."`) should receive `low` priority.
- **Actual Behavior:** Both `M04` and `M07` return `priority: "high"` with `reason: "The report contains the word urgent."`.
- **Reproducible:** Yes (100% deterministic).
- **Minimal Possible Fix:** Check negation phrases (e.g., `/\b(?:not|no|non)\s+urgent\b/`) and non-emergency noun phrases (e.g., `"urgent care form"`) before matching `\burgent\b` as a standalone urgency cue.

### Bug 2: Leading/trailing spaces and mixed-case text cause incorrect category detection
- **File & Function:** `rules.js` → `categoryFor(text)` (lines 28–41) and `keywordHits(line, words)` (lines 21–26)
- **Root Cause:**
  1. Line 30 (`if (!/^\S(?:.*\S)?$/.test(line)) return "other";`) immediately returns `"other"` if the first line has any leading or trailing whitespace.
  2. Line 23 (`new RegExp(\`\\b${word}\\b\`)`) omits the case-insensitive (`i`) flag, while `categoryFor(text)` never lowercases `line`.
- **Expected Behavior:** `M08` (`"  wIfI won't let me join from the common room by the canteen..."`) should be categorized as `network` (`Network`) and routed to team `network` (`Network Services`).
- **Actual Behavior:** `M08` returns `category: "other"` and `team: ""`. Similarly, capitalized words like `"Fees"` (`M06`), `"Mess"` (`E5`), `"Hostel"` (`E6`), and `"WiFi"` (`E7`) fail to match lowercase keyword lists.
- **Reproducible:** Yes (100% deterministic).
- **Minimal Possible Fix:** Trim `text`/`line` before testing (or remove the `/^\S(?:.*\S)?$/` guard) and normalize to lowercase (`line.toLowerCase()`) or pass `"i"` flag to `new RegExp(..., "i")`.

### Bug 3: Fire emergencies receive `Low` priority
- **File & Function:** `rules.js` → `priorityFor(text)` (lines 43–49)
- **Root Cause:** `priorityFor()` only returns `"high"` when `"urgent"` appears as a literal substring. It has no rules for fire, smoke, burning smells, alarms, or evacuation keywords.
- **Expected Behavior:** `M05` (`"lab fire alarm kept going in C204 and I can smell something burnt. We stepped out, please send someone to check now."`) should receive `high` priority.
- **Actual Behavior:** `M05` returns `priority: "low"` with `reason: "Checked for common desk keywords."`.
- **Reproducible:** Yes (100% deterministic).
- **Minimal Possible Fix:** Add high-priority emergency keyword/phrase matching in `priorityFor()` covering fire/smoke/burning (`fire`, `fire alarm`, `burnt`, `burning`, `smoke`, `smoking`, `stepped out`).

### Bug 4: Hinglish medical emergencies receive `Low` priority
- **File & Function:** `rules.js` → `priorityFor(text)` (lines 43–49)
- **Root Cause:** `priorityFor()` contains no medical emergency cues and no Hinglish vocabulary (`vomiting`, `tabiyat`, `beemar`, `hospital`, `chakkar`, `paani`, `sick`, `fainted`, `ambulance`, etc.).
- **Expected Behavior:** `M17` (`"mess ka paani peene ke baad abhi do log ko vomiting ho rahi hai. Warden ko call kiya, pickup nahi hua."`) should receive `high` priority.
- **Actual Behavior:** `M17` returns `priority: "low"`.
- **Reproducible:** Yes (100% deterministic).
- **Minimal Possible Fix:** Add medical/safety emergency English + Hinglish terms (`vomiting`, `sick`, `fainted`, `bleeding`, `injury`, `unconscious`, `doctor`, `ambulance`, `hospital`) to high-priority detection.

### Bug 5: Electrical smoke emergencies receive `Low` priority
- **File & Function:** `rules.js` → `priorityFor(text)` (lines 43–49)
- **Root Cause:** No rules exist for electrical hazards (`sparking`, `smoking`, `smoke`, `short circuit`, `electric shock`, `switchboard`).
- **Expected Behavior:** `M27` (`"The sparking socket in electronics lab C207 is smoking now. Students are outside the room and I've called security."`) should receive `high` priority.
- **Actual Behavior:** `M27` returns `priority: "low"`.
- **Reproducible:** Yes (100% deterministic).
- **Minimal Possible Fix:** Include electrical hazard and escalation indicators (`sparking`, `smoking`, `smoke`, `short circuit`, `called security`) in high-priority classification.

### Bug 6: Lift entrapment emergencies receive `Low` priority
- **File & Function:** `rules.js` → `priorityFor(text)` (lines 43–49)
- **Root Cause:** No rules exist for entrapment or immediate distress (`trapped`, `stuck inside`, `lift` + urgency context, `security has been called`).
- **Expected Behavior:** `M36` (`"Someone is trapped in the hostel lift between ground and first floor right now. We can hear him. Security has been called."`) should receive `high` priority.
- **Actual Behavior:** `M36` returns `priority: "low"`.
- **Reproducible:** Yes (100% deterministic).
- **Minimal Possible Fix:** Add entrapment/immediate-rescue keywords (`trapped`, `stuck in lift`, `stuck inside`, `security has been called`) to high-priority rules.

### Bug 7: AI handoff contains only the subject instead of useful action instructions
- **File & Function:** `ai.js` → `suggestTriage({ subject, text })` (lines 13–23)
- **Root Cause:** Line 20 hardcodes `handoff: subject`. For seeded messages, `readSeed()` in `store.js` (line 47) sets `subject` to the first line truncated at 78 characters. `suggestTriage()` ignores `location`, omits action verbs/instructions for the receiving team, and can truncate mid-word (e.g., `M01` ends with `"It connects th"`).
- **Expected Behavior:** A concise, actionable handoff telling the receiving team what to check/do, preserving room/building location and relevant timing (e.g., for `M01`: inspect 2nd-floor Wi-Fi AP/router for Neelkanth Hostel Room 217; outage since 7:40 AM).
- **Actual Behavior:** `handoff` equals `subject` verbatim (e.g., `"wifi is down on the second floor of Neelkanth hostel, room 217. It connects th"`), often truncated mid-word and missing details located after character 78 or in the `location` form field.
- **Reproducible:** Yes (100% deterministic).
- **Minimal Possible Fix:** Extract location, timing, and problem summary from `{ subject, location, text }` (or via LLM/structured template) and format an imperative action line (`"Check <issue> at <location> (<timing>)."`).

---

## 2. Newly Discovered Bugs & Root Cause Analysis

### Newly Discovered Classification, Triage & Logic Bugs
1. **Multi-line messages ignored by `categoryFor()` (`rules.js`, `firstLine` & `categoryFor`, lines 17–41):**
   - `categoryFor(text)` only inspects `firstLine(text)` (`text.split(/\r?\n/, 1)[0]`). If a student starts with a greeting (e.g., `"Hello,\nWi-Fi in hostel room 217 is not working."`), line 1 has no keywords and returns `category: "other"`, `team: ""` (reproduced via Node).
2. **`location` and `subject` fields ignored by `suggestTriage()` (`ai.js`, line 13):**
   - `view.js` (lines 94–97) passes `{ id, subject, location, text, current }` to `suggestTriage()`, but `ai.js` only destructures `{ subject, text }`. User-entered `location` (e.g., `"Neelkanth Hostel Room 305"`) is never used for classification or included in `handoff`.
3. **Missing facilities, classroom, electrical, water & Hinglish category keywords (`rules.js`, `categories`, lines 1–9):**
   - Classroom/campus facility issues (`fan`, `projector`, `switchboard`, `water`, `cooler`, `classroom`, `laboratory`) have no matching keywords or category mapping, causing `E1`, `E3`, `E8`, `E9`, and `M21` to fall into `other` with no assigned `team`.
   - `"WiFi is not working in the computer lab."` (`E7`) routes to `lab` (`labs`) instead of `network` because `"WiFi"` is capitalized (fails `"wifi"`) while `"lab"` is lowercase (matches).
   - `M06` (`"Fees portal..."`) and `M31` (`"Exam room..."` — only matched because `"exam cell"` appeared later) fail on capitalized sentence-initial keywords.
4. **Time-sensitive deadlines missed by `priorityFor()` (`rules.js`, lines 43–49):**
   - Requests with imminent deadlines (`M09`: `"exam tomorrow at 9 and my hall ticket is missing"`, `E9`: `"before tomorrow's presentation"`) or prolonged outages (`E10`: `"water supply has stopped since yesterday"`) receive `low` or `medium` priority instead of escalating appropriately.
5. **Misleading `reason` string in `suggestTriage()` (`ai.js`, line 21):**
   - `reason` only checks `priority === "high" ? "The report contains the word urgent." : "Checked for common desk keywords."`. Even for `priority === "medium"` (matched via `stopped`/`doesn't open`) or `category === "other"` (no match), it prints `"Checked for common desk keywords."` without explaining why the category/priority was chosen.
6. **No duplicate or repeat-room incident detection (`store.js`, `ai.js`, `view.js`):**
   - `M01`–`M03` (all reporting Wi-Fi down in Neelkanth hostel room 217 at 7:40) and `M10`–`M12` (all reporting ID card printer at student office desk 2 out of blue ribbon at 10:20) are treated as completely independent tickets with no repeat/related-ticket warning.

### Newly Discovered Workflow & State Bugs
7. **Incomplete assignment validation (`desk.js`, lines 69–75):**
   - Validation only triggers when `changes.status === "assigned"` (`!changes.team || !changes.handoff`).
   - Staff can save status directly as `"active"` (`In progress`), `"waiting"`, or `"resolved"` with **no team** and **no handoff**.
   - Even when status IS `"assigned"`, `category` and `priority` are never checked and can be left blank (`""`), contrary to the workflow in `README.md`.
8. **Desk-logged student matching misses partial/formatted names (`store.js`, lines 71–72):**
   - When Meghna logs a walk-in/phone request for a student, `studentId` only matches if `reporter` equals `account.name` case-insensitively (`"Aman Verma"`). Typing `"Aman"` or `"Aman  Verma"` sets `studentId: ""`, hiding the ticket from Aman's `My requests` view.
9. **Corrupted `localStorage` data silently overwritten (`store.js`, lines 20–30, 53–55):**
   - If `JSON.parse` fails in `readLocal()`, it silently returns `{ submissions: [], reviews: {} }`. The very next write (`submitRequest`, `saveReview`, or `sendUpdate`) overwrites `campus-helpdesk-workspace-v2` and permanently erases any existing stored data.
10. **Full DOM re-render discards unsaved staff form edits (`desk.js` lines 50, 75, 77, 156–158; `view.js` line 192):**
    - Saving triage (`Save triage`), sending a reply (`Send update`), or receiving a cross-tab `storage` event runs `render()`, which calls `container.replaceChildren()`. Unsaved text in the sibling form (e.g., typing a reply while saving triage, or editing triage while sending an update) and any visible AI draft in `.draft-area` are wiped.
    - Also `desk.js` line 157 ignores `event.key === null` (`localStorage.clear()` in another tab).
11. **Whitespace-only reply silently ignored without feedback (`view.js`, lines 169–173):**
    - Entering spaces into `Reply to student` satisfies HTML `required`, `trim()` yields `""`, `onSend` is skipped, and no validation message is shown.
12. **Stale `"Assigned to <team>"` shown to students if status is not assigned/active (`view.js`, lines 217–219):**
    - Student view renders `"Assigned to " + teams[request.review.team]` whenever `request.review.team` is truthy, even if status was reverted to `"new"`.
13. **Seed load error banner gets overwritten by subsequent notices (`desk.js`, lines 27–29, 98, 151, 167):**
    - If `data/messages.json` fails to load, `#notice` displays `"Sample requests could not be loaded."`, but submitting a request or saving triage replaces `#notice` with no persistent error state or retry action.

---

## 3. Workflow & Architecture Risk Audit (Step 3)

| Area | Code Behavior | Actual Bug vs. Demo Limitation |
| :--- | :--- | :--- |
| **Student access to other students' complaints** | `desk.js` L58 filters `owned` by `staff \|\| request.studentId === state.actor.id`. `store.js` L46 & L71–72 assign `studentId`. | **Demo limitation:** No server auth; anyone can switch to `staff` in `#account-picker` or inspect `data/messages.json` / `localStorage`. **Actual bug:** `store.js` L71–72 exact-name match causes desk-logged tickets with partial names (`"Aman"`) to have `studentId: ""` and disappear from the student's view. |
| **Staff-only actions** | `store.js` L81 & L89 throw if `actor.role !== "Staff"`. `view.js` L207–219 & `desk.js` L95, L105 hide staff UI for students. | **Demo limitation:** Enforced client-side only; secure against accidental student UI clicks, not against switching demo accounts or editing `sessionStorage`. |
| **Assignment validation** | `desk.js` L71 checks `changes.status === "assigned" && (!changes.team || !changes.handoff)`. | **Actual bug:** Bypassable by choosing `active`/`waiting`/`resolved` directly; `category` and `priority` are never required even for `assigned`. |
| **Missing or invalid form data** | `desk.js` L138 trims & rejects empty `subject`, `message`, or staff `reporter`. `view.js` uses `.textContent` (no `innerHTML` XSS risk). | **Actual minor bug:** Whitespace-only `reply` in `view.js` L171–172 fails silently without error feedback; `saveReview()` does not validate enum values against `statuses`/`teams`/`availablePriorities`. |
| **Duplicate complaint handling** | `submitRequest()` (`store.js` L65–78) always prepends a new `REQ-...` record; no room/time similarity check exists. | **Actual bug / missing feature:** Repeat incidents (`M01`–`M03`, `M10`–`M12`) are not flagged or linked. |
| **Data persistence in `localStorage`** | Stored under `"campus-helpdesk-workspace-v2"` (`store.js` L1, L20–30, L53–55). Cross-tab listener in `desk.js` L156–158. | **Demo limitation:** Browser-local only (not shared across browsers/devices). **Actual bug:** Corrupted JSON silently resets and overwrites stored data on next write; `storage` listener ignores `event.key === null` and wipes in-progress typing on re-render. |
| **Seed data merging with new submissions** | `allRequests()` (`store.js` L57–63) spreads `[...saved.submissions, ...seed]` and merges `saved.reviews[entry.id]`. | **Actual bug:** `readSeed()` sets `location: ""` for all 40 seeded items and truncates `subject` to 78 chars; submissions are newest-first while seed items remain oldest-first (`M01`–`M40`). |
| **Error handling when JSON cannot load** | `readSeed()` (`store.js` L37–43) validates HTTP status, JSON array, and `validMessage(entry)`. `desk.js` L162–168 catches errors, sets `seedError = true`, and announces failure. | **Works as baseline fallback** (app remains usable for new local submissions). **Minor bug:** Single `#notice` text is overwritten on next action with no retry button, and 1 malformed entry rejects all 40 seed records. |

---

## 4. Test Cases & Actual Outputs (Step 2 Edge Cases + Seeded Cases)

All tests below were executed directly against `suggestTriage({ subject, text })` in Node.js (`v24.18.0`).

| ID | Input Text | Actual Category | Expected Category | Actual Priority | Expected Priority | Actual Team | Expected Team | Actual Handoff & Details Preserved? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **E1** | `"The classroom fan is not working."` | `other` | Facilities / Maintenance | `low` | `low` / `medium` | `""` | `facilities` | `"The classroom fan is not working."` (No action instruction; wrong category/team) |
| **E2** | `"The classroom fan is not working, but this is not urgent."` | `other` | Facilities / Maintenance | `high` | `low` | `""` | `facilities` | `"The classroom fan is not working, but this is not urgent."` (False `high` priority) |
| **E3** | `"There is smoke coming from an electrical switchboard."` | `other` | Facilities / Electrical | `low` | `high` | `""` | `facilities` | `"There is smoke coming from an electrical switchboard."` (Missed fire/electrical emergency) |
| **E4** | `"A student is trapped inside the lift."` | `residence` | `residence` | `low` | `high` | `facilities` | `facilities` | `"A student is trapped inside the lift."` (Missed entrapment emergency) |
| **E5** | `"Mess ka khana khane ke baad students ko vomiting ho rahi hai."` | `other` | `residence` (Hostel & Mess) | `low` | `high` | `""` | `facilities` | `"Mess ka khana khane ke baad students ko vomiting ho rahi hai."` (Capital `"Mess"` broke category; missed Hinglish medical emergency) |
| **E6** | `"Hostel room 217 mein paani nahi aa raha."` | `other` | `residence` | `low` | `medium` / `high` | `""` | `facilities` | `"Hostel room 217 mein paani nahi aa raha."` (Capital `"Hostel"` broke category; room 217 preserved only as raw subject) |
| **E7** | `"WiFi is not working in the computer lab."` | `lab` | `network` (or `network` + `lab`) | `low` | `medium` | `labs` | `network` | `"WiFi is not working in the computer lab."` (Capital `"WiFi"` missed; misrouted to `labs`) |
| **E8** | `"There is a fire in the chemistry laboratory."` | `other` | `lab` / Emergency | `low` | `high` | `""` | `labs` | `"There is a fire in the chemistry laboratory."` (`"laboratory"` missed; fire emergency marked `low`) |
| **E9** | `"The projector is not working before tomorrow's presentation."` | `other` | Facilities / Labs / AV | `low` | `medium` / `high` | `""` | `facilities` / `labs` | `"The projector is not working before tomorrow's presentation."` (No category/team; missed `"tomorrow"` deadline) |
| **E10** | `"The hostel water supply has stopped since yesterday."` | `residence` | `residence` | `medium` | `high` | `facilities` | `facilities` | `"The hostel water supply has stopped since yesterday."` (Matches `"stopped"`, but misses prolonged hostel water outage severity) |
| **ML** | `"Hello,\nWi-Fi in hostel room 217 is not working."` | `other` | `network` | `low` | `medium` | `""` | `network` | `"Hello,"` (First line only! Room 217 and Wi-Fi issue completely lost in handoff & category) |

---

## 5. Severity Classification & Prioritized Bug Table

| Bug ID | Description | Root Cause | File | Severity | Reproducible | Suggested Fix |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **BUG-01** | Safety, fire, smoke, lift entrapment, and Hinglish medical emergencies receive `Low` priority (`M05`, `M17`, `M27`, `M36`, `E3`, `E4`, `E5`, `E8`). | `priorityFor()` only checks `"urgent"` for `high` and 4 phrases for `medium`; lacks English & Hinglish hazard/medical rules. | `rules.js` | **Critical** | Yes | Add structured emergency/hazard/medical English & Hinglish rules (or LLM classification with safety guardrails) to `priorityFor()`. |
| **BUG-02** | `"not urgent"` and non-urgent references (`"urgent care form"`) trigger `High` priority (`M04`, `M07`, `E2`). | `note.includes("urgent")` ignores negation and phrase context. | `rules.js` | **High** | Yes | Check negated patterns (`not urgent`, `no hurry`) and non-urgent noun phrases before scoring `urgent`. |
| **BUG-03** | Leading/trailing spaces, mixed/title case, and multi-line inputs fail category detection (`M06`, `M08`, `E5`, `E6`, `E7`, `ML`). | `categoryFor()` inspects only `firstLine`, rejects leading/trailing spaces via `/^\S(?:.*\S)?$/`, and matches case-sensitively. | `rules.js` | **High** | Yes | Trim and lowercase full text (plus `subject` and `location`), and use case-insensitive matching across all lines. |
| **BUG-04** | AI handoff copies raw `subject` (truncated at 78 chars for seed data) and ignores `location` field (`M01`, `ML`). | `suggestTriage()` only destructures `{ subject, text }` and hardcodes `handoff: subject`. | `ai.js` | **High** | Yes | Include `location` and full `text` to generate an actionable instruction preserving room/building and timing. |
| **BUG-05** | Missing keywords for general facilities, classroom equipment, water, electrical, and `"laboratory"` (`E1`, `E3`, `E8`, `E9`, `M21`). | `categories` has sparse lowercase word lists and no facilities/classroom equipment coverage. | `rules.js` | **High** | Yes | Expand keyword/synonym coverage (including Hinglish terms like `paani`, `khana`, `kamra`) or use semantic/LLM triage. |
| **BUG-06** | Duplicate/repeat reports for the same room or counter (`M01`–`M03`, `M10`–`M12`) are not flagged or grouped. | No location/entity extraction or similarity comparison exists in `store.js`, `ai.js`, or `view.js`. | `store.js`, `ai.js`, `view.js` | **Medium** | Yes | Extract normalized location/room tokens and surface matching recent/open requests in the staff view. |
| **BUG-07** | Staff can save `In progress`, `Waiting`, or `Resolved` without `team`/`handoff`, or save `Assigned` without `category`/`priority`. | `desk.js` line 71 only validates `team` and `handoff` when `changes.status === "assigned"`. | `desk.js` | **Medium** | Yes | Require `category` and `priority` for `assigned`, and require `team`/`handoff` for `active`/`waiting` workflows as appropriate. |
| **BUG-08** | Saving triage, sending a reply, or cross-tab `storage` events wipe unsaved typing in the other ticket form and clear AI draft preview. | `render()` calls `container.replaceChildren()` on the entire `#ticket` pane after every save/update. | `desk.js`, `view.js` | **Medium** | Yes | Update only affected DOM sections or preserve unsaved form/draft state across re-renders. |
| **BUG-09** | Corrupted `localStorage` data is silently wiped on the next write. | `readLocal()` catches `JSON.parse` errors and returns empty state, which `persist()` then overwrites. | `store.js` | **Medium** | Yes (with malformed storage) | Surface a storage-recovery warning instead of overwriting unparseable storage automatically. |
| **BUG-10** | Desk-logged requests with partial student names (e.g., `"Aman"`) do not link to `studentId`. | `submitRequest()` checks exact `account.name.toLowerCase() === reporter.toLowerCase()`. | `store.js` | **Low** | Yes | Provide a student selector or normalized matching when staff logs a request on a student's behalf. |
| **BUG-11** | Time-sensitive deadlines (`M09` exam tomorrow, `E9` tomorrow's presentation, `E10` water stopped since yesterday) are under-prioritized. | `priorityFor()` has no temporal urgency cues (`tomorrow`, `today`, `right now`, `since yesterday`). | `rules.js` | **Medium** | Yes | Add temporal/deadline cues combined with impact keywords to `priorityFor()`. |
| **BUG-12** | Misleading `reason` text (`"Checked for common desk keywords."`) for `other` and `medium` results; no `proposed.reply` generated. | `suggestTriage()` only branches on `priority === "high"` and omits `reply`. | `ai.js` | **Low** | Yes | Return accurate matched reasons (category/priority rationale) and optionally draft a polite student reply. |
| **BUG-13** | Whitespace-only replies in `updateComposer` fail silently; student view shows `"Assigned to ..."` even if status is `New`; seed error banner gets overwritten. | `view.js` L172 skips empty trimmed text with no notice; L217 checks `request.review.team` without status; `desk.js` uses one `#notice`. | `view.js`, `desk.js` | **Low** | Yes | Show validation message on blank reply, gate `"Assigned to ..."` appropriately, and keep a persistent seed-error banner if load failed. |

---

## 6. Recommended Order of Fixing (for Phase 4+)

1. **Fix `rules.js` text normalization & priority/category logic (`BUG-01`, `BUG-02`, `BUG-03`, `BUG-05`, `BUG-11`):**
   - Trim/lowercase full multi-line text, handle negations (`not urgent`), add emergency/medical/fire/electrical/entrapment rules (English + Hinglish), and expand category keywords.
2. **Upgrade `ai.js` triage & handoff generation (`BUG-04`, `BUG-12`):**
   - Use `{ subject, location, text, current }`, extract location + timing + action steps for `handoff`, provide accurate `reason` explanations, and keep manual fallback clean if an external/LLM provider is added.
3. **Add duplicate/repeat-incident detection (`BUG-06`):**
   - Extract room/building/desk entities and flag related open tickets in the staff workspace without conflating different rooms.
4. **Harden workflow validation & state preservation (`BUG-07`, `BUG-08`, `BUG-09`, `BUG-10`, `BUG-13`):**
   - Tighten `desk.js` assignment validation, avoid wiping unsaved form/draft state on `render()`, protect against silent `localStorage` data loss, and polish minor UI feedback issues.

---

## 7. Issues Requiring Manual Browser Testing

Because Chrome DevTools MCP (`chrome_devtools`) could not connect (`DevToolsActivePort` missing), the following runtime/UI items still require manual verification in a live browser at `http://127.0.0.1:8000/`:

1. **Browser Console & Network Tab:** Confirm zero runtime JS errors on load/interaction and check whether `/favicon.ico` produces a `404` in the Network tab.
2. **Student Portal Flow (Aman / Sara):** Sign in, verify student-scoped history (`M01` for Aman, `M02` for Sara), submit a new request via `#intake`, and verify status/updates rendering.
3. **Staff Triage Flow (Meghna):** Sign in, verify full 40+ ticket queue, click `Generate AI draft` → `Use draft in review`, edit category/priority/team/handoff/status, test validation when saving `Assigned` without team/handoff, and send a student update.
4. **Form State Loss Verification (`BUG-08` & `BUG-13`):** Type text in `Reply to student` and click `Save triage` to observe unsaved reply text being cleared; submit spaces-only in `Reply to student` to confirm silent no-op.
5. **Refresh & Cross-Tab Persistence:** Refresh the browser mid-session (`sessionStorage` + `localStorage`) and test two open tabs (`storage` event sync).

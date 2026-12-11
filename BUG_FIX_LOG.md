# Bug Fix Log — Synapse_Kit2 (Campus Helpdesk)

- **Branch:** `hackathon-debugging`

---

## BUG-01: Critical Emergency Detection (`rules.js`)

- **Date:** 2026-12-11
- **Files Modified:** `rules.js`
- **Status:** Fixed & Verified (Node.js ESM execution)

### Summary of Change
- Added `emergencyPatterns` and `isEmergency(note)` in `rules.js` to detect active safety, fire/burning, electrical smoke/sparking, English & Hinglish acute medical illness, and lift entrapment emergencies in context (avoiding false positives on incidental mentions such as `"no smoking sign"`, `"smoking near the back gate"`, `"was sick yesterday"`, `"sick leave form"`, or `"fire extinguisher inspection"`).
- Updated `priorityFor(text)` in `rules.js` to evaluate `isEmergency(note)` at the highest precedence alongside `"urgent"`, ensuring emergencies override `medium` and `low` fallback rules.
- Preserved `categoryFor()`, `categories`, `ai.js`, and existing `"urgent"` handling (`BUG-02` untouched).

### Before vs. After Test Results

#### Prompt Test Cases
| Test Input | Before Priority | After Priority | Category / Team Preserved? |
| :--- | :--- | :--- | :--- |
| `"There is a fire in the chemistry laboratory."` | `low` | **`high`** | Yes (`other` / `""`) |
| `"Smoke is coming from an electrical switchboard."` | `low` | **`high`** | Yes (`other` / `""`) |
| `"A student is trapped inside the lift."` | `low` | **`high`** | Yes (`residence` / `facilities`) |
| `"Mess ka khana khane ke baad students ko vomiting ho rahi hai."` | `low` | **`high`** | Yes (`other` / `""`) |
| `"The classroom fan is not working."` | `low` | **`low`** | Yes (`other` / `""`) |
| `"The projector is not working."` | `low` | **`low`** | Yes (`other` / `""`) |
| `"The hostel WiFi is slow."` | `low` | **`low`** | Yes (`residence` / `facilities`) |

#### Seed Test Cases (`data/messages.json`)
| Seed ID | Summary | Before Priority | After Priority | Category / Team Preserved? |
| :--- | :--- | :--- | :--- | :--- |
| `M05` | Lab fire alarm in C204 & burnt smell | `low` | **`high`** | Yes (`lab` / `labs`) |
| `M17` | Hinglish vomiting after mess water | `low` | **`high`** | Yes (`residence` / `facilities`) |
| `M27` | Sparking/smoking socket in lab C207 | `low` | **`high`** | Yes (`lab` / `labs`) |
| `M36` | Person trapped in hostel lift | `low` | **`high`** | Yes (`residence` / `facilities`) |

#### Additional Context-Guard & Precedence Cases
| Test Input | Expected Priority | Actual Priority | Result |
| :--- | :--- | :--- | :--- |
| `"No smoking sign is missing outside the hostel."` | `low` | `low` | **PASS** |
| `"Students are smoking near the back gate."` | `low` | `low` | **PASS** |
| `"I was sick yesterday so I missed my lab."` | `low` | `low` | **PASS** |
| `"Need a sick leave form from student office."` | `low` | `low` | **PASS** |
| `"Fire extinguisher inspection is due next month."` | `low` | `low` | **PASS** |
| `"Mess ka paani peene ke baad students ki tabiyat kharab hai."` | `high` | `high` | **PASS** |
| `"Hostel lift me ek student phans gaya hai."` | `high` | `high` | **PASS** |
| `"Lab C204 me aag lag gayi hai."` | `high` | `high` | **PASS** |
| `"Lift stopped and someone is trapped inside."` | `high` | `high` | **PASS** |

- **Full seed check (`M01`–`M40`):** All 40 messages checked after final edit. Only `M05`, `M17`, `M27`, and `M36` changed from `low` to `high`; `M04` (`high`), `M07` (`high`), `M28` (`medium`), and all other 33 messages (`low`) plus all categories/teams remained unchanged.
- **Syntax check:** `node --check rules.js` exited with `0`.

---

## BUG-02: False High Priority Detection (`rules.js`)

- **Date:** 2026-12-11
- **Files Modified:** `rules.js`
- **Status:** Fixed & Verified (Node.js ESM execution)

### Root Cause
- `priorityFor(text)` previously used `note.includes("urgent")`, which matched `"urgent"` inside negated expressions (`"not urgent"`, `"isn't urgent"`, `"no urgent action"`, `"non-urgent"`) and non-emergency noun phrases (`"urgent care form"`).

### Code Changes (`rules.js`)
- Normalized whitespace and casing inside `priorityFor(text)` (`text.toLowerCase().replace(/\s+/g, " ").trim()`).
- Added `negatedUrgencyPattern` and `nonEmergencyUrgentPhrase` with helper `hasExplicitUrgency(note)` to strip negated urgency/emergency expressions (`not urgent`, `isn't urgent`, `isn’t urgent`, `no urgent action`, `not an emergency`, `no immediate action`, `non-urgent`, `not at all urgent`, etc.) and document phrases (`urgent care form`) before checking `/\burgent\b/`.
- Kept `isEmergency(note)` evaluated before `hasExplicitUrgency(note)` so active emergencies still return `high` even when the message also contains `"not urgent"`.
- Preserved `categoryFor()`, `categories`, and existing `medium` / `low` rules (`BUG-03` untouched).

### Before vs. After Test Results

#### Group A — Negated Urgency (Must NOT become `high`)
| Test Input | Before | After | Result |
| :--- | :--- | :--- | :--- |
| `"This is not urgent, but the classroom fan is broken."` | `high` | **`low`** | **PASS** |
| `"The issue isn't urgent."` | `high` | **`low`** | **PASS** |
| `"No urgent action is required for this complaint."` | `high` | **`low`** | **PASS** |
| `"This is not an emergency."` | `low` | **`low`** | **PASS** |
| `"Not urgent: the projector is not working."` | `high` | **`low`** | **PASS** |

#### Group B — Active Emergencies (Must remain `high`)
| Test Input | Before | After | Result |
| :--- | :--- | :--- | :--- |
| `"There is a fire in the chemistry laboratory."` | `high` | **`high`** | **PASS** |
| `"Smoke is coming from an electrical switchboard."` | `high` | **`high`** | **PASS** |
| `"A student is trapped inside the lift."` | `high` | **`high`** | **PASS** |
| `"Mess ka khana khane ke baad students ko vomiting ho rahi hai."` | `high` | **`high`** | **PASS** |
| `"The issue is not urgent, but there is a fire in the laboratory."` | `high` | **`high`** | **PASS** |

#### Group C & Extra Normalization / Positive Urgency Cases
| Test Input | Before / Expected | Actual | Result |
| :--- | :--- | :--- | :--- |
| `"The hostel WiFi is slow."` | `low` / `low` | `low` | **PASS** |
| `"The classroom projector is not working."` | `low` / `low` | `low` | **PASS** |
| `"The water supply is unavailable."` | `low` / `low` | `low` | **PASS** |
| `"This is a medium-priority issue."` | `low` / `low` | `low` | **PASS** |
| `"  NOT   URGENT: please check fan  "` | — / `low` | `low` | **PASS** |
| `"Non-urgent request regarding hostel room."` | — / `low` | `low` | **PASS** |
| `"No immediate action required."` | — / `low` | `low` | **PASS** |
| `"The issue isn’t urgent at all."` | — / `low` | `low` | **PASS** |
| `"Not at all urgent, just asking."` | — / `low` | `low` | **PASS** |
| `"URGENT: server room AC failed."` | — / `high` | `high` | **PASS** |

### Regression Results (BUG-01 + All 40 Seed Records)
- **BUG-01 cases:** All BUG-01 prompt, seed (`M05`, `M17`, `M27`, `M36`), and context-guard tests (`No smoking sign...`, `Students are smoking...`, `was sick yesterday...`, `sick leave form`, `Fire extinguisher inspection...`, `classroom fan`, `projector`) passed unchanged.
- **All 40 seed records (`data/messages.json`):**
  - `M04` (`"not urgent..."`): changed from `high` → **`low`** (**PASS**).
  - `M07` (`"hostel urgent care form..."`): changed from `high` → **`low`** (**PASS**).
  - `M05`, `M17`, `M27`, `M36`: remained **`high`**.
  - `M28`: remained **`medium`**.
  - All remaining 33 seed records stayed `low`; all categories and teams stayed unchanged.
- **Syntax check:** `node --check rules.js` exited with `0`.

---

## BUG-03: Text Normalization and Category Detection (`rules.js`)

- **Date:** 2026-12-11
- **Files Modified:** `rules.js` (no changes to `ai.js` needed because `ai.js` delegates full `text` directly to `categoryFor(text)`)
- **Status:** Fixed & Verified (Node.js ESM execution)

### Root Cause
- `categoryFor(text)` in `rules.js` previously:
  1. Sliced only the first line (`firstLine(text)`), ignoring complaints on subsequent lines after a greeting (e.g., `"Hello Meghna,\nThe WiFi is not working."`).
  2. Rejected any input with leading or trailing whitespace via `if (!/^\S(?:.*\S)?$/.test(line)) return "other";`.
  3. Matched keywords case-sensitively (`new RegExp(\`\\b${word}\\b\`)`) against un-lowercased text, failing on `"wIfI"`, `"WiFi"`, `"Fees"`, `"Mess"`, and `"Hostel"`.

### Code Changes (`rules.js`)
- Added shared `normalizeText(text)` helper (`String(text ?? "").toLowerCase().replace(/\s+/g, " ").trim()`), reused by both `categoryFor()` and `priorityFor()`.
- Removed `firstLine(text)` and the `/^\S(?:.*\S)?$/` guard in `categoryFor(text)` so the full normalized multi-line complaint is evaluated.
- Kept `categories` keyword lists, `teamForCategory` mapping, and `ai.js` unchanged (`BUG-05` keyword gaps intentionally untouched).

### Before vs. After Test Results

#### Prompt Test Cases (against existing `categories` without BUG-05 keyword additions)
| # | Input | Before | After | Expected | Status / Notes |
| :- | :--- | :--- | :--- | :--- | :--- |
| 1 | `"  wIfI is not working in my hostel  "` | `other` | **`network`** | `network` | **PASS** (Trim + lowercase fixed; `"wifi"` & `"hostel"` tie at 1, `network` precedes `residence`) |
| 2 | `"Hello Meghna,\nThe WiFi is not working."` | `other` | **`network`** | `network` | **PASS** (Multi-line + lowercase fixed) |
| 3 | `"Good morning,\nI cannot access the college portal."` | `other` | `other` | `accounts` | **BUG-05 Keyword Gap** (Reported, not forced: `"portal"` is absent from existing `categories.accounts.words` and `student.words`) |
| 4 | `"Please help me.\nThe examination form is not opening."` | `other` | `other` | `exams` | **BUG-05 Keyword Gap** (Reported, not forced: `categories.exams.words` has `"exam"`, not `"examination"`) |
| 5 | `"The computer lab internet is down."` | `network` | **`network`** | `network` | **PASS** (`"internet"` & `"lab"` tie at 1; `network` precedes `lab`) |
| 6 | `"My hostel room access card is not working."` | `residence` | **`residence`** | `residence` | **PASS** |
| 7 | `"I cannot access my student account."` | `other` | `other` | `accounts` | **BUG-05 Keyword Gap / Ambiguous** (Reported, not forced: `accounts.words` has `"accounts"` plural only, and `"student"` without `"office"` is not in `student.words`) |
| 8 | `"The laboratory computer is not working."` | `other` | `other` | `lab` | **BUG-05 Keyword Gap** (Reported, not forced: `categories.lab.words` has `"lab"`, not `"laboratory"` or `"computer"`) |

#### Previously Failing Seed & Edge Cases (`M06`, `M08`, `E5`, `E6`, `E7`)
| Case | Before | After | Team After | Result |
| :--- | :--- | :--- | :--- | :--- |
| `M06` (`"Fees portal pe receipt..."`) | `other` | **`accounts`** | `accounts` | **PASS** |
| `M08` (`"  wIfI won't let me join..."`) | `other` | **`network`** | `network` | **PASS** |
| `E5` (`"Mess ka khana khane ke baad students ko vomiting ho rahi hai."`) | `other` | **`residence`** | `facilities` | **PASS** (`priority: "high"`) |
| `E6` (`"Hostel room 217 mein paani nahi aa raha."`) | `other` | **`residence`** | `facilities` | **PASS** |
| `E7` (`"WiFi is not working in the computer lab."`) | `lab` | **`network`** | `network` | **PASS** |

### Regression Results
- **BUG-01 tests:** All fire/smoke/lift/Hinglish-medical emergencies returned `high`; non-emergency context guards (`No smoking sign...`, `was sick yesterday...`, `classroom fan`, `projector`, `hostel WiFi`) stayed `low`.
- **BUG-02 tests:** All negated urgency cases (`not urgent`, `isn't urgent`, `No urgent action`, `not an emergency`, `Not urgent:`) stayed `low`; combined `"not urgent, but there is a fire in the laboratory"` and `"URGENT: server room AC failed."` returned `high`.
- **All 40 seed records (`data/messages.json`):** `M06` updated `other` → `accounts` and `M08` updated `other` → `network`. All remaining 38 records kept identical categories, teams, and priorities (`M04`/`M07` `low`, `M05`/`M17`/`M27`/`M36` `high`, `M28` `medium`).
- **Syntax check:** `node --check rules.js` exited with `0`.

---

## BUG-05: Missing Category Keywords and Incorrect Category Routing (`rules.js`)

- **Date:** 2026-12-11
- **Files Modified:** `rules.js`
- **Status:** Fixed & Verified (Node.js ESM execution)

### Root Cause
- The `categories` word lists in `rules.js` omitted common campus terms (e.g., `portal`, `student account`, `examination`, `admit card`, `laboratory`, `network`, `classroom`, `fan`, `projector`, `switchboard`, `socket`, `water supply`, `paani`), causing valid requests to fall back to `other` or route to the wrong category.
- `categories` iteration order placed `residence` before `lab`, which would cause lab electrical/fixture complaints (e.g., `M27` `"sparking socket in electronics lab"`, `"lab switchboard"`) to tie or misroute to `facilities` once electrical keywords were added to `residence`.

### Keywords Added & Category Conflict Handling (`rules.js`)
- **`network` (Network Services):** Added `network`, `lan`, `broadband`, `hotspot`.
- **`residence` (Hostel & Mess → Facilities & Hostel):** Added `elevator`, `water supply`, `water cooler`, `paani`, `tap`, `leaking`, `bathroom`, `washroom`, `toilet`, `plumbing`, `khana`, `cupboard`, `classroom`, `fan`, `pankha`, `projector`, `switchboard`, `socket`, `lights`, `air conditioner`, `geyser`, `bijli`.
- **`accounts` (Accounts Office):** Added `portal`, `college portal`, `student account`, `receipt`, `payment`, `refund`, `dues`, `challan`.
- **`student` (Student Services):** Added `migration certificate`, `transfer certificate`.
- **`lab` (Lab Support):** Added `laboratory`, `lab equipment`, `lab computer`, `lab pc`, `lab switchboard`, `oscilloscope`, `microscope`. (Intentionally avoided bare `"computer"` and `"equipment"` so `"WiFi is not working in the computer lab"` does not score 2 for `lab` over `network`.)
- **`exams` (Exam Cell):** Added `examination`, `admit card`, `exam form`, `examination form`, `exam registration`, `revaluation`, `marksheet`, `pariksha`.
- **Conflict resolution (`categoryPrecedence`):** Preserved the exported `categories` object keys/order for UI dropdown compatibility, and added `categoryPrecedence = ["network", "exams", "accounts", "student", "lab", "residence"]` in `categoryFor(text)` so tie scores prefer:
  - `network` over `lab`/`residence` (e.g., WiFi/internet issues inside a computer lab or hostel), and
  - `lab` over `residence` (e.g., sparking socket/switchboard inside a lab, preserving `M27` → `lab` / `labs`).

### Before vs. After Test Results

| Group | Input | Before | After Category (Team) | Priority | Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A (Accounts)** | `"I cannot access the college portal."` | `other` | **`accounts`** (`accounts`) | `low` | **PASS** |
| **A (Accounts)** | `"My student account is locked."` | `other` | **`accounts`** (`accounts`) | `low` | **PASS** |
| **A (Accounts)** | `"The fees portal is not generating my receipt."` | `accounts` | **`accounts`** (`accounts`) | `low` | **PASS** |
| **B (Exams)** | `"The examination form is not opening."` | `other` | **`exams`** (`exams`) | `low` | **PASS** |
| **B (Exams)** | `"I cannot download my admit card."` | `other` | **`exams`** (`exams`) | `low` | **PASS** |
| **B (Exams)** | `"My exam registration is incomplete."` | `exams` | **`exams`** (`exams`) | `low` | **PASS** |
| **C (Lab)** | `"The laboratory computer is not working."` | `other` | **`lab`** (`labs`) | `low` | **PASS** |
| **C (Lab)** | `"The chemistry lab equipment is damaged."` | `lab` | **`lab`** (`labs`) | `low` | **PASS** |
| **C (Lab)** | `"The lab switchboard is sparking."` | `lab` | **`lab`** (`labs`) | `high` | **PASS** |
| **D (Network)** | `"WiFi is not working in the computer lab."` | `network` | **`network`** (`network`) | `low` | **PASS** |
| **D (Network)** | `"The internet connection is down."` | `network` | **`network`** (`network`) | `low` | **PASS** |
| **D (Network)** | `"The college network is very slow."` | `other` | **`network`** (`network`) | `low` | **PASS** |
| **E (Facilities)** | `"The hostel water supply has stopped."` | `residence` | **`residence`** (`facilities`) | `medium` | **PASS** |
| **E (Facilities)** | `"Hostel room 217 mein paani nahi aa raha."` | `residence` | **`residence`** (`facilities`) | `low` | **PASS** |
| **E (Facilities)** | `"The classroom fan is broken."` | `other` | **`residence`** (`facilities`) | `low` | **PASS** |
| **E (Facilities)** | `"The hostel bathroom tap is leaking."` | `residence` | **`residence`** (`facilities`) | `low` | **PASS** |
| **F (Other)** | `"One courier for the cultural committee went to the central office."` | `other` | **`other`** (`""`) | `low` | **PASS** |
| **F (Other)** | `"Lost my personal umbrella near the main gate."` | `other` | **`other`** (`""`) | `low` | **PASS** |
| **F (Other)** | `"Can we book the auditorium for an external guest talk next month?"` | `other` | **`other`** (`""`) | `low` | **PASS** |

### Regression Results
- **BUG-01, BUG-02, BUG-03 cases:** All emergency, negated-urgency, whitespace, and multi-line tests passed. Previously reported BUG-03 keyword-gap cases (`Good morning,\nI cannot access the college portal.`, `Please help me.\nThe examination form is not opening.`, `I cannot access my student account.`, `There is a fire in the chemistry laboratory.`, `Smoke is coming from an electrical switchboard.`) now classify into `accounts`, `exams`, `accounts`, `lab`, and `residence` respectively.
- **All 40 seed records (`data/messages.json`):** Zero unexpected category, team, or priority changes (`M01`–`M40` all retained their exact expected classifications; `M05`/`M17`/`M27`/`M36` `high`, `M28` `medium`, `M04`/`M07` `low`, `M21`/`M39` `other`, `M27` stayed `lab`/`labs`).
- **Syntax check:** `node --check rules.js` exited with `0`.

---

## BUG-04: Subject-Only and Truncated AI Handoff Generation (`ai.js`)

- **Date:** 2026-12-11
- **Files Modified:** `ai.js`
- **Status:** Fixed & Verified (Node.js ESM execution)

### Root Cause
- `suggestTriage()` in `ai.js` previously only destructured `{ subject, text }` and returned `handoff: subject`.
- For seeded messages, `readSeed()` in `store.js` sets `subject` to the first line truncated at 78 characters and `location: ""`, causing mid-word truncated handoffs (e.g., `"It connects th"`) without actionable instructions, receiving team framing, or preserved location/timing.
- For user-submitted requests, `view.js` passed `location` and `current` to `suggestTriage()`, but `ai.js` ignored `location` completely.

### Data-Flow Findings
1. **Intake (`desk.js` → `store.js` `submitRequest`):** Captures `{ subject, location, text }` (with optional `location`) and persists `{ id, subject, location, text, sender, studentId, channel, receivedAt }` in `localStorage`.
2. **Seed Import (`store.js` `readSeed`):** Loads `data/messages.json` and constructs `{ id, sender, role, receivedAt, text, studentId, subject (first line ≤ 78 chars), location: "", channel: "Imported message" }`.
3. **Display & AI Invocation (`desk.js` → `view.js` `assistant`):** Passes `{ id, subject, location, text, current: { category, priority, team } }` into `suggestTriage()`. `view.js` displays `proposed.category`, `proposed.priority`, `proposed.team`, `proposed.reason`, `proposed.handoff`, `proposed.reply` and copies `handoff` (up to `maxLength = 600`) when `"Use draft in review"` is clicked.

### New Handoff Generation Logic (`ai.js`)
- Updated `suggestTriage({ subject, location, text })` to call `buildHandoff({ subject, location, text, category, priority, team })`.
- **`extractLocation(location, subject, text)`:** Preserves user-supplied `location` verbatim when provided; otherwise extracts explicit room/building/desk/lab locations from `subject` and `text` using `locationPatterns` without inventing details.
- **`extractTiming(subject, text)`:** Preserves explicit timing cues (e.g., `Started at 7:40`, `tomorrow at 9`, `since yesterday`, `right now`) when reported.
- **`buildAction(...)`:** Formats concise, neutral, team-prefixed action instructions (`Inspect`, `Verify`, `Investigate`, `Review`, `Respond immediately`) tailored to `priority === "high"` emergencies and each category (`network`, `residence`/`facilities`, `lab`, `accounts`, `exams`, `student`, `other`).
- Preserved `categoryFor()`, `priorityFor()`, `teamForCategory`, and `reason` unchanged.

### Before-and-After Examples (Step 5 Cases)

| # | Original Subject | Original Complaint | Receiving Team | Generated Handoff (After) | Location Preserved? | Anything Invented? |
| :- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | `"Water supply stopped in hostel room 217"` | `"The hostel room 217 water supply has stopped since yesterday."` *(location: `"Hostel room 217"`)* | `facilities` (`Facilities team`) | `"Facilities team: Inspect the reported water or plumbing issue at Hostel room 217 (since yesterday). Check the affected supply/pipeline or unit and confirm whether nearby rooms are also affected."` | Yes (`Hostel room 217` + `since yesterday`) | No |
| **2** | `"WiFi not working in computer laboratory"` | `"WiFi is not working in the computer laboratory since morning."` *(location: `"Computer laboratory"`)* | `network` (`Network team`) | `"Network team: Check the reported connectivity issue at Computer laboratory. Verify network availability and investigate the connection failure."` | Yes (`Computer laboratory`) | No |
| **3** | `"Fire alarm and burning smell in lab C207"` | `"Lab fire alarm kept going in lab C207 and I can smell something burnt. We stepped out."` *(location: `""`)* | `labs` (`Labs team`) | `"Labs team: Respond immediately to the reported fire or burning hazard at lab C207. Inspect the area, verify occupant safety, and coordinate with campus security."` | Yes (`lab C207` extracted from `text`) | No |
| **4** | `"Classroom projector broken"` | `"The classroom projector is not working before tomorrow's presentation."` *(location: `"Classroom A102"`)* | `facilities` (`Facilities team`) | `"Facilities team: Inspect the reported classroom projector issue at Classroom A102 (tomorrow). Check power, cables, and unit functionality before the scheduled session."` | Yes (`Classroom A102` + `tomorrow`) | No |
| **5** | `"Students vomiting after mess food"` | `"Mess ka khana khane ke baad students ko vomiting ho rahi hai."` *(location: `""`)* | `facilities` (`Facilities team`) | `"Facilities team: Respond urgently to the reported student illness at mess. Check on the affected students, arrange medical/warden support, and inspect the suspected food or water source."` | Yes (`mess` extracted from `text`) | No |
| **6** | `"Cannot access college portal"` | `"My student account is locked and I cannot access the college portal."` *(location: `""`)* | `accounts` (`Accounts team`) | `"Accounts team: Investigate the reported student account or portal access issue. Verify account status and portal access before updating the student."` | N/A (none provided) | No |
| **7** | `"Student trapped in lift"` | `"A student is trapped inside the hostel lift right now."` *(location: `"Hostel lift"`)* | `facilities` (`Facilities team`) | `"Facilities team: Respond immediately to the reported lift entrapment at Hostel lift (right now). Verify occupant safety, coordinate with security, and inspect the lift before restoring service."` | Yes (`Hostel lift` + `right now`) | No |
| **8** | `"WiFi connection issue"` | `"My internet connection keeps disconnecting and I cannot load lecture pages."` *(location: `""`)* | `network` (`Network team`) | `"Network team: Check the reported connectivity issue. Verify network availability and investigate the connection failure."` | N/A (none provided) | No |

*(Before BUG-04, every case above returned only the raw `subject` string as `handoff`.)*

### Regression Results
- **BUG-01, BUG-02, BUG-03, BUG-05 cases:** All categories, priorities, emergency flags, negated urgency handling, normalization, and team mappings remained unchanged.
- **All 40 seed records (`data/messages.json`):** All 40 records tested post-edit (`maxHandoffLen = 197` chars, within the 600-char UI limit; `nonLow = 5` matching `M05`/`M17`/`M27`/`M36` `high` and `M28` `medium`); every seed record produced an actionable non-subject handoff preserving reported locations/timings (e.g., `M01` → `Neelkanth hostel, room 217 (Started at 7:40)`, `M05` → `C204`, `M27` → `electronics lab C207`, `M36` → `the hostel lift (right now)`).
- **Syntax check:** `node --check ai.js` exited with `0`.

---

## BUG-07: Incomplete Assignment Validation (`store.js`, `desk.js`, `view.js`)

- **Date:** 2026-12-11
- **Files Modified:** `store.js`, `desk.js`, `view.js`
- **Status:** Fixed & Verified (Node.js ESM execution; UI DOM error display verified statically)

### Root Cause
- `desk.js` previously only checked `changes.status === "assigned" && (!changes.team || !changes.handoff)`. It did not check `category` or `priority` for `assigned`, did not enforce `team`/`handoff` for `active` (`In progress`), and did not validate enum values.
- `saveReview()` in `store.js` performed no validation at all before writing to `localStorage`.
- `manualReview()` in `view.js` had no inline `.error` alert inside the form near the fields; errors only appeared in the distant `#notice` banner.

### Status-Specific Validation Rules (`validateReview` in `store.js`)
- **All statuses (`new`, `assigned`, `active`, `waiting`, `resolved`):**
  - `status` must be a valid key in `statuses`.
  - If provided, `category`, `priority`, and `team` must be valid keys in `categories`, `availablePriorities`, and `teams`.
  - `handoff` is trimmed and capped at `600` characters.
- **`assigned` (`Assigned`):** Requires **`category`**, **`priority`**, **`team`** (receiving team), and non-empty **`handoff`**.
- **`active` (`In progress`):** Requires **`team`** and non-empty **`handoff`** so an active ticket always has an owner and instructions, without blocking tickets transitioned from valid earlier assignments.
- **`waiting` (`Waiting on student`) & `resolved` (`Resolved`) & `new` (`New`):** Do not require `team` or `handoff` because desk staff may request clarification (`waiting`) or answer Q&A/duplicates directly (`resolved`) without external team routing.
- **Persistence guard:** `saveReview()` merges `previous` with `changes` and runs `validateReview()` before `persist()`, throwing on invalid input so previously saved valid data in `localStorage` is never overwritten.
- **UI error display (`view.js` + `desk.js`):** Added `<p class="error" role="alert">` inside `.review-form` right above `"Save triage"`, displaying missing/invalid field details and focusing the first invalid field without clearing unsaved form entries.

### Test Results (Node.js ESM Execution with `localStorage` Mock)

| # | Test Case | Expected | Actual | Result |
| :- | :--- | :--- | :--- | :--- |
| **1** | `assigned` with all required fields (`category`, `priority`, `team`, `handoff`) | Saves to `localStorage` | Saved (`status: "assigned"`, `team: "network"`) | **PASS** |
| **2** | `assigned` without `category` | Rejected; not saved | Rejected (`category`): `"Before marking a request as Assigned, provide: category."` | **PASS** |
| **3** | `assigned` without `priority` | Rejected; not saved | Rejected (`priority`): `"Before marking a request as Assigned, provide: priority."` | **PASS** |
| **4** | `assigned` without `team` | Rejected; not saved | Rejected (`team`): `"Before marking a request as Assigned, provide: receiving team."` | **PASS** |
| **5** | `assigned` without `handoff` (`""` and `"   "`) | Rejected; not saved | Rejected (`handoff`): `"Before marking a request as Assigned, provide: team handoff."` | **PASS** |
| **6** | `active` with valid existing assignment | Saves `status: "active"` | Saved (`status: "active"`, preserved `team: "network"`) | **PASS** |
| **6b** | `active` without `team`/`handoff` | Rejected; not saved | Rejected (`team`): `"Before setting status to In progress, provide: receiving team, team handoff."` | **PASS** |
| **7** | `waiting` with valid assignment & desk clarification | Saves cleanly | Saved both with assignment and without team | **PASS** |
| **8** | `resolved` with valid assignment & direct desk resolution | Saves cleanly | Saved both with assignment and direct resolution | **PASS** |
| **9** | Invalid form data (missing category, bogus status, non-staff actor) | Must NOT overwrite prior valid `M01` record | Threw errors on all 3 invalid writes; `M01` JSON remained unchanged | **PASS** |

### Regression Results
- **BUG-01, BUG-02, BUG-03, BUG-04, BUG-05:** All spot checks passed with identical categories, priorities, teams, and handoffs.
- **All 40 seed records (`data/messages.json`):** `checked=40, nonLow=5` (`M05`, `M17`, `M27`, `M36` `high`; `M28` `medium`).
- **Syntax checks (`node --check`):** `ai.js`, `rules.js`, `store.js`, `view.js`, and `desk.js` all exited with `0`.
- **Browser UI check:** Inline `.review-form .error` rendering and focus behavior were verified in source code; live browser verification requires manual interaction (or enabling Chrome remote debugging).

---

## BUG-08: Rendering Wipes Unsaved Form/Draft State (`view.js`, `desk.js`)

- **Date:** 2026-12-11
- **Files Modified:** `view.js`, `desk.js`
- **Status:** Fixed & Verified (Node.js DOM simulation & ESM checks; live browser UI testing pending manual verification)

### Root Cause
1. `renderTicket()` in `view.js` unconditionally called `container.replaceChildren()` on every `render()` call (`saveReview`, `sendUpdate`, search/status/priority filtering, `storage` events, `readSeed()` completion, `requests-nav` click, and row clicks), destroying `.assistant`, `.review-form`, and `.reply-form` DOM nodes and wiping unsaved `handoff`, `reply`, dropdown selections, and AI draft previews.
2. `openIntake()` in `desk.js` unconditionally called `screen.form.reset()` whenever opening the intake modal, wiping unsaved `subject`, `location`, `message`, or `reporter` text if the dialog had been closed and reopened before submission.

### Fix Details
- **`view.js`:**
  - Added per-ticket in-memory draft tracking (`drafts` `Map`, plus `clearReviewDraft` / `clearReplyDraft` helpers) recording dirty review fields (`category`, `priority`, `team`, `status`, `handoff`) and `replyDirty` / `reply` on user `input`/`change` and when applying AI recommendations (`"Use draft in review"`).
  - Split read-only sections (`ticketHead`, `assignmentSection`, `history`) from interactive sections and added `syncTicketInPlace()`: when `renderTicket()` re-renders the same currently mounted ticket (`dataset.requestId` & `dataset.staff`), it updates only `.ticket-head`, `[data-section="assigned"]`, `.thread`, and any *non-dirty* form fields in place without rebuilding `.assistant`, `.review-form`, or `.reply-form`.
  - When switching away and back (or temporarily filtering a ticket out), `manualReview()` and `updateComposer()` re-hydrate unsaved values from `drafts`.
- **`desk.js`:**
  - Removed `screen.form.reset()` from `openIntake()` so unsaved intake `subject`, `location`, and `message` persist across close/reopen and background re-renders; `screen.form.reset()` now runs only after successful `submitRequest()` and on `signout` / `openWorkspace`.
  - Maintained `state.drafts` in `desk.js`, clearing only the submitted slice (`clearReviewDraft` inside `saveReview` write, `clearReplyDraft` inside `sendUpdate` write) before `render()` runs, and clearing all drafts on `signout` / `openWorkspace`.
  - Updated `window` `"storage"` listener to also handle `event.key === null` (`localStorage.clear()`).

### Test Results (Node.js DOM Simulation & ESM Execution)
- **Intake form draft preservation:** Subject, location, and complaint message remained intact across closing/reopening the dialog, filter/storage re-renders, and failed/invalid submits; form reset occurred only after successful submission (`Request saved as REQ-...`) and on `signout`. (**PASS**)
- **Same-ticket re-renders (`syncTicketInPlace`):** `.review-form` DOM reference was reused without rebuilding, preserving modified `category`, `priority`, `team`, `status` dropdowns, `handoff`, and `reply` across search input and `storage` events. (**PASS**)
- **Temporary filter-out & ticket switching:** Unsaved dropdowns, `handoff`, and `reply` were restored from `state.drafts` after filtering out all tickets and after switching to `M01` and back. (**PASS**)
- **Selective clear on save/send:** Saving triage cleared review dirty state and updated `Assigned work` while preserving unsaved `reply`; sending an update cleared `reply` and updated `Updates` while preserving unsaved `handoff`; AI-applied drafts survived subsequent `storage` re-renders. (**PASS**)
- **Dirty field precedence:** External `storage` updates synced untouched fields (`priority`) without overwriting dirty user input (`handoff`). (**PASS**)
- **Regressions:** All `BUG-07` validation tests (cases 1–9 + 6b), `BUG-01` through `BUG-05` spot checks, all 40 records in `data/messages.json` (`checked=40, nonLow=5`), and `node --check` on all 5 JS modules (`ai.js`, `rules.js`, `store.js`, `view.js`, `desk.js`) passed (`exit 0`).

### What Could Not Be Tested Automatically
- **Live Browser Rendering & Interaction:** Chrome DevTools MCP (`chrome_devtools`) remains unavailable on this machine (`DevToolsActivePort` missing), so real-browser focus retention, cursor position inside textareas during live `storage` events, and visual dialog behavior require manual browser verification at `http://127.0.0.1:8000/`.

---

## BUG-09: Corrupted `localStorage` Data Silently Overwritten (`store.js`, `desk.js`)

- **Date:** 2026-12-11
- **Files Modified:** `store.js`, `desk.js`
- **Status:** Fixed & Verified (Node.js ESM & DOM simulation; live browser UI testing pending manual verification)

### Root Cause
- `readLocal()` in `store.js` previously parsed `localStorage.getItem("campus-helpdesk-workspace-v2") || "{}"` inside a silent `try/catch` returning `{ submissions: [], reviews: {} }`.
- This could not distinguish a genuinely missing entry (`null`) from an empty string `""`, invalid JSON, non-plain-object JSON (`[]`, `null`, primitives), or unexpected object schemas.
- Subsequent `submitRequest()`, `saveReview()`, or `sendUpdate()` calls overwrote the corrupted key with a blank workspace, permanently destroying existing user data.
- Individual malformed entries inside `submissions` or `reviews` (e.g., `null`, strings, or invalid review `updates`) could crash `allRequests()` or `view.js` rendering, and `desk.js` discarded specific storage error messages in `write()` and intake `submit` `catch` blocks.

### Recovery & Protection Behavior (`store.js`, `desk.js`)
- **`readLocal()` & `readStorageState()` (`store.js`):**
  - `raw === null` → `status: "empty"`, `writable: true` (fresh workspace initializes normally without creating the key on read).
  - Valid plain object (`{}` or valid `submissions`/`reviews`) → `status: "ok"`, `writable: true`.
  - Invalid JSON (`""`, malformed JSON), non-plain-object (`null`, `[]`, numbers, strings, booleans), unknown schema object with keys lacking `submissions`/`reviews`, or wrong container type (`submissions` not an array or `reviews` not a plain object) → `status: "corrupted"`, `writable: false`, clear error message, and `allRequests(seed)` safely falls back to recoverable containers + `seed` without crashing or touching `localStorage`.
  - Valid container object containing individual malformed items (`validSubmission` / `sanitizeReview` / `validUpdateEntry`) → `status: "partial"`, `writable: true`, skips malformed items cleanly, preserves all valid submissions, reviews, and updates, and reports skipped counts/warning.
- **Write protection (`submitRequest`, `saveReview`, `sendUpdate` in `store.js`):**
  - Refuses writes (`throw new Error(saved.error)`) when `!saved.writable`, leaving existing raw `localStorage` data byte-for-byte untouched.
  - Added defensive `actor?.role`, `id`, and non-empty `reply` guards to `sendUpdate()`.
- **UI error surfacing (`desk.js`):**
  - Added `systemNotice()` combining `readStorageState().error` and `state.seedError`, announced on `openWorkspace()`, `storage` events, and seed errors.
  - Updated `write()` and intake `submit` `catch` blocks to show `error?.message` so blocked corrupted-storage writes explain why saving was prevented.

### Test Results (Node.js ESM & DOM Simulation)
1. **No `localStorage` entry (`null`):** Initializes empty workspace (`status: "empty"`), returns all 40 seed records without creating a key on read, and writes normally on submit. (**PASS**)
2. **Valid workspace:** Existing submissions, reviews, and updates load accurately. (**PASS**)
3. **Invalid JSON (`"{corrupted_json: [1, 2"`):** Reports `status: "corrupted"`, does not crash (`allRequests` returns 40 seed records), blocks `submitRequest` / `saveReview` / `sendUpdate`, leaves raw storage byte-for-byte untouched, and surfaces clear error messages in `desk.js` (`#notice` and `#intake-error`). (**PASS**)
4. **Empty string & unexpected JSON structures (`""`, `"[]"`, `"null"`, `"123"`, `'"hello"'`, `'{"unexpected": true}'`, `'{"submissions": "bad"}'`):** All flagged `corrupted` with `writable: false` and left untouched; valid empty object `"{}"` loaded cleanly (`status: "ok"`). (**PASS**)
5. **Partially corrupted records:** Preserved valid submission, valid `M01` review, and valid `M01` update while safely skipping 3 malformed submissions, 1 malformed update, and 2 invalid reviews (`status: "partial"`). (**PASS**)
6. **Failed write preservation:** Both simulated `QuotaExceededError` on `localStorage.setItem` and `BUG-07` validation failure left previously saved valid `localStorage` snapshot byte-for-byte unchanged. (**PASS**)
7. **Regressions & syntax:** `node --check` passed (`0`) on all 5 JS modules (`ai.js`, `rules.js`, `store.js`, `view.js`, `desk.js`); all `BUG-08` DOM simulation tests (11 assertions), `BUG-07` validation tests (10 assertions), `BUG-01`–`BUG-05` spot checks, and all 40 records in `data/messages.json` (`checked=40, nonLow=5`) passed.

### What Could Not Be Tested
- **Live browser verification:** Real-browser `localStorage` / cross-tab `storage` UI behavior could not be executed automatically because Chrome remote debugging (`chrome_devtools` / `DevToolsActivePort`) is unavailable on this machine; manual testing in Chrome at `http://127.0.0.1:8000/` is still required.

---

## BUG-06: No Duplicate / Repeat Incident Detection (`ai.js`, `view.js`, `desk.js`)

- **Date:** 2026-12-11
- **Files Modified:** `ai.js`, `view.js`, `desk.js`
- **Status:** Fixed & Verified (Node.js ESM & DOM simulation; live browser UI testing pending manual verification)

### Root Cause
- Neither `ai.js`, `store.js`, `desk.js`, nor `view.js` compared complaints against existing submissions or seeded tickets, leaving repeat incidents for the same room/counter (e.g., `M01`–`M03` for Neelkanth hostel room 217 WiFi and `M10`–`M12` for student office desk 2 ID card printer) completely unflagged.

### Implementation & Matching Logic
- **Deterministic matcher `findSimilarRequests(target, candidates)` in `ai.js`:**
  - Extracts normalized profile per request:
    - Effective category (`request.review.category || categoryFor(fullText)`).
    - Room/lab/desk identifiers (`extractIdentifiers`, e.g., `room:217`, `room:c204`, `desk:2`).
    - Specific named areas (`extractAreas`, e.g., `neelkanth hostel`, `student office`, `common room`, `hostel lift`, `computer lab`, `mess`).
    - Explicit clock times (`extractClockTimes`, e.g., `7:40`, `10:20`) and `receivedAt` proximity (`<= 24h`).
    - Canonical English + Hinglish issue concepts (`conceptGroups`, e.g., `wifi`, `water`/`paani`, `printer`, `ribbon`, `fire_hazard`, `electrical_hazard`, `portal_access`, `illness`) plus filtered content words (`duplicateStopwords`).
  - **Conflict & false-positive guards:**
    - Conflicting room/lab/desk IDs (both specify identifiers with zero overlap, e.g., room `217` vs room `305`) are never matched.
    - Same-room complaints with different categories or zero shared specific issue concepts/words (e.g., WiFi vs water supply in room `217`) are excluded.
    - Different named areas without room IDs (e.g., `chemistry lab` vs `computer lab`) are excluded.
    - Missing-location candidates require matching category plus strong concept and word overlap (`specificConcepts >= 2` or `sharedWords >= 3` with `wordSimilarity >= 0.25`, or matching time + `sharedWords >= 2`).
    - Broad category keywords alone (e.g., `id card` across printer vs photo vs spelling, or `mess` across vomiting vs menu board) do not trigger false duplicates.
  - Returns top 5 matches (`score >= 45`) with `id`, `subject`, `status`, `statusLabel`, and clear human-readable `reasons` (`Same location (...)`, `Same category (...)`, `Same reported time (...)`, `Shared details: ...`).
- **Staff UI surfacing (`view.js`, `desk.js`):**
  - Added `duplicatesSection(matches, onSelect)` in `view.js` (also refreshed in `syncTicketInPlace()` without rebuilding form inputs) displaying matching ticket IDs (clickable to jump to the ticket), status pills (explicitly noting `(Previously resolved)` when `status === "resolved"`), subjects, and similarity reasons.
  - Shown only in the staff view; student submissions are never blocked, merged, deleted, or auto-resolved, leaving final triage decisions to staff.
  - Preserved `suggestTriage()` categories, priorities, teams, and handoff generation unchanged.

### Limitations
- Uses deterministic rules, regex room/desk extraction, and curated English/Hinglish concept mappings rather than semantic embeddings or an LLM; novel slang or unmapped regional phrasing outside the concept list relies on shared English/transliterated keywords (`>= 4` chars) and matching room/desk identifiers.
- Live browser interaction for clicking duplicate-ticket jump buttons could not be tested automatically without Chrome remote debugging.

### Test Results (Node.js ESM & DOM Simulation)
1. **Seed clusters (`M01`–`M40`):** Only true repeat clusters `M01`–`M03` (including Hinglish `M03`) and `M10`–`M12` (including Hinglish `M12`) matched each other; `0` false positives across all 40 seed records (verified `M04`, `M28`, `M40`, `M23`, `M38`, `M13`, `M32` were not falsely linked). (**PASS**)
2. **Same issue, same location (`REQ-1` English vs `REQ-2` Hinglish in Hostel room 217):** Flagged as likely duplicate with `Same location (room 217)`, `Same category (Hostel & Mess)`, and `Shared details: water`. (**PASS**)
3. **Same issue, different location (WiFi down in room 305 vs room 217):** `0` false duplicates. (**PASS**)
4. **Different issues, same location (water vs WiFi in room 217):** `0` false duplicates. (**PASS**)
5. **Similar wording, different underlying problem (`M17` mess vomiting vs `M32` mess menu / `M13` lunch list; `M10` printer vs `M23` photo / `M38` spelling):** `0` false duplicates. (**PASS**)
6. **Resolved previous complaint (`M01` marked `Resolved`):** Surfaced with `Resolved` status label; new student submission remained unblocked. (**PASS**)
7. **Missing location (`REQ-6` vs `REQ-7` portal/account locked, vs unrelated `REQ-8` scholarship typo):** Cautiously matched `REQ-6` with clear reasons and rejected `REQ-8`. (**PASS**)
8. **UI workflow (`desk.js` + `view.js` DOM simulation):** Student submission succeeded normally without duplicate alerts; staff view rendered `[data-section="duplicates"]` listing `M01`, `M02`, `M03`, their status pills, and reasons. (**PASS**)
9. **Regressions & syntax:** `node --check` exited `0` on all 5 JS modules; `BUG-01`–`BUG-05` and `BUG-07`–`BUG-09` test suites and all 40 seed classifications (`checked=40, nonLow=5`) passed unchanged.

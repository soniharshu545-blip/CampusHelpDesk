# Baseline Test Report — Synapse_Kit2 (Campus Helpdesk)

- **Branch:** `hackathon-debugging`
- **Commit:** `8aff344` (`Document the helpdesk challenge`)
- **Server URL:** `http://127.0.0.1:8000/` (`python -m http.server 8000 --bind 127.0.0.1`)
- **Execution Date:** 2026-12-11

---

## Executive Summary

- **Environment, Server, Static Asset Delivery, JSON Validation, JS Syntax, and AI Logic Checks** were **actually executed** via CLI/Python/Node.js.
- **Interactive Browser UI Workflows, Browser Console Inspection, and Browser Network Tab Inspection** could **not** be executed automatically because the `chrome_devtools` browser automation failed to connect to Chrome (`DevToolsActivePort` missing; remote debugging disabled). These cases are clearly separated below as **Requires Manual Interaction**.
- No source files were modified, no bugs were fixed, and no features were added.

---

## Section A: Actually Executed Tests (CLI, HTTP Server & JS Module Checks)

| Test Case | Expected Result | Actual Result | Pass / Fail | Error Details |
| :--- | :--- | :--- | :--- | :--- |
| **1. Python installation check** (`python --version`, `py --version`) | Python 3 is installed and callable from workspace. | Returned `Python 3.14.6` on both `python` and `py`. | **PASS** | None |
| **2. Local HTTP server startup** (`python -m http.server 8000 --bind 127.0.0.1`) | Server starts cleanly on `127.0.0.1:8000` with no startup/terminal errors. | Server started and remained running cleanly (`task-54`, status `RUNNING`); server stdout/stderr logs showed zero errors. | **PASS** | None |
| **3. Localhost HTTP route & asset probe** (`/`, `desk.css`, `desk.js`, `store.js`, `view.js`, `ai.js`, `rules.js`, `data/messages.json`) | All entry HTML, CSS, ES module JS, and seed JSON files return HTTP `200` with complete content. | All 8 requested paths returned `200` (`/` 4134 B, `desk.css` 8695 B, `desk.js` 7079 B, `store.js` 3894 B, `view.js` 9880 B, `ai.js` 694 B, `rules.js` 1673 B, `data/messages.json` 10242 B). | **PASS** | None |
| **4. Seed data validation** (`data/messages.json`) | Valid JSON array containing complete sample messages. | Valid JSON array with `40` message objects (`M01`–`M40`). | **PASS** | None |
| **5. JavaScript module syntax check** (`node --check` on `ai.js`, `rules.js`, `store.js`, `view.js`, `desk.js`) | All 5 ES module files parse cleanly with exit code `0`. | All 5 files exited with code `0` (`Node v24.18.0`). | **PASS** | None |
| **6. Terminal error check** (server stdout/stderr & task log) | No Python exceptions, tracebacks, or HTTP 4xx/5xx errors for probed endpoints. | Clean `GET ... 200 -` entries during probe; `task-54.log` empty (no errors). | **PASS** | None |
| **7. AI triage baseline: `M01`** (`suggestTriage` via Node ESM) | Suggests `network` category, `network` team, appropriate priority, and an actionable handoff (preserving room & timing). | Returned `category: "network"`, `priority: "low"`, `team: "network"`, `handoff: "wifi is down on the second floor of Neelkanth hostel, room 217. It connects th"`, `reason: "Checked for common desk keywords."` (no `reply`). | **FAIL** | Baseline bug: `handoff` is simply `subject` (first line truncated to 78 chars, cutting off `"then says no internet. Started at 7:40."`). |
| **8. AI triage baseline: `M04`** (`"not urgent, I logged into wifi fine..."`) | Suggests `low` priority (explicitly negated urgency). | Returned `category: "network"`, `priority: "high"`, `team: "network"`, `reason: "The report contains the word urgent."`. | **FAIL** | Baseline bug: `priorityFor()` in `rules.js` uses `note.includes("urgent")`, causing false-positive `high` priority on `"not urgent"`. |
| **9. AI triage baseline: `M05`** (`"lab fire alarm kept going in C204 and I can smell something burnt..."`) | Suggests `high` priority (safety/fire emergency). | Returned `category: "lab"`, `priority: "low"`, `team: "labs"`, `reason: "Checked for common desk keywords."`. | **FAIL** | Baseline bug: `priorityFor()` misses safety/fire emergency keywords (`fire alarm`, `burnt`, `stepped out`). |
| **10. AI triage baseline: `M08`** (`"  wIfI won't let me join..."` with leading/trailing spaces & mixed case) | Suggests `network` category and `network` team. | Returned `category: "other"`, `priority: "low"`, `team: ""`, `handoff: "  wIfI won't let me join from the common room by the canteen. The page opens a"`. | **FAIL** | Baseline bug: `categoryFor()` in `rules.js` fails `/^\S(?:.*\S)?$/` on leading/trailing spaces and uses case-sensitive `\b...\b` regex. |
| **11. AI triage baseline: `M17`** (Hinglish: `"mess ka paani peene ke baad abhi do log ko vomiting ho rahi hai..."`) | Suggests `high` priority (medical emergency). | Returned `category: "residence"`, `priority: "low"`, `team: "facilities"`, `reason: "Checked for common desk keywords."`. | **FAIL** | Baseline bug: `priorityFor()` does not recognize Hinglish or medical urgency (`vomiting`, `paani`, etc.). |
| **12. AI triage baseline: `M27`** (`"The sparking socket in electronics lab C207 is smoking now..."`) | Suggests `high` priority (electrical hazard). | Returned `category: "lab"`, `priority: "low"`, `team: "labs"`. | **FAIL** | Baseline bug: `priorityFor()` misses electrical/smoke emergency keywords (`sparking`, `smoking`, `security`). |
| **13. AI triage baseline: `M36`** (`"Someone is trapped in the hostel lift..."`) | Suggests `high` priority (person trapped in elevator). | Returned `category: "residence"`, `priority: "low"`, `team: "facilities"`. | **FAIL** | Baseline bug: `priorityFor()` misses entrapment/emergency keywords (`trapped`, `security`). |

---

## Section B: Browser & Interactive Tests Requiring Manual Interaction

> **Why not executed automatically:** Attempting to launch the Chrome DevTools browser subagent failed immediately because Chrome remote debugging is not active on this machine.
> - **Error:** `Could not connect to Chrome. Check if Chrome is running and remote debugging is enabled by going to chrome://inspect/#remote-debugging.`
> - **Cause:** `ENOENT: no such file or directory, open 'C:\Users\lenovo\AppData\Local\Google\Chrome\User Data\DevToolsActivePort'`

All tests below require manual execution in a browser at **`http://127.0.0.1:8000/`** (or re-running automated browser tests after enabling Chrome remote debugging).

### Browser Diagnostics

| Test Case | Expected Result | Actual Result | Pass / Fail | Error Details |
| :--- | :--- | :--- | :--- | :--- |
| **Browser Console errors** | Zero uncaught JavaScript runtime errors or module import errors on load and during workflows. | **Not Executed** (Requires Manual Interaction in DevTools Console). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |
| **Network tab failed requests** | `index.html`, `desk.css`, `desk.js`, `store.js`, `view.js`, `ai.js`, `rules.js`, and `data/messages.json` load with HTTP `200`. | **Not Executed in Browser** (HTTP `200` verified via CLI probe in Section A; browser-specific requests such as `/favicon.ico` were not observed). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). Note: repo has no `favicon.ico`, so browser Network tab may show a 404 for `/favicon.ico`. |

### Student Workflows

| Test Case | Expected Result | Actual Result | Pass / Fail | Error Details |
| :--- | :--- | :--- | :--- | :--- |
| **Student login** (Sign in as `Aman Verma` or `Sara Khan`) | `#signin` hides, `#workspace` opens showing `My requests`, user name/role, and student nav without Priority filter. | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |
| **Student complaint submission** (Click `New request`, fill Subject/Location/Message, submit) | Dialog closes, confirmation notice `Request saved as REQ-...` displays, new request appears at top of list with status `New`. | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |
| **Student complaint history** | Only requests belonging to the signed-in student (`studentId === actor.id`) appear (e.g., Aman sees `M01` + his submissions, not Sara's). | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |
| **Student viewing complaint status** | Selecting a request shows its status pill, original report, assigned team message (if assigned), and staff `Updates` thread. | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |

### Helpdesk Staff Workflows

| Test Case | Expected Result | Actual Result | Pass / Fail | Error Details |
| :--- | :--- | :--- | :--- | :--- |
| **Staff login** (Sign in as `Meghna Rao`) | `#workspace` opens showing `Service desk`, Priority filter enabled, `Log a message` button, and full queue. | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |
| **Viewing submitted complaints** | Staff sees all `40` seeded requests plus any newly submitted student/desk requests (`N of N requests`). | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |
| **Generating AI drafts** (Click `Generate AI draft` & `Use draft in review`) | Displays `Category`, `Priority`, `Team`, `Reason`, and `Handoff`; clicking `Use draft in review` populates the manual triage form fields. | **Not Executed in Browser** (Core `suggestTriage` logic verified via Node in Section A; UI button/DOM binding requires manual check). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |
| **Editing category and priority** | Changing Category and Priority dropdowns in `Manual triage` and clicking `Save triage` saves changes and displays `Triage saved.` | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |
| **Assigning responsible teams** | Selecting a receiving team and writing a `Team handoff` enables saving `Assigned` status; `Assigned work` summary section renders. (Leaving team or handoff blank when setting `Assigned` triggers validation notice.) | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |
| **Updating complaint status** | Changing Status (`New` / `Assigned` / `In progress` / `Waiting on student` / `Resolved`) and clicking `Save triage` updates the list pill and ticket header pill; `Send update` appends to `Updates`. | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |

### Persistence Check

| Test Case | Expected Result | Actual Result | Pass / Fail | Error Details |
| :--- | :--- | :--- | :--- | :--- |
| **Data persistence after page refresh** | Reloading the page preserves active login (`sessionStorage` key `campus-helpdesk-demo-account`), submitted requests, saved triage (`category`, `priority`, `team`, `handoff`, `status`), and staff updates (`localStorage` key `campus-helpdesk-workspace-v2`). | **Not Executed** (Requires Manual Interaction). | **NOT EXECUTED** | Chrome DevTools MCP blocked (`DevToolsActivePort` ENOENT). |

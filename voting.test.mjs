import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const memLocal = new Map();

class FakeEl {
    constructor(tag) {
        this.tagName = tag.toUpperCase();
        this.children = [];
        this.parentNode = null;
        this.dataset = {};
        this.listeners = new Map();
        this.attributes = new Map();
        this.className = "";
        this.id = "";
        this.name = "";
        this.type = "";
        this.value = "";
        this.checked = false;
        this.required = false;
        this._text = "";
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    append(...nodes) {
        for (const n of nodes) {
            if (!n) continue;
            if (n.parentNode) n.parentNode.removeChild(n);
            n.parentNode = this;
            this.children.push(n);
        }
    }
    replaceChildren(...nodes) {
        this.children = [];
        this.append(...nodes);
    }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
    }
    addEventListener(t, fn) {
        if (!this.listeners.has(t)) this.listeners.set(t, []);
        this.listeners.get(t).push(fn);
    }
    dispatchEvent(e) {
        e.target = e.target ?? this;
        e.preventDefault = e.preventDefault ?? (() => {});
        for (const fn of this.listeners.get(e.type) ?? []) fn(e);
    }
    allDescendants() {
        const out = [];
        for (const c of this.children) out.push(c, ...c.allDescendants());
        return out;
    }
    querySelectorAll(sel) {
        return this.allDescendants().filter(e =>
            (sel.startsWith(".") && e.className.split(/\s+/).includes(sel.slice(1)))
            || (sel.startsWith('[data-section="') && e.dataset.section === sel.slice(15, -2))
            || (sel === "input[type='radio']" && e.tagName === "INPUT" && e.type === "radio"));
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}

globalThis.document = {
    createElement: tag => new FakeEl(tag),
    createElementNS: (_ns, tag) => new FakeEl(tag),
};
globalThis.localStorage = {
    getItem: k => (memLocal.has(k) ? memLocal.get(k) : null),
    setItem: (k, v) => memLocal.set(k, String(v)),
};

const {
    VOTING_STORAGE_KEY,
    castPollVote,
    createPoll,
    listCommunityVotingData,
    readVotingStorageState,
    reviewPollSuggestion,
    setPollStatus,
    suggestPollTopic,
    supportPollSuggestion,
} = await import(pathToFileURL(path.join(root, "voting.js")).href);
const { renderVotingSection } = await import(pathToFileURL(path.join(root, "voting-view.js")).href);
const { priorityFor } = await import(pathToFileURL(path.join(root, "rules.js")).href);

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

const staff = { id: "staff", name: "Meghna Rao", role: "Staff" };
const aman = { id: "aman", name: "Aman Verma", role: "Student" };
const sara = { id: "sara", name: "Sara Khan", role: "Student" };
const baseNow = Date.parse("2026-12-11T12:00:00+05:30");

// 1. Permission validation: students cannot create, close, or review polls
let blockedStudentCreate = false;
try { createPoll({ question: "Bad", options: ["A", "B"] }, aman, baseNow); } catch { blockedStudentCreate = true; }
assert(blockedStudentCreate, "1. Students blocked from creating polls");

// 2. Staff creates & publishes poll with multiple options and duration
const pollId = createPoll({
    question: "Should library reading hall stay open until midnight?",
    description: "Helps prioritize evening exam prep staffing.",
    options: ["Yes, until 12 AM", "Extend only during exam week", "Keep 10 PM closing"],
    durationDays: 5,
    location: "Central Library",
    publishNow: true,
}, staff, baseNow);

// Student before voting sees active poll without live vote percentages exposed
let amanData = listCommunityVotingData(aman, {}, baseNow);
const pBefore = amanData.polls.find(p => p.id === pollId);
assert(
    pBefore && pBefore.status === "active" && pBefore.canVote === true && pBefore.canSeeResults === false
    && pBefore.options.every(o => o.votes === null && o.percent === null),
    "2. Active poll hides tallies before student casts vote",
);

// 3. Aman votes cleanly -> sees results immediately after voting & cannot vote again
const afterVoteAman = castPollVote(pollId, "OPT-1", aman, baseNow + 60_000);
assert(
    afterVoteAman.hasVoted === true && afterVoteAman.canVote === false && afterVoteAman.canSeeResults === true
    && afterVoteAman.totalVotes === 1 && afterVoteAman.options[0].votes === 1 && afterVoteAman.options[0].percent === 100,
    "3a. Voting reveals live tallies and marks poll as voted for student",
);

let repeatBlocked = false;
try { castPollVote(pollId, "OPT-2", aman, baseNow + 120_000); } catch { repeatBlocked = true; }
assert(repeatBlocked, "3b. Repeat voting by the same account is rejected");

// Sara votes for OPT-2 -> percentages update to 50/50 and neither voter ID/choice leaks publicly!
castPollVote(pollId, "OPT-2", sara, baseNow + 180_000);
const saraView = listCommunityVotingData(sara, {}, baseNow + 200_000);
const saraPoll = saraView.polls.find(p => p.id === pollId);
assert(saraPoll.totalVotes === 2 && saraPoll.options[0].percent === 50 && saraPoll.options[1].percent === 50,
    "3c. Multiple student votes aggregate accurate totals and percentages");
const publicDump = JSON.stringify(saraView);
assert(!publicDump.includes('"aman"') && !publicDump.includes('"sara"') && !publicDump.includes("voterIds"),
    "3d. Public poll views never expose student IDs or individual voting choices");

// Stored raw record also keeps voterIds separate from options (zero per-student option history stored)
const rawStore = JSON.parse(memLocal.get(VOTING_STORAGE_KEY));
assert(Array.isArray(rawStore.polls[0].voterIds) && rawStore.polls[0].options.every(o => !Object.hasOwn(o, "voterIds")),
    "3e. Even stored polls separate participation set from option tallies cleanly");

// 4. Closing poll prevents further votes and exposes results to everyone
const closedPoll = setPollStatus(pollId, "closed", staff, baseNow + 240_000);
assert(closedPoll.status === "closed", "4a. Staff closes poll cleanly");
let closedVoteBlocked = false;
try { castPollVote(pollId, "OPT-3", { id: "rohan", role: "Student" }, baseNow + 300_000); } catch { closedVoteBlocked = true; }
assert(closedVoteBlocked, "4b. Closed poll blocks late votes");

// Archive hides from students while preserving in staff includeArchived
setPollStatus(pollId, "archived", staff, baseNow + 320_000);
assert(listCommunityVotingData(aman, {}, baseNow + 330_000).polls.length === 0, "4c. Archived polls hidden from student feed");
assert(listCommunityVotingData(staff, { includeArchived: true }, baseNow + 330_000).polls.length === 1, "4d. Staff can review archived polls");

// Expired poll duration automatically blocks votes
const expId = createPoll({ question: "Short poll", options: ["Yes", "No"], durationDays: 1 }, staff, baseNow);
let expiredBlocked = false;
try { castPollVote(expId, "OPT-1", aman, baseNow + 2 * 86_400_000); } catch { expiredBlocked = true; }
assert(expiredBlocked, "4e. Expired poll automatically closes and rejects votes past closing date");

// 5. Student topic suggestions, proposal upvoting, PII scrubbing & staff review
const sugId = suggestPollTopic({
    topic: "Add water cooler near Academic Block B call 9876543210",
    rationale: "Contact user@college.edu for details.",
    location: "Academic Block B",
}, aman, baseNow);
supportPollSuggestion(sugId, sara);
let dupSupportBlocked = false;
try { supportPollSuggestion(sugId, sara); } catch { dupSupportBlocked = true; }
assert(dupSupportBlocked, "5a. Repeat proposal support by same student is rejected");

const sugData = listCommunityVotingData(sara, {}, baseNow);
const sugItem = sugData.suggestions.find(s => s.id === sugId);
assert(sugItem.supportCount === 2 && !sugItem.topic.includes("9876543210") && !sugItem.rationale.includes("user@college.edu"),
    "5b. Proposal tracks support count accurately and scrubs phone/email PII");

let studentApproveBlocked = false;
try { reviewPollSuggestion(sugId, { decision: "approve" }, aman, baseNow); } catch { studentApproveBlocked = true; }
assert(studentApproveBlocked, "5c. Students blocked from approving poll suggestions");

const reviewed = reviewPollSuggestion(sugId, { decision: "approve", durationDays: 10 }, staff, baseNow);
assert(reviewed.suggestion.status === "approved" && Boolean(reviewed.linkedPollId),
    "5d. Staff approval turns student suggestion into a live active poll");

// 6. Voting view DOM renders cleanly for both Student and Staff
const container = new FakeEl("section");
renderVotingSection(container, { isStaff: false, data: listCommunityVotingData(aman, {}, baseNow) });
assert(container.querySelector('[data-section="voting-staff-composer"]') === null && container.querySelector('[data-section="voting-polls"]') !== null,
    "6a. Student voting UI hides staff poll composer cleanly");
renderVotingSection(container, { isStaff: true, data: listCommunityVotingData(staff, { includeArchived: true }, baseNow) });
assert(container.querySelector('[data-section="voting-staff-composer"]') !== null && container.textContent.includes("Add water cooler"),
    "6b. Staff voting UI displays poll composer and community polls");

// 7. Voting does NOT alter complaint emergency priority (BUG-01 isolated)
assert(priorityFor("The issue is not urgent.") !== "high" && priorityFor("Fire in chemistry lab") === "high",
    "7. Emergency priority rules remain strictly independent of community voting");

// 8. BUG-09 corruption protection on VOTING_STORAGE_KEY
const corruptRaw = "{corrupt_voting";
memLocal.set(VOTING_STORAGE_KEY, corruptRaw);
const corruptState = readVotingStorageState();
let writeBlockedOnCorrupt = false;
try { createPoll({ question: "Blocked", options: ["X", "Y"] }, staff, baseNow); } catch { writeBlockedOnCorrupt = true; }
assert(corruptState.writable === false && writeBlockedOnCorrupt && memLocal.get(VOTING_STORAGE_KEY) === corruptRaw,
    "8. Corrupted voting storage never overwritten silently");

console.log(`ALL COMMUNITY VOTING TESTS PASSED (${passed} assertions, 0 failed).`);

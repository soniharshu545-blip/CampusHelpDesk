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
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
    }
    addEventListener(t, fn) {
        if (!this.listeners.has(t)) this.listeners.set(t, []);
        this.listeners.get(t).push(fn);
    }
    allDescendants() {
        const out = [];
        for (const c of this.children) out.push(c, ...c.allDescendants());
        return out;
    }
    querySelector(sel) {
        return this.allDescendants().find(e =>
            sel.startsWith('[data-section="') && e.dataset.section === sel.slice(15, -2)) ?? null;
    }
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
    EXCHANGE_STORAGE_KEY,
    completeHelpExchangeRequest,
    createHelpExchangeRequest,
    listHelpExchangeForActor,
    moderateHelpExchangeRequest,
    offerHelpOnExchange,
    readExchangeStorageState,
    reportHelpExchangeAbuse,
    respondToHelpOffer,
} = await import(pathToFileURL(path.join(root, "help-exchange.js")).href);
const { renderHelpExchangeSection } = await import(pathToFileURL(path.join(root, "help-exchange-view.js")).href);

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
const rohan = { id: "rohan", name: "Rohan Das", role: "Student" };
const nowMs = Date.parse("2026-12-11T17:00:00+05:30");

// 1. Create request + registered location + PII scrubbing
const reqId = createHelpExchangeRequest({
    title: "Need scientific calculator for Physics lab",
    category: "Borrowing Items",
    description: "Meet near lab entrance; email aman@college.edu or call +91 9876543210.",
    location: "LAB-COMP",
}, aman, nowMs);

// Duplicate title by same student blocked; spam cap at 5 blocked
let dupTitleBlocked = false;
try { createHelpExchangeRequest({ title: "Need scientific calculator for Physics lab", category: "Borrowing Items", description: "Duplicate" }, aman, nowMs); } catch { dupTitleBlocked = true; }
assert(dupTitleBlocked, "1a. Duplicate active request by same student is rejected");

for (let i = 1; i <= 4; i++) {
    createHelpExchangeRequest({ title: `Extra study item ${i}`, category: "Academic Help", description: "Peer session." }, aman, nowMs + i * 1000);
}
let spamCapBlocked = false;
try { createHelpExchangeRequest({ title: "6th request should fail", category: "General Help", description: "Too many." }, aman, nowMs + 9000); } catch { spamCapBlocked = true; }
assert(spamCapBlocked, "1b. Active request cap per student prevents spam flooding");

// 2. PII scrubbed & creator cannot offer help on own post
let selfOfferBlocked = false;
try { offerHelpOnExchange(reqId, { message: "Self offer" }, aman, nowMs); } catch { selfOfferBlocked = true; }
assert(selfOfferBlocked, "2a. Creator cannot offer help on own request");

const afterOfferSara = offerHelpOnExchange(reqId, { message: "I have a spare Casio near C207; ping sara@college.edu" }, sara, nowMs + 10_000);
offerHelpOnExchange(reqId, { message: "Can also lend mine tomorrow" }, rohan, nowMs + 15_000);

const thirdParty = listHelpExchangeForActor({ id: "other", role: "Student" });
const publicReq = thirdParty.requests.find(r => r.id === reqId);
assert(
    !publicReq.description.includes("aman@college.edu")
    && !publicReq.description.includes("9876543210")
    && publicReq.location.includes("Computer Lab")
    && !JSON.stringify(publicReq).includes("sara@college.edu")
    && publicReq.offers.length === 0
    && !JSON.stringify(afterOfferSara).includes('"sara"'),
    "2b. Public view strips emails/phones, student IDs, and private offer messages from non-participants",
);

// 3. Only owner can accept/decline offer; accepting transitions to in_progress & declines other pending offers
const ownerView = listHelpExchangeForActor(aman).requests.find(r => r.id === reqId);
const saraOfferId = ownerView.offers[0].id;
let nonOwnerAcceptBlocked = false;
try { respondToHelpOffer(reqId, saraOfferId, "accept", rohan, nowMs); } catch { nonOwnerAcceptBlocked = true; }
assert(nonOwnerAcceptBlocked, "3a. Non-owner cannot accept or decline peer offers");

const matched = respondToHelpOffer(reqId, saraOfferId, "accept", aman, nowMs + 20_000);
assert(
    matched.status === "in_progress"
    && matched.offers[0].status === "accepted"
    && matched.offers[1].status === "declined",
    "3b. Accepting one offer sets status In Progress and declines competing open offers",
);

// 4. Complete assistance & provide post-completion feedback
const finished = completeHelpExchangeRequest(reqId, { rating: 5, comment: "Returned calculator intact right after lab!" }, aman, nowMs + 30_000);
assert(finished.status === "completed" && finished.feedback?.rating === 5,
    "4. Owner marks assistance completed and saves peer feedback cleanly");

// 5. Report abuse & Staff moderation
const reported = reportHelpExchangeAbuse(ownerView.id === reqId ? listHelpExchangeForActor(aman).requests[0].id : reqId, {
    reason: "Spam off-campus promo link",
}, sara, nowMs + 40_000);
assert(reported.hasReported === true, "5a. Peer student can report inappropriate Help Exchange listing once");

let stuModBlocked = false;
try { moderateHelpExchangeRequest(reported.id, { action: "suspend" }, sara, nowMs); } catch { stuModBlocked = true; }
assert(stuModBlocked, "5b. Students blocked from staff moderation actions");

const suspended = moderateHelpExchangeRequest(reported.id, { action: "suspend", note: "Spam suspended" }, staff, nowMs + 50_000);
assert(suspended.status === "suspended" && suspended.hidden === true, "5c. Staff suspends inappropriate request cleanly");
assert(!listHelpExchangeForActor(rohan).requests.some(r => r.id === reported.id), "5d. Suspended/hidden listings disappear from student feed");

// DOM rendering check: clear non-emergency label
const dom = new FakeEl("section");
renderHelpExchangeSection(dom, { isStaff: false, data: listHelpExchangeForActor(aman) });
assert(dom.textContent.includes("Not an Emergency Service") && dom.querySelector('[data-section="hx-creator"]') !== null,
    "6. Help Exchange UI clearly discloses non-emergency peer scope");

// BUG-09 corruption protection
const bad = "{corrupt_exchange";
memLocal.set(EXCHANGE_STORAGE_KEY, bad);
const st = readExchangeStorageState();
let writeErr = false;
try { createHelpExchangeRequest({ title: "Blocked", category: "General Help", description: "Should fail" }, sara); } catch { writeErr = true; }
assert(st.writable === false && writeErr && memLocal.get(EXCHANGE_STORAGE_KEY) === bad,
    "7. Corrupted Help Exchange storage is never overwritten silently");

console.log(`ALL CAMPUS HELP EXCHANGE TESTS PASSED (${passed} assertions, 0 failed).`);

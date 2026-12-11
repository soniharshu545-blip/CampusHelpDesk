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
        this.hidden = false;
        this._text = "";
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    removeAttribute(k) {}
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
    LOST_FOUND_STORAGE_KEY,
    createLostFoundListing,
    listLostFoundForActor,
    moderateLostFoundListing,
    readLostFoundStorageState,
    submitLostFoundClaim,
} = await import(pathToFileURL(path.join(root, "lost-found.js")).href);
const { renderLostFoundSection } = await import(pathToFileURL(path.join(root, "lost-found-view.js")).href);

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
const nowMs = Date.parse("2026-12-11T14:00:00+05:30");

// 1. Create Lost listing (including PII & sensitive ID digits to test redaction/private vault)
const lostId = createLostFoundListing({
    type: "lost",
    itemName: "Casio fx-991EX scientific calculator",
    category: "Electronics",
    location: "Library Reading Hall",
    date: "2026-12-10",
    description: "Black Casio calculator left on desk. Email me at aman@college.edu or 9876543210.",
    privateDetails: "SECRET_INITIALS_AV_BACKCOVER",
    photo: { dataUrl: "data:image/jpeg;base64,ZmFrZQ==", fileName: "calc.jpg", width: 600, height: 400 },
}, aman, nowMs);

// 2. Create matching Found listing + unrelated Keys listing + sensitive ID card listing
const foundId = createLostFoundListing({
    type: "found",
    itemName: "Found Casio fx-991EX calculator",
    category: "Electronics",
    location: "Library",
    date: "2026-12-11",
    description: "Turned in Casio calculator found near reading desk.",
    privateDetails: "Sticker code #44",
}, sara, nowMs + 60_000);

const keysId = createLostFoundListing({
    type: "found",
    itemName: "Room key with green keychain",
    category: "Keys & Access",
    location: "Central Mess",
    date: "2026-12-11",
    description: "Silver key near tray counter.",
}, rohan, nowMs + 120_000);

const idCardId = createLostFoundListing({
    type: "found",
    itemName: "Student ID wallet",
    category: "ID & Cards",
    location: "Student Center",
    date: "2026-12-11",
    description: "Wallet containing ID number 2024987651 inside.",
    privateDetails: "PRIVATE_CARD_HOLDER_NAME_KAVYA",
}, rohan, nowMs + 180_000);

// 3. Verify privacy: PII/digits stripped, privateDetails & studentId hidden from non-owners
const rohanFeed = listLostFoundForActor(rohan);
const lostPublic = rohanFeed.listings.find(l => l.id === lostId);
const idPublic = rohanFeed.listings.find(l => l.id === idCardId);
assert(
    !lostPublic.description.includes("aman@college.edu")
    && !lostPublic.description.includes("9876543210")
    && lostPublic.privateDetails === ""
    && !JSON.stringify(lostPublic).includes("SECRET_INITIALS_AV_BACKCOVER")
    && !JSON.stringify(lostPublic).includes('"aman"'),
    "1. Public feed strips email, phone, privateDetails, and ownerId from non-owners",
);
assert(
    idPublic.sensitiveCategory === true
    && !idPublic.description.includes("2024987651"),
    "2. Sensitive ID & Card listings mask long numeric IDs publicly",
);

// 4. Deterministic Smart Matching: Lost calc <-> Found calc match with confidence & reasons; never matches keys!
assert(
    lostPublic.possibleMatches.length === 1
    && lostPublic.possibleMatches[0].id === foundId
    && lostPublic.possibleMatches[0].confirmed === false
    && ["High", "Medium"].includes(lostPublic.possibleMatches[0].confidence)
    && lostPublic.possibleMatches[0].reasons.length >= 3,
    "3. Deterministic matching pairs Lost & Found calculators with building, keyword, category & date reasons (confirmed: false)",
);

// 5. Search & filter checks
assert(listLostFoundForActor(rohan, { category: "Electronics" }).listings.length === 2, "4a. Category filter narrows cleanly");
assert(listLostFoundForActor(rohan, { location: "Central Library", type: "found" }).listings.length === 1, "4b. Building & type filter narrows cleanly");
assert(listLostFoundForActor(rohan, { query: "keychain" }).listings[0].id === keysId, "4c. Search query finds matching item");

// 6. Claim workflow, private proof isolation & multi-claim dispute requiring staff review
submitLostFoundClaim(foundId, {
    claimType: "claim",
    note: "I lost this in reading hall.",
    verificationProof: "PROOF_STICKER_44_AMAN",
}, aman, nowMs + 240_000);
assert(listLostFoundForActor(rohan).listings.find(l => l.id === foundId).claims.length === 0,
    "5a. Unrelated third student cannot see claimants' private verification proof");

// Second distinct student claims same Found calculator -> marks status "disputed"!
const disputed = submitLostFoundClaim(foundId, {
    claimType: "claim",
    note: "Actually mine!",
    verificationProof: "SECOND_CLAIMANT_PROOF",
}, rohan, nowMs + 300_000);
assert(disputed.status === "disputed" && disputed.hasDispute === true,
    "5b. Multiple competing claims automatically trigger disputed status requiring staff review");

// Student blocked from closing disputed listing or moderating
let stuDisputeBlocked = false;
try { moderateLostFoundListing(foundId, { action: "close_own" }, sara, nowMs); } catch { stuDisputeBlocked = true; }
let stuHideBlocked = false;
try { moderateLostFoundListing(keysId, { action: "hide" }, rohan, nowMs); } catch { stuHideBlocked = true; }
assert(stuDisputeBlocked && stuHideBlocked, "5c. Students blocked from self-closing disputed items or staff moderation");

// 7. Staff moderation: hide inappropriate, resolve dispute & close
moderateLostFoundListing(idCardId, { action: "hide", note: "Suspicious duplicate" }, staff, nowMs + 360_000);
assert(!listLostFoundForActor(aman).listings.some(l => l.id === idCardId),
    "6a. Hidden listings are omitted from student feeds");
assert(listLostFoundForActor(staff, { includeHidden: true }).listings.some(l => l.id === idCardId && l.hidden),
    "6b. Staff can inspect hidden listings");

const resolved = moderateLostFoundListing(foundId, { action: "resolve_dispute", note: "Verified sticker with Aman" }, staff, nowMs + 420_000);
assert(resolved.status === "returned", "6c. Staff resolves disputed ownership and marks item returned");

// DOM rendering smoke test with active Lost/Found match candidate
createLostFoundListing({
    type: "found",
    itemName: "Casio fx-991EX calculator with black case",
    category: "Electronics",
    location: "Central Library",
    date: "2026-12-11",
    description: "Calculator left near reading desk.",
}, sara, nowMs + 450_000);
const dom = new FakeEl("section");
renderLostFoundSection(dom, { isStaff: false, data: listLostFoundForActor(aman) });
assert(dom.querySelector('[data-section="lf-creator"]') !== null && dom.querySelector('[data-section="lf-matches"]') !== null,
    "7. Lost & Found UI renders creator, filters, and unverified match hints cleanly");

// 8. BUG-09 corruption protection
const bad = "{corrupt_lf";
memLocal.set(LOST_FOUND_STORAGE_KEY, bad);
const st = readLostFoundStorageState();
let writeErr = false;
try { createLostFoundListing({ type: "lost", itemName: "Pen", category: "Books & Study", location: "Library", description: "Blue pen" }, aman); } catch { writeErr = true; }
assert(st.writable === false && writeErr && memLocal.get(LOST_FOUND_STORAGE_KEY) === bad,
    "8. Corrupted Lost & Found storage never overwritten silently");

console.log(`ALL LOST & FOUND TESTS PASSED (${passed} assertions, 0 failed).`);

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const themeKey = "campus-helpdesk-theme-v1";

const memLocal = new Map();
const memSession = new Map();
const ids = new Map();
let simulateThemeStorageError = false;

class FakeElement {
    constructor(tagName) {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentNode = null;
        this.attributes = new Map();
        this.dataset = {};
        this.listeners = new Map();
        this.className = "";
        this.id = "";
        this.name = "";
        this.type = "";
        this.value = "";
        this.files = [];
        this.title = "";
        this.src = "";
        this.alt = "";
        this.hidden = false;
        this.disabled = false;
        this.required = false;
        this.checked = false;
        this.selected = false;
        this.maxLength = -1;
        this.rows = 0;
        this.open = false;
        this.focused = false;
        this._text = "";
    }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
    set textContent(v) { this._text = String(v ?? ""); this.children = []; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    removeAttribute(k) { this.attributes.delete(k); }
    append(...nodes) {
        for (const n of nodes) {
            if (!n) continue;
            if (n.parentNode) n.parentNode.removeChild(n);
            n.parentNode = this;
            this.children.push(n);
        }
    }
    replaceChildren(...nodes) {
        for (const c of this.children) c.parentNode = null;
        this.children = [];
        this.append(...nodes);
    }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) { this.children.splice(i, 1); child.parentNode = null; }
    }
    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
    }
    dispatchEvent(event) {
        event.target = event.target ?? this;
        event.preventDefault = event.preventDefault ?? (() => {});
        let cur = this;
        while (cur) {
            for (const fn of cur.listeners.get(event.type) ?? []) fn(event);
            cur = cur.parentNode;
        }
    }
    focus() { this.focused = true; }
    reset() {}
    showModal() { this.open = true; }
    close() { this.open = false; }
    allDescendants() {
        const out = [];
        for (const c of this.children) out.push(c, ...c.allDescendants());
        return out;
    }
    get elements() {
        const map = {};
        for (const el of this.allDescendants()) if (el.name) map[el.name] = el;
        return map;
    }
    querySelectorAll() { return []; }
    querySelector() { return null; }
}

const allDomIds = [
    "signin", "signin-form", "account-picker", "workspace", "page-title", "page-description",
    "account-name", "account-role", "notice", "query", "status-filter", "priority-filter",
    "priority-field", "request-count", "request-list", "ticket", "intake", "intake-form",
    "intake-title", "intake-error", "reporter-field", "submit-intake", "new-request",
    "intake-nav", "requests-nav", "map-nav", "notices-nav", "intelligence-nav", "qr-nav",
    "requests-view", "map-view", "intelligence-view", "notices-view", "qr-view",
    "signout", "close-intake", "theme-toggle", "signin-theme-toggle",
];

for (const id of allDomIds) {
    const tag = id.includes("form") ? "form" : (id === "intake" ? "dialog" : (id.includes("filter") || id === "account-picker" ? "select" : "div"));
    const el = new FakeElement(tag);
    el.id = id;
    ids.set(id, el);
}
const repInput = new FakeElement("input"); repInput.name = "reporter"; ids.get("reporter-field").append(repInput);

const rootEl = new FakeElement("html");
globalThis.window = {
    location: { search: "", hash: "" },
    listeners: new Map(),
    addEventListener(t, f) { if (!this.listeners.has(t)) this.listeners.set(t, []); this.listeners.get(t).push(f); },
    dispatchEvent(e) { for (const f of this.listeners.get(e.type) ?? []) f(e); },
};
globalThis.document = {
    documentElement: rootEl,
    getElementById: id => ids.get(id) ?? null,
    createElement: tag => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createDocumentFragment: () => new FakeElement("#FRAGMENT"),
};
globalThis.localStorage = {
    getItem: k => (memLocal.has(k) ? memLocal.get(k) : null),
    setItem: (k, v) => {
        if (simulateThemeStorageError && k === themeKey) throw new Error("Quota");
        memLocal.set(k, String(v));
    },
};
globalThis.sessionStorage = {
    getItem: k => (memSession.has(k) ? memSession.get(k) : null),
    setItem: (k, v) => memSession.set(k, String(v)),
    removeItem: k => memSession.delete(k),
};
globalThis.CSS = { escape: s => s };
globalThis.FormData = class { constructor() {} get() { return ""; } };

const rawMessages = JSON.parse(fs.readFileSync(path.join(root, "data", "messages.json"), "utf8"));
globalThis.fetch = async () => ({ ok: true, json: async () => rawMessages });

let passed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.error("FAIL |", msg);
        process.exit(1);
    }
    passed++;
}

// Preset saved dark preference before initial load to test restore-on-reload!
memLocal.set(themeKey, "dark");
await import(pathToFileURL(path.join(root, "desk.js")).href);

assert(rootEl.dataset.theme === "dark" && rootEl.getAttribute("data-theme") === "dark",
    "1. Initial load restores persisted dark mode from localStorage");
assert(
    ids.get("theme-toggle").textContent === "Light mode"
    && ids.get("signin-theme-toggle").textContent === "Light mode"
    && ids.get("theme-toggle").getAttribute("aria-pressed") === "true"
    && ids.get("signin-theme-toggle").getAttribute("aria-pressed") === "true",
    "2. Workspace and sign-in toggle buttons sync to Light mode label with aria-pressed=true in dark mode",
);

// Toggle back to light mode via workspace toggle button
ids.get("theme-toggle").dispatchEvent({ type: "click" });
assert(
    rootEl.dataset.theme === "light"
    && memLocal.get(themeKey) === "light"
    && ids.get("theme-toggle").textContent === "Dark mode"
    && ids.get("signin-theme-toggle").textContent === "Dark mode"
    && ids.get("theme-toggle").getAttribute("aria-pressed") === "false",
    "3. Clicking workspace toggle switches to light mode, updates both buttons, and persists preference",
);

// Toggle back to dark mode via sign-in toggle button
ids.get("signin-theme-toggle").dispatchEvent({ type: "click" });
assert(
    rootEl.dataset.theme === "dark"
    && memLocal.get(themeKey) === "dark"
    && ids.get("theme-toggle").textContent === "Light mode"
    && ids.get("signin-theme-toggle").getAttribute("aria-pressed") === "true",
    "4. Clicking sign-in toggle switches back to dark mode and stays synchronized with workspace toggle",
);

// Cross-tab storage sync updates live theme cleanly
memLocal.set(themeKey, "light");
window.dispatchEvent({ type: "storage", key: themeKey });
assert(rootEl.dataset.theme === "light" && ids.get("theme-toggle").textContent === "Dark mode",
    "5. Cross-tab storage event synchronizes active theme cleanly");

// Storage write error while toggling still updates UI theme cleanly without throwing
simulateThemeStorageError = true;
ids.get("theme-toggle").dispatchEvent({ type: "click" });
simulateThemeStorageError = false;
assert(rootEl.dataset.theme === "dark",
    "6. Toggling theme works gracefully even when localStorage.setItem fails");

// Verify HTML and CSS dark mode hooks and SVG dark mode classes
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "desk.css"), "utf8");
assert(html.includes('id="theme-toggle"') && html.includes('id="signin-theme-toggle"'),
    "7. HTML contains both workspace and sign-in theme toggle buttons");
assert(
    css.includes(':root[data-theme="dark"]')
    && css.includes("color-scheme: dark;")
    && css.includes(".map-svg-bg")
    && css.includes(".indoor-svg-bg"),
    "8. CSS defines dark color-scheme, tokens, and adaptive SVG theme classes with balanced braces",
);
assert((css.match(/\{/g) || []).length === (css.match(/\}/g) || []).length, "9. CSS braces balanced");

console.log(`ALL THEME TOGGLE TESTS PASSED (${passed} assertions, 0 failed).`);

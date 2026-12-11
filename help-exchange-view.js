import { REGISTERED_LOCATIONS } from "./campus-locations.js";
import { HELP_EXCHANGE_CATEGORIES, HELP_EXCHANGE_STATUSES } from "./help-exchange.js";
import { formatWhen } from "./storage-utils.js";
import { el, options } from "./view.js";

function labeled(labelText, control) {
    const lbl = el("label", labelText);
    lbl.append(control);
    return lbl;
}

/**
 * Render Peer-to-Peer Campus Help Exchange with strict non-emergency labeling,
 * privacy safeguards, offer matching, abuse reporting, and staff moderation.
 */
export function renderHelpExchangeSection(container, {
    isStaff = false,
    data = { storageState: {}, requests: [] },
    filterState = { query: "", category: "all", status: "active", reportedOnly: false },
    onFilterChange,
    onCreateRequest,
    onOfferHelp,
    onRespondOffer,
    onCompleteRequest,
    onReportAbuse,
    onModerate,
    onOpenOfficialIntake,
} = {}) {
    if (!container) return;
    container.replaceChildren();

    const safety = el("div", undefined, "intel-banner intel-banner-warn");
    safety.append(
        el("strong", "Peer-to-Peer Community Help Exchange · Not an Emergency Service"),
        el("p", "Use this peer service only for non-emergency academic, borrowing, study, or campus guidance requests. Never share phone numbers or personal emails. For urgent or safety issues, file an official request with Helpdesk staff."),
    );
    if (onOpenOfficialIntake) {
        const emBtn = el("button", "Report urgent issue to Helpdesk instead");
        emBtn.type = "button";
        emBtn.addEventListener("click", () => onOpenOfficialIntake());
        safety.append(emBtn);
    }
    container.append(safety);

    if (data.storageState?.error) {
        const errBanner = el("div", undefined, "intel-banner intel-banner-error");
        errBanner.setAttribute("role", "alert");
        errBanner.append(el("strong", "Help Exchange storage warning"), el("p", data.storageState.error));
        container.append(errBanner);
    }

    // Filters
    const filterBar = el("section", undefined, "notice-filters");
    const qIn = el("input"); qIn.type = "search"; qIn.id = "hx-query";
    qIn.placeholder = "Search peer requests (e.g. calculator, notes, lab partner)";
    qIn.value = filterState.query ?? "";
    const catSel = el("select");
    const catOpts = { all: "All categories" };
    for (const c of HELP_EXCHANGE_CATEGORIES) catOpts[c] = c;
    options(catSel, catOpts);
    catSel.value = filterState.category || "all";
    const stSel = el("select");
    options(stSel, { active: "Open & In Progress", all: "All statuses", ...HELP_EXCHANGE_STATUSES });
    stSel.value = filterState.status || "active";

    const emitFilter = () => onFilterChange?.({
        query: qIn.value,
        category: catSel.value,
        status: stSel.value,
        reportedOnly: Boolean(filterState.reportedOnly),
    });
    qIn.addEventListener("input", emitFilter);
    catSel.addEventListener("change", emitFilter);
    stSel.addEventListener("change", emitFilter);

    filterBar.append(labeled("Search", qIn), labeled("Category", catSel), labeled("Status", stSel));
    if (isStaff) {
        const repWrap = el("label", undefined, "notice-checkbox-label");
        const repBox = el("input"); repBox.type = "checkbox"; repBox.checked = Boolean(filterState.reportedOnly);
        repBox.addEventListener("change", () => onFilterChange?.({ ...filterState, reportedOnly: repBox.checked }));
        repWrap.append(repBox, el("span", "Reported / moderated only"));
        filterBar.append(repWrap);
    }
    container.append(filterBar);

    // Create Help Request Form (available to students/users)
    const creator = el("section", undefined, "intel-section");
    creator.dataset.section = "hx-creator";
    creator.append(el("h2", "Request peer assistance"));

    const form = el("form", undefined, "notice-form");
    const titleIn = el("input"); titleIn.name = "title"; titleIn.maxLength = 120; titleIn.required = true;
    titleIn.placeholder = "e.g. Need scientific calculator for 2 PM Physics practical";
    const catIn = el("select"); catIn.name = "category";
    options(catIn, Object.fromEntries(HELP_EXCHANGE_CATEGORIES.map(c => [c, c])));
    const locIn = el("select"); locIn.name = "location";
    const locOpts = { "": "Campus meeting point (optional)" };
    for (const l of REGISTERED_LOCATIONS) locOpts[l.code] = `${l.label} · ${l.building}`;
    options(locIn, locOpts);
    const descIn = el("textarea"); descIn.name = "description"; descIn.rows = 2; descIn.maxLength = 800; descIn.required = true;
    descIn.placeholder = "Details & meetup timing (keep communication inside this portal; avoid personal phone numbers or emails)";

    const grid = el("div", undefined, "review-fields");
    grid.append(labeled("Category", catIn), labeled("Campus spot", locIn));
    const err = el("p", "", "error"); err.setAttribute("role", "alert");
    const btn = el("button", "Post peer request", "primary"); btn.type = "submit";
    form.append(labeled("Request title", titleIn), grid, labeled("Description", descIn), err, btn);
    form.addEventListener("submit", ev => {
        ev.preventDefault();
        err.textContent = "";
        try {
            onCreateRequest?.({ title: titleIn.value, category: catIn.value, description: descIn.value, location: locIn.value });
        } catch (error) {
            err.textContent = error?.message || "Could not post request.";
        }
    });
    creator.append(form);
    container.append(creator);

    // Requests Board
    const listSec = el("section", undefined, "intel-section");
    listSec.dataset.section = "hx-list";
    listSec.append(el("h2", `Peer requests (${data.requests.length})`));

    if (!data.requests.length) {
        const empty = el("div", undefined, "intel-empty");
        empty.append(el("strong", "No peer help requests match"), el("p", "Post a non-emergency request above or adjust your category filter.", "muted"));
        listSec.append(empty);
        container.append(listSec);
        return;
    }

    const cards = el("div", undefined, "intel-cards");
    for (const req of data.requests) {
        const card = el("article", undefined, `intel-card${req.reportCount > 0 ? " intel-card-featured" : ""}`);
        card.dataset.exchangeId = req.id;

        const badges = el("div", undefined, "badges");
        const stCls = req.status === "completed" ? "pill-resolved" : (req.status === "suspended" ? "priority-high" : (req.status === "in_progress" ? "pill-assigned" : "pill-active"));
        badges.append(
            el("span", req.id, "pill"),
            el("span", req.category, "pill"),
            el("span", req.statusLabel, `pill ${stCls}`),
            el("span", `${req.offerCount} offer${req.offerCount === 1 ? "" : "s"}`, "pill"),
        );
        if (req.location) badges.append(el("span", req.location, "pill"));
        if (req.hidden) badges.append(el("span", "Hidden (Staff view)", "pill priority-high"));
        if (isStaff && req.reportCount > 0) badges.append(el("span", `${req.reportCount} report(s)`, "pill priority-high"));

        card.append(
            badges,
            el("h3", req.title),
            el("p", req.description),
            el("p", `Posted ${formatWhen(req.createdAt)}`, "row-meta"),
        );

        const cardErr = el("p", "", "error"); cardErr.setAttribute("role", "alert");

        // Offers visible to owner, staff, or own offerer
        if (req.offers?.length) {
            const offBox = el("div", undefined, "map-subcard");
            offBox.append(el("strong", `In-app assistance offers (${req.offers.length})`));
            for (const off of req.offers) {
                const row = el("div", undefined, "update");
                row.append(
                    el("p", `${off.alias} · ${off.status} · ${formatWhen(off.at)}`, "row-meta"),
                    el("p", off.message),
                );
                if ((req.isOwner || isStaff) && off.status === "pending" && req.status === "open") {
                    const bRow = el("div", undefined, "badges");
                    const accBtn = el("button", "Accept offer", "primary"); accBtn.type = "button";
                    accBtn.addEventListener("click", () => { try { onRespondOffer?.(req.id, off.id, "accept"); } catch (e) { cardErr.textContent = e?.message || ""; } });
                    const decBtn = el("button", "Decline"); decBtn.type = "button";
                    decBtn.addEventListener("click", () => { try { onRespondOffer?.(req.id, off.id, "decline"); } catch (e) { cardErr.textContent = e?.message || ""; } });
                    bRow.append(accBtn, decBtn);
                    row.append(bRow);
                }
                offBox.append(row);
            }
            card.append(offBox);
        }

        // Student Offer Assistance Form
        if (!req.isOwner && !req.hidden && req.status === "open" && !req.hasMyOffer && !isStaff) {
            const offForm = el("form", undefined, "qr-manual-row");
            const offIn = el("input"); offIn.placeholder = "Offer help in-app (no personal phone/email)..."; offIn.maxLength = 400;
            const offBtn = el("button", "Offer assistance", "primary"); offBtn.type = "submit";
            offForm.append(offIn, offBtn);
            offForm.addEventListener("submit", ev => {
                ev.preventDefault();
                cardErr.textContent = "";
                try { onOfferHelp?.(req.id, { message: offIn.value }); } catch (e) { cardErr.textContent = e?.message || ""; }
            });
            card.append(offForm);
        }

        // Owner Complete & Feedback Form
        if (req.isOwner && req.status === "in_progress") {
            const compForm = el("form", undefined, "qr-manual-row");
            const ratSel = el("select");
            options(ratSel, { 5: "5 ★ Very helpful", 4: "4 ★ Helpful", 3: "3 ★ Okay", 2: "2 ★ Limited", 1: "1 ★ Unresolved" });
            const fbIn = el("input"); fbIn.placeholder = "Completion feedback (optional)"; fbIn.maxLength = 400;
            const compBtn = el("button", "Mark assistance completed", "primary"); compBtn.type = "submit";
            compForm.append(ratSel, fbIn, compBtn);
            compForm.addEventListener("submit", ev => {
                ev.preventDefault();
                cardErr.textContent = "";
                try { onCompleteRequest?.(req.id, { rating: Number(ratSel.value), comment: fbIn.value }); } catch (e) { cardErr.textContent = e?.message || ""; }
            });
            card.append(compForm);
        }

        if (req.feedback) {
            card.append(el("p", `Completed (${req.feedback.rating}/5 ★): ${req.feedback.comment}`, "notice"));
        }

        // Abuse reporting option for peers
        if (!req.isOwner && !req.hasReported && !req.hidden && req.status !== "suspended") {
            const repForm = el("form", undefined, "qr-manual-row");
            const repIn = el("input"); repIn.placeholder = "Report inappropriate content / spam reason..."; repIn.maxLength = 240;
            const repBtn = el("button", "Report abuse"); repBtn.type = "submit";
            repForm.append(repIn, repBtn);
            repForm.addEventListener("submit", ev => {
                ev.preventDefault();
                cardErr.textContent = "";
                try { onReportAbuse?.(req.id, { reason: repIn.value }); } catch (e) { cardErr.textContent = e?.message || ""; }
            });
            card.append(repForm);
        } else if (req.hasReported) {
            card.append(el("span", "Reported to staff for moderation review", "pill"));
        }

        // Staff Moderation Controls
        if (isStaff) {
            if (req.reports?.length) {
                const rSec = el("div", undefined, "intel-conflict");
                rSec.append(el("strong", "Flagged abuse reports (Staff review)"));
                for (const r of req.reports) {
                    rSec.append(el("p", `${r.reason} · ${formatWhen(r.at)}`));
                }
                card.append(rSec);
            }
            const modRow = el("div", undefined, "badges");
            for (const [mAct, mLbl] of [
                [req.hidden ? "unhide" : "hide", req.hidden ? "Restore listing" : "Hide inappropriate"],
                ["suspend", "Suspend listing"],
                ...(req.reportCount > 0 ? [["dismiss_reports", "Clear reports"]] : []),
            ]) {
                const b = el("button", mLbl); b.type = "button";
                b.addEventListener("click", () => { try { onModerate?.(req.id, { action: mAct }); } catch (e) { cardErr.textContent = e?.message || ""; } });
                modRow.append(b);
            }
            card.append(modRow);
        }

        card.append(cardErr);
        cards.append(card);
    }
    listSec.append(cards);
    container.append(listSec);
}

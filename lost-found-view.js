import { REGISTERED_LOCATIONS } from "./campus-locations.js";
import { formatDateShort, formatWhen } from "./storage-utils.js";
import { LOST_FOUND_CATEGORIES, LOST_FOUND_STATUSES, prepareLostFoundPhoto } from "./lost-found.js";
import { isSafePhotoDataUrl } from "./photo.js";
import { el, options } from "./view.js";

function labeled(labelText, control) {
    const lbl = el("label", labelText);
    lbl.append(control);
    return lbl;
}

/**
 * Render Campus Lost & Found workspace with privacy protection, deterministic matching,
 * safe in-app claims/dispute handling, and staff moderation controls.
 */
export function renderLostFoundSection(container, {
    isStaff = false,
    data = { storageState: {}, listings: [] },
    filterState = { query: "", type: "all", category: "all", location: "all", status: "open_active", includeHidden: false },
    photoDraft = null,
    onPhotoDraftChange,
    onFilterChange,
    onCreateListing,
    onSubmitClaim,
    onModerate,
    onOpenPhoto,
    preparePhotoFn = prepareLostFoundPhoto,
} = {}) {
    if (!container) return;
    container.replaceChildren();

    const safety = el("div", undefined, "intel-banner intel-banner-advisory");
    safety.append(
        el("strong", "Campus Lost & Found · Privacy & Verification Notice"),
        el("p", "Do not publish phone numbers, personal emails, student IDs, or exact wallet/ID contents. Possible matches are unverified hints until ownership is verified in-app or by staff."),
    );
    container.append(safety);

    if (data.storageState?.error) {
        const errBanner = el("div", undefined, "intel-banner intel-banner-error");
        errBanner.setAttribute("role", "alert");
        errBanner.append(el("strong", "Lost & Found storage warning"), el("p", data.storageState.error));
        container.append(errBanner);
    }

    // Search & Filters
    const filterBar = el("section", undefined, "notice-filters");
    const qIn = el("input"); qIn.type = "search"; qIn.id = "lf-query";
    qIn.placeholder = "Search item name, description or campus spot";
    qIn.value = filterState.query ?? "";
    const typeSel = el("select"); options(typeSel, { all: "Lost & Found", lost: "Lost only", found: "Found only" });
    typeSel.value = filterState.type || "all";
    const catSel = el("select");
    const catOpts = { all: "All categories" };
    for (const c of LOST_FOUND_CATEGORIES) catOpts[c] = c;
    options(catSel, catOpts);
    catSel.value = filterState.category || "all";
    const locSel = el("select");
    const bldgSet = [...new Set(REGISTERED_LOCATIONS.map(l => l.building))];
    const locOpts = { all: "All campus locations" };
    for (const b of bldgSet) locOpts[b] = b;
    options(locSel, locOpts);
    locSel.value = filterState.location || "all";
    const stSel = el("select");
    options(stSel, { open_active: "Active (Open & Disputed)", all: "All statuses", ...LOST_FOUND_STATUSES });
    stSel.value = filterState.status || "open_active";

    const emitFilter = () => onFilterChange?.({
        query: qIn.value,
        type: typeSel.value,
        category: catSel.value,
        location: locSel.value,
        status: stSel.value,
        includeHidden: Boolean(filterState.includeHidden),
    });
    qIn.addEventListener("input", emitFilter);
    typeSel.addEventListener("change", emitFilter);
    catSel.addEventListener("change", emitFilter);
    locSel.addEventListener("change", emitFilter);
    stSel.addEventListener("change", emitFilter);

    filterBar.append(
        labeled("Search listings", qIn),
        labeled("Type", typeSel),
        labeled("Category", catSel),
        labeled("Building", locSel),
        labeled("Status", stSel),
    );
    if (isStaff) {
        const hidWrap = el("label", undefined, "notice-checkbox-label");
        const hidBox = el("input"); hidBox.type = "checkbox"; hidBox.checked = Boolean(filterState.includeHidden);
        hidBox.addEventListener("change", () => onFilterChange?.({ ...filterState, includeHidden: hidBox.checked }));
        hidWrap.append(hidBox, el("span", "Show hidden listings"));
        filterBar.append(hidWrap);
    }
    container.append(filterBar);

    // Report Lost or Found Item Form
    const postSec = el("section", undefined, "intel-section");
    postSec.dataset.section = "lf-creator";
    postSec.append(el("h2", "Post a Lost or Found listing"));

    const form = el("form", undefined, "notice-form");
    const postTypeSel = el("select"); postTypeSel.name = "type";
    options(postTypeSel, { lost: "Lost Item", found: "Found Item" });
    const nameIn = el("input"); nameIn.name = "itemName"; nameIn.maxLength = 120; nameIn.required = true;
    nameIn.placeholder = "e.g. Scientific calculator fx-991ES or Black backpack";
    const postCatSel = el("select"); postCatSel.name = "category";
    options(postCatSel, Object.fromEntries(LOST_FOUND_CATEGORIES.map(c => [c, c])));
    const locPick = el("select"); locPick.name = "registeredLocation";
    const regOpts = { "": "Pick registered location or type manually..." };
    for (const r of REGISTERED_LOCATIONS) regOpts[r.label] = `${r.label} (${r.building})`;
    options(locPick, regOpts);
    const locManual = el("input"); locManual.name = "location"; locManual.maxLength = 120; locManual.required = true;
    locManual.placeholder = "Last seen or found location on campus";
    locPick.addEventListener("change", () => {
        if (locPick.value) locManual.value = locPick.value;
    });
    const dateIn = el("input"); dateIn.type = "date"; dateIn.name = "date";
    const descIn = el("textarea"); descIn.name = "description"; descIn.rows = 2; descIn.maxLength = 1000; descIn.required = true;
    descIn.placeholder = "Visible description (color, brand, condition — never expose ID numbers or wallet contents)";
    const privIn = el("textarea"); privIn.name = "privateDetails"; privIn.rows = 2; privIn.maxLength = 600;
    privIn.placeholder = "Private identifying details (serial number, lock screen, wallet contents — visible ONLY to you & staff)";

    const photoIn = el("input"); photoIn.type = "file"; photoIn.accept = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
    let localPhoto = photoDraft ?? null;
    const prevWrap = el("div", undefined, "badges");
    const prevImg = el("img", undefined, "ticket-photo-thumb");
    const prevName = el("span", "", "row-meta");
    const prevRm = el("button", "Remove photo"); prevRm.type = "button";
    prevWrap.append(prevImg, prevName, prevRm);
    const syncPrev = () => {
        if (localPhoto && isSafePhotoDataUrl(localPhoto.dataUrl)) {
            prevImg.src = localPhoto.dataUrl;
            prevName.textContent = localPhoto.fileName;
            prevWrap.hidden = false;
        } else {
            prevImg.removeAttribute?.("src");
            prevWrap.hidden = true;
        }
    };
    syncPrev();

    const err = el("p", "", "error"); err.setAttribute("role", "alert");
    photoIn.addEventListener?.("change", async () => {
        const f = photoIn.files?.[0];
        if (!f) return;
        err.textContent = "";
        try {
            localPhoto = await preparePhotoFn(f);
            onPhotoDraftChange?.(localPhoto);
            syncPrev();
        } catch (error) {
            photoIn.value = "";
            err.textContent = error?.message || "Please select a JPG, PNG or WebP image.";
        }
    });
    prevRm.addEventListener("click", () => {
        localPhoto = null;
        photoIn.value = "";
        onPhotoDraftChange?.(null);
        syncPrev();
    });

    const gridA = el("div", undefined, "review-fields");
    gridA.append(labeled("Listing type", postTypeSel), labeled("Category", postCatSel), labeled("Registered spot", locPick), labeled("Date lost / found", dateIn));
    const btn = el("button", "Publish listing", "primary"); btn.type = "submit";
    form.append(
        gridA,
        labeled("Item name", nameIn),
        labeled("Campus location", locManual),
        labeled("Public description", descIn),
        labeled("Private verification details (kept hidden publicly)", privIn),
        labeled("Optional photo (JPG, PNG or WebP, max 10 MB)", photoIn),
        prevWrap,
        err,
        btn,
    );
    form.addEventListener("submit", ev => {
        ev.preventDefault();
        err.textContent = "";
        try {
            onCreateListing?.({
                type: postTypeSel.value,
                itemName: nameIn.value,
                category: postCatSel.value,
                location: locManual.value,
                date: dateIn.value,
                description: descIn.value,
                privateDetails: privIn.value,
                photo: localPhoto,
            });
        } catch (error) {
            err.textContent = error?.message || "Could not publish listing.";
        }
    });
    postSec.append(form);
    container.append(postSec);

    // Listings Directory
    const listSec = el("section", undefined, "intel-section");
    listSec.dataset.section = "lf-list";
    listSec.append(el("h2", `Listings (${data.listings.length})`));

    if (!data.listings.length) {
        const empty = el("div", undefined, "intel-empty");
        empty.append(el("strong", "No Lost & Found listings match"), el("p", "Try adjusting filters or post a Lost/Found report above.", "muted"));
        listSec.append(empty);
        container.append(listSec);
        return;
    }

    const cards = el("div", undefined, "intel-cards");
    for (const item of data.listings) {
        const card = el("article", undefined, `intel-card${item.hasDispute ? " intel-card-featured" : ""}`);
        card.dataset.listingId = item.id;
        const badges = el("div", undefined, "badges");
        badges.append(
            el("span", item.id, "pill"),
            el("span", item.type === "lost" ? "Lost Item" : "Found Item", `pill ${item.type === "lost" ? "pill-waiting" : "pill-assigned"}`),
            el("span", item.category, "pill"),
            el("span", item.statusLabel, `pill ${item.status === "returned" ? "pill-resolved" : (item.hasDispute ? "priority-high" : "pill-active")}`),
        );
        if (item.hidden) badges.append(el("span", "Hidden (Staff view)", "pill priority-high"));
        if (item.suspicious) badges.append(el("span", "Flagged suspicious", "pill priority-high"));

        card.append(
            badges,
            el("h3", item.itemName),
            el("p", item.description),
            el("p", `Location: ${item.location}${item.building ? ` (${item.building})` : ""} · Date: ${formatDateShort(item.date)}`, "row-meta"),
        );

        if (item.sensitiveCategory) {
            card.append(el("p", "Privacy note: Sensitive card/ID/valuable contents are protected and withheld publicly.", "row-meta"));
        }
        if (item.privateDetails) {
            card.append(el("p", `Private verification details (only visible to owner & staff): ${item.privateDetails}`, "notice"));
        }
        if (item.photo && isSafePhotoDataUrl(item.photo.dataUrl)) {
            const pBtn = el("button", undefined, "photo-thumb-btn");
            pBtn.type = "button";
            const img = el("img", undefined, "ticket-photo-thumb");
            img.src = item.photo.dataUrl;
            img.alt = `${item.itemName} photo`;
            pBtn.append(img, el("span", "Enlarge photo", "row-meta"));
            pBtn.addEventListener("click", () => onOpenPhoto?.(item.photo, pBtn));
            card.append(pBtn);
        }

        // Possible Deterministic Matches (advisory only)
        if (item.possibleMatches?.length) {
            const mSec = el("div", undefined, "map-subcard");
            mSec.dataset.section = "lf-matches";
            mSec.append(el("strong", `Possible matches (${item.possibleMatches.length}) — Unverified suggestions`));
            for (const m of item.possibleMatches) {
                const row = el("div", undefined, "intel-evidence-item");
                row.append(
                    el("strong", `${m.id}: ${m.itemName} · Confidence: ${m.confidence} (${m.score}/100)`),
                    el("p", `${m.reasons.join(" · ")} · Location: ${m.location}`, "row-meta"),
                );
                mSec.append(row);
            }
            card.append(mSec);
        }

        const cardErr = el("p", "", "error"); cardErr.setAttribute("role", "alert");

        // In-app claim / possible match submission (when non-owner & open)
        if (!item.isOwner && !item.hidden && ["open", "disputed"].includes(item.status) && !item.myClaimSubmitted) {
            const clForm = el("form", undefined, "qr-manual-row");
            const clType = el("select");
            options(clType, { claim: "Claim this item", possible_match: "Report possible match" });
            const clNote = el("input"); clNote.placeholder = "Safe in-app message (no phone/email)"; clNote.maxLength = 400;
            const clProof = el("input"); clProof.placeholder = "Private ownership details (seen only by owner/staff)"; clProof.maxLength = 400;
            const clBtn = el("button", "Send in-app claim"); clBtn.type = "submit";
            clForm.append(clType, clNote, clProof, clBtn);
            clForm.addEventListener("submit", ev => {
                ev.preventDefault();
                cardErr.textContent = "";
                try {
                    onSubmitClaim?.(item.id, { claimType: clType.value, note: clNote.value, verificationProof: clProof.value });
                } catch (error) {
                    cardErr.textContent = error?.message || "Could not submit claim.";
                }
            });
            card.append(clForm);
        } else if (item.myClaimSubmitted) {
            card.append(el("span", "Your claim / match report was submitted safely in-app.", "pill pill-assigned"));
        }

        // Visible private claims (strictly owner, staff, or own claimant)
        if (item.claims?.length) {
            const cSec = el("div", undefined, "map-subcard");
            cSec.append(el("strong", `Submitted claims / match reports (${item.claims.length})`));
            for (const c of item.claims) {
                const cBox = el("div", undefined, "update");
                cBox.append(
                    el("p", `${c.id} · ${c.claimType === "claim" ? "Ownership claim" : "Match tip"} · ${formatWhen(c.at)}`, "row-meta"),
                    ...(c.note ? [el("p", c.note)] : []),
                    ...(c.verificationProof ? [el("p", `Private verification: ${c.verificationProof}`, "row-meta")] : []),
                );
                cSec.append(cBox);
            }
            card.append(cSec);
        }

        // Moderation / Owner controls
        const acts = el("div", undefined, "badges");
        if (item.isOwner && item.status === "open" && !isStaff) {
            const retOwn = el("button", "Mark returned"); retOwn.type = "button";
            retOwn.addEventListener("click", () => { try { onModerate?.(item.id, { action: "mark_returned_own" }); } catch (e) { cardErr.textContent = e?.message || ""; } });
            const clsOwn = el("button", "Close listing"); clsOwn.type = "button";
            clsOwn.addEventListener("click", () => { try { onModerate?.(item.id, { action: "close_own" }); } catch (e) { cardErr.textContent = e?.message || ""; } });
            acts.append(retOwn, clsOwn);
        }
        if (isStaff) {
            for (const [actKey, actLabel] of [
                ["mark_returned", "Mark returned"],
                ["close", "Close listing"],
                [item.hidden ? "unhide" : "hide", item.hidden ? "Restore listing" : "Hide listing"],
                ["flag_suspicious", "Flag suspicious"],
                ...(item.hasDispute ? [["resolve_dispute", "Resolve dispute (Staff review)"]] : []),
            ]) {
                const b = el("button", actLabel); b.type = "button";
                b.addEventListener("click", () => { try { onModerate?.(item.id, { action: actKey }); } catch (e) { cardErr.textContent = e?.message || ""; } });
                acts.append(b);
            }
            if (item.moderationNote) card.append(el("p", `Staff moderation note: ${item.moderationNote}`, "row-meta"));
        }
        if (acts.children.length) card.append(acts);

        card.append(cardErr);
        cards.append(card);
    }
    listSec.append(cards);
    container.append(listSec);
}

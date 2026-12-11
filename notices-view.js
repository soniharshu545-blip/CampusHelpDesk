import { LOCATION_TYPES, noticeTargetDirectory, REGISTERED_LOCATIONS } from "./campus-locations.js";
import { el, options } from "./view.js";

const dateFormat = new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});

function formatWhen(iso) {
    if (!iso) return "Unavailable";
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? "Unavailable" : dateFormat.format(new Date(ms));
}

function toDatetimeLocalValue(iso) {
    if (!iso) return "";
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return "";
    const d = new Date(ms);
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildTargetSelect(selectedValue = "Campus-wide") {
    const select = el("select");
    select.name = "target";
    const { zones } = noticeTargetDirectory();

    const generalOpt = el("option", "Campus-wide");
    generalOpt.value = "Campus-wide";
    select.append(generalOpt);

    const bGroup = el("optgroup");
    bGroup.label = "Buildings & Hostels";
    for (const z of zones) {
        const opt = el("option", z);
        opt.value = z;
        bGroup.append(opt);
    }
    select.append(bGroup);

    const locGroup = el("optgroup");
    locGroup.label = "Specific Registered Locations";
    for (const loc of REGISTERED_LOCATIONS) {
        const opt = el("option", `${loc.label} (${LOCATION_TYPES[loc.type]})`);
        opt.value = loc.code;
        locGroup.append(opt);
    }
    select.append(locGroup);

    if (selectedValue) {
        const byLoc = REGISTERED_LOCATIONS.find(l => l.label.toLowerCase() === selectedValue.toLowerCase() || l.code.toLowerCase() === selectedValue.toLowerCase());
        select.value = byLoc ? byLoc.code : selectedValue;
        if (!select.value) select.value = "Campus-wide";
    }
    return select;
}

function labeled(labelText, control) {
    const label = el("label", labelText);
    label.append(control);
    return label;
}

/**
 * Render the Campus Notice Radar section for both students (read & filter active notices)
 * and helpdesk staff (create, edit, expire, and manually approve intelligence-drafted notices).
 */
export function renderNoticesSection(container, {
    isStaff = false,
    notices = [],
    storageState = { status: "ok", error: "" },
    filterState = { query: "", target: "all", includeExpired: false },
    editingNotice = null,
    intelligenceDraft = null,
    onFilterChange,
    onSubmitNotice,
    onEditNotice,
    onExpireNotice,
    onReactivateNotice,
    onCancelDraft,
} = {}) {
    if (!container) return;
    container.replaceChildren();

    // Corrupted / partial notice storage banner
    if (storageState?.error) {
        const errBanner = el("div", undefined, "intel-banner intel-banner-error");
        errBanner.setAttribute("role", "alert");
        errBanner.append(el("strong", "Notice storage warning"), el("p", storageState.error));
        container.append(errBanner);
    }

    // Filter controls (both Students & Staff)
    const filterBar = el("section", undefined, "notice-filters");
    filterBar.setAttribute("aria-label", "Filter announcements");

    const searchInput = el("input");
    searchInput.type = "search";
    searchInput.id = "notice-query";
    searchInput.placeholder = "Search announcements, buildings or codes";
    searchInput.value = filterState.query ?? "";
    searchInput.addEventListener("input", () => {
        onFilterChange?.({ ...filterState, query: searchInput.value });
    });

    const targetSelect = el("select");
    targetSelect.id = "notice-target-filter";
    const { zones } = noticeTargetDirectory();
    const targetEntries = { all: "All campus locations", "Campus-wide": "Campus-wide" };
    for (const z of zones) targetEntries[z] = z;
    options(targetSelect, targetEntries);
    targetSelect.value = filterState.target || "all";
    targetSelect.addEventListener("change", () => {
        onFilterChange?.({ ...filterState, query: searchInput.value, target: targetSelect.value });
    });

    filterBar.append(labeled("Search announcements", searchInput), labeled("Location / Building", targetSelect));

    if (isStaff) {
        const expWrap = el("label", undefined, "notice-checkbox-label");
        const expToggle = el("input");
        expToggle.type = "checkbox";
        expToggle.id = "notice-show-expired";
        expToggle.checked = Boolean(filterState.includeExpired);
        expToggle.addEventListener("change", () => {
            onFilterChange?.({ ...filterState, query: searchInput.value, target: targetSelect.value, includeExpired: expToggle.checked });
        });
        expWrap.append(expToggle, el("span", "Show expired notices"));
        filterBar.append(expWrap);
    }
    container.append(filterBar);

    // Staff-only Composer (Create, Edit, or Approve Intelligence Draft)
    if (isStaff) {
        const activeDraft = editingNotice || intelligenceDraft;
        const isEditing = Boolean(editingNotice);
        const fromIntel = Boolean(intelligenceDraft?.fromIntelligence && !isEditing);

        const composerSection = el("section", undefined, "intel-section");
        composerSection.dataset.section = "notice-composer";
        const heading = isEditing
            ? `Edit notice (${editingNotice.id})`
            : (fromIntel ? `Approve draft notice from intelligence (${intelligenceDraft.sourceFindingId || "Advisory"})` : "Publish new campus announcement");
        composerSection.append(el("h2", heading));

        if (fromIntel) {
            const warn = el("div", undefined, "intel-banner intel-banner-warn");
            warn.append(
                el("strong", "Manual verification required before publishing"),
                el("p", "This announcement was pre-filled from an unverified Campus Intelligence finding. Review wording cleanly, adjust target location, and check the approval box before publishing."),
            );
            composerSection.append(warn);
        }

        const form = el("form", undefined, "notice-form");
        const titleInput = el("input");
        titleInput.name = "title";
        titleInput.maxLength = 120;
        titleInput.required = true;
        titleInput.placeholder = "e.g. Scheduled Wi-Fi inspection in Neelkanth Hostel";
        titleInput.value = activeDraft?.title ?? "";

        const targetSelectInput = buildTargetSelect(
            isEditing ? (editingNotice.targetCode || editingNotice.targetLabel) : (intelligenceDraft?.target || "Campus-wide"),
        );

        const messageInput = el("textarea");
        messageInput.name = "message";
        messageInput.maxLength = 1500;
        messageInput.rows = 3;
        messageInput.required = true;
        messageInput.placeholder = "Share clear instructions, impacted buildings, and expected follow-up.";
        messageInput.value = activeDraft?.message ?? "";

        const expiryInput = el("input");
        expiryInput.type = "datetime-local";
        expiryInput.name = "expiresAt";
        expiryInput.value = isEditing ? toDatetimeLocalValue(editingNotice.expiresAt) : "";

        const grid = el("div", undefined, "review-fields");
        grid.append(
            labeled("Announcement title", titleInput),
            labeled("Target building or location", targetSelectInput),
        );

        form.append(grid, labeled("Announcement details", messageInput), labeled("Optional expiry date & time", expiryInput));

        let approvalBox = null;
        if (fromIntel) {
            const approveLabel = el("label", undefined, "notice-checkbox-label");
            approvalBox = el("input");
            approvalBox.type = "checkbox";
            approvalBox.name = "approved";
            approvalBox.id = "notice-intel-approve";
            approvalBox.checked = false;
            approveLabel.append(approvalBox, el("span", "I have manually verified this announcement and approve publishing it to students and staff."));
            form.append(approveLabel);
        }

        const err = el("p", "", "error");
        err.setAttribute("role", "alert");

        const btnRow = el("div", undefined, "badges");
        const submitBtn = el("button", isEditing ? "Save changes" : "Publish notice", "primary");
        submitBtn.type = "submit";
        btnRow.append(submitBtn);

        if (isEditing || fromIntel) {
            const cancelBtn = el("button", isEditing ? "Cancel edit" : "Discard draft");
            cancelBtn.type = "button";
            cancelBtn.addEventListener("click", () => onCancelDraft?.());
            btnRow.append(cancelBtn);
        }

        form.append(err, btnRow);
        form.addEventListener("submit", event => {
            event.preventDefault();
            err.textContent = "";
            try {
                onSubmitNotice?.({
                    id: isEditing ? editingNotice.id : null,
                    title: titleInput.value,
                    target: targetSelectInput.value,
                    message: messageInput.value,
                    expiresAt: expiryInput.value ? new Date(expiryInput.value).toISOString() : "",
                    fromIntelligence: fromIntel,
                    sourceFindingId: fromIntel ? intelligenceDraft.sourceFindingId : "",
                    approved: fromIntel ? Boolean(approvalBox?.checked) : true,
                });
            } catch (error) {
                err.textContent = error?.message || "Notice could not be saved.";
            }
        });

        composerSection.append(form);
        container.append(composerSection);
    }

    // Announcements Feed
    const feed = el("section", undefined, "intel-section");
    feed.dataset.section = "notices-feed";
    feed.append(
        el("h2", isStaff ? `Campus announcements (${notices.length})` : `Active campus announcements (${notices.length})`),
    );

    if (!notices.length) {
        const empty = el("div", undefined, "intel-empty");
        empty.append(
            el("strong", "No matching campus announcements"),
            el("p", isStaff
                ? "Publish an announcement above or adjust your search/location filter."
                : "There are currently no active campus announcements matching this filter.", "muted"),
        );
        feed.append(empty);
        container.append(feed);
        return;
    }

    const cards = el("div", undefined, "intel-cards");
    for (const notice of notices) {
        const card = el("article", undefined, `intel-card${notice.effectiveStatus === "active" ? " intel-card-featured" : ""}`);
        card.dataset.noticeId = notice.id;

        const badges = el("div", undefined, "badges");
        badges.append(
            el("span", notice.targetLabel, "pill pill-assigned"),
            el("span", notice.effectiveStatus === "expired" ? "Expired" : "Active",
                notice.effectiveStatus === "expired" ? "pill pill-resolved" : "pill pill-active"),
        );
        if (isStaff && notice.fromIntelligence && notice.sourceFindingId) {
            badges.append(el("span", `Approved from ${notice.sourceFindingId}`, "pill pill-advisory"));
        }

        const timeParts = [`Published ${formatWhen(notice.publishedAt)}`];
        if (notice.updatedAt && notice.updatedAt !== notice.publishedAt) {
            timeParts.push(`Updated ${formatWhen(notice.updatedAt)}`);
        }
        if (notice.expiresAt) {
            timeParts.push(`Expires ${formatWhen(notice.expiresAt)}`);
        }

        card.append(
            badges,
            el("h3", notice.title),
            el("p", notice.message, "original"),
            el("p", timeParts.join(" · "), "row-meta"),
        );

        if (isStaff) {
            const actions = el("div", undefined, "badges");
            const editBtn = el("button", "Edit notice");
            editBtn.type = "button";
            editBtn.addEventListener("click", () => onEditNotice?.(notice));
            actions.append(editBtn);

            if (notice.effectiveStatus === "active") {
                const expBtn = el("button", "Expire notice");
                expBtn.type = "button";
                expBtn.addEventListener("click", () => onExpireNotice?.(notice.id));
                actions.append(expBtn);
            } else {
                const reactivateBtn = el("button", "Reactivate");
                reactivateBtn.type = "button";
                reactivateBtn.addEventListener("click", () => onReactivateNotice?.(notice.id));
                actions.append(reactivateBtn);
            }
            card.append(actions);
        }

        cards.append(card);
    }

    feed.append(cards);
    container.append(feed);
}

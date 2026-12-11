import { REGISTERED_LOCATIONS } from "./campus-locations.js";
import { formatDateShort, formatWhen } from "./storage-utils.js";
import { POLL_STATUSES } from "./voting.js";
import { el, options } from "./view.js";

function labeled(text, control) {
    const lbl = el("label", text);
    lbl.append(control);
    return lbl;
}

function buildLocationSelect(name = "location") {
    const sel = el("select");
    sel.name = name;
    const opts = { "": "Campus-wide (optional)" };
    for (const loc of REGISTERED_LOCATIONS) opts[loc.label] = `${loc.label} · ${loc.building}`;
    options(sel, opts);
    return sel;
}

/**
 * Render Community Voting: Staff poll composer & suggestion approval + Student voting & proposal submission.
 */
export function renderVotingSection(container, {
    isStaff = false,
    data = { storageState: {}, polls: [], suggestions: [] },
    includeArchived = false,
    onToggleArchived,
    onCreatePoll,
    onSetPollStatus,
    onCastVote,
    onSuggestTopic,
    onSupportSuggestion,
    onReviewSuggestion,
} = {}) {
    if (!container) return;
    container.replaceChildren();

    const advisory = el("div", undefined, "intel-banner intel-banner-advisory");
    advisory.append(
        el("strong", "Campus Community Voting · Local Browser Demo"),
        el("p", "Community polls gather student priorities on non-emergency campus improvements. Voting stays separate from emergency triage and does not change complaint status or priority automatically."),
    );
    container.append(advisory);

    if (data.storageState?.error) {
        const errBanner = el("div", undefined, "intel-banner intel-banner-error");
        errBanner.setAttribute("role", "alert");
        errBanner.append(el("strong", "Voting storage warning"), el("p", data.storageState.error));
        container.append(errBanner);
    }

    // Staff Poll Composer
    if (isStaff) {
        const composerSec = el("section", undefined, "intel-section");
        composerSec.dataset.section = "voting-staff-composer";
        composerSec.append(el("h2", "Create a community poll"));

        const form = el("form", undefined, "notice-form");
        const qIn = el("input"); qIn.name = "question"; qIn.maxLength = 160; qIn.required = true;
        qIn.placeholder = "e.g. Where should next semester's extended library hours focus?";
        const descIn = el("textarea"); descIn.name = "description"; descIn.rows = 2; descIn.maxLength = 500;
        descIn.placeholder = "Background context for students (optional)";
        const optsIn = el("textarea"); optsIn.name = "options"; optsIn.rows = 3; optsIn.required = true;
        optsIn.placeholder = "One option per line (minimum 2 options)";

        const metaRow = el("div", undefined, "review-fields");
        const durIn = el("input"); durIn.type = "number"; durIn.name = "durationDays"; durIn.min = 1; durIn.max = 90; durIn.value = "7";
        const locSel = buildLocationSelect("location");
        metaRow.append(labeled("Poll duration (days)", durIn), labeled("Campus location", locSel));

        const pubWrap = el("label", undefined, "notice-checkbox-label");
        const pubCheck = el("input"); pubCheck.type = "checkbox"; pubCheck.name = "publishNow"; pubCheck.checked = true;
        pubWrap.append(pubCheck, el("span", "Publish poll immediately for students"));

        const err = el("p", "", "error"); err.setAttribute("role", "alert");
        const btn = el("button", "Create poll", "primary"); btn.type = "submit";
        form.append(
            labeled("Poll question", qIn),
            labeled("Context", descIn),
            labeled("Options (one per line)", optsIn),
            metaRow,
            pubWrap,
            err,
            btn,
        );
        form.addEventListener("submit", ev => {
            ev.preventDefault();
            err.textContent = "";
            try {
                onCreatePoll?.({
                    question: qIn.value,
                    description: descIn.value,
                    options: optsIn.value,
                    durationDays: Number(durIn.value),
                    location: locSel.value,
                    publishNow: pubCheck.checked,
                });
            } catch (error) {
                err.textContent = error?.message || "Could not create poll.";
            }
        });
        composerSec.append(form);
        container.append(composerSec);
    }

    // Active & Closed Polls List
    const pollsSec = el("section", undefined, "intel-section");
    pollsSec.dataset.section = "voting-polls";
    const pollsHead = el("div", undefined, "intel-section-head");
    const headTitle = el("div");
    headTitle.append(
        el("h2", `Campus polls (${data.polls.length})`),
        el("p", isStaff ? "Publish drafts, close polls early, or review aggregate percentages." : "One vote per account. Results appear after you vote or when the poll closes.", "muted"),
    );
    pollsHead.append(headTitle);

    if (isStaff) {
        const archWrap = el("label", undefined, "notice-checkbox-label");
        const archBox = el("input"); archBox.type = "checkbox"; archBox.checked = Boolean(includeArchived);
        archBox.addEventListener("change", () => onToggleArchived?.(archBox.checked));
        archWrap.append(archBox, el("span", "Show archived"));
        pollsHead.append(archWrap);
    }
    pollsSec.append(pollsHead);

    if (!data.polls.length) {
        const empty = el("div", undefined, "intel-empty");
        empty.append(el("strong", "No active polls right now"), el("p", isStaff ? "Create a poll above or approve a student proposal below." : "You can suggest a new poll topic below.", "muted"));
        pollsSec.append(empty);
    } else {
        const cards = el("div", undefined, "intel-cards");
        for (const poll of data.polls) {
            const card = el("article", undefined, "intel-card");
            card.dataset.pollId = poll.id;
            const badges = el("div", undefined, "badges");
            const stTone = poll.status === "active" ? "pill-active" : (poll.status === "draft" ? "pill-waiting" : "pill-resolved");
            badges.append(
                el("span", poll.id, "pill"),
                el("span", POLL_STATUSES[poll.status] ?? poll.status, `pill ${stTone}`),
            );
            if (poll.location) badges.append(el("span", poll.location, "pill"));
            if (poll.hasVoted) badges.append(el("span", "Voted", "pill pill-assigned"));

            card.append(
                badges,
                el("h3", poll.question),
                ...(poll.description ? [el("p", poll.description)] : []),
                el("p", `Closes: ${formatDateShort(poll.closesAt)}${poll.closedAt ? ` · Closed ${formatWhen(poll.closedAt)}` : ""}`, "row-meta"),
            );

            const voteErr = el("p", "", "error"); voteErr.setAttribute("role", "alert");

            if (poll.canVote) {
                const voteForm = el("form", undefined, "vote-options-form");
                for (const opt of poll.options) {
                    const row = el("label", undefined, "notice-checkbox-label");
                    const radio = el("input");
                    radio.type = "radio";
                    radio.name = `poll-${poll.id}`;
                    radio.value = opt.id;
                    row.append(radio, el("span", opt.label));
                    voteForm.append(row);
                }
                const voteBtn = el("button", "Cast vote", "primary");
                voteBtn.type = "submit";
                voteForm.append(voteBtn);
                voteForm.addEventListener("submit", ev => {
                    ev.preventDefault();
                    voteErr.textContent = "";
                    const chosen = voteForm.allDescendants
                        ? voteForm.allDescendants().find(n => n.type === "radio" && n.checked)
                        : [...voteForm.querySelectorAll("input[type='radio']")].find(n => n.checked);
                    if (!chosen) {
                        voteErr.textContent = "Select one option before submitting your vote.";
                        return;
                    }
                    try {
                        onCastVote?.(poll.id, chosen.value);
                    } catch (error) {
                        voteErr.textContent = error?.message || "Could not record vote.";
                    }
                });
                card.append(voteForm);
            } else {
                const list = el("div", undefined, "vote-results");
                for (const opt of poll.options) {
                    const row = el("div", undefined, "vote-result-row");
                    if (poll.canSeeResults) {
                        row.append(el("span", opt.label), el("strong", `${opt.votes} vote${opt.votes === 1 ? "" : "s"} (${opt.percent}%)`));
                    } else {
                        row.append(el("span", opt.label), el("span", "Results hidden until you vote or poll closes", "row-meta"));
                    }
                    list.append(row);
                }
                card.append(list);
                if (poll.canSeeResults) {
                    card.append(el("p", `Total votes recorded: ${poll.totalVotes}`, "row-meta"));
                }
            }

            if (isStaff) {
                const staffBtns = el("div", undefined, "badges");
                if (poll.status === "draft" || poll.status === "closed") {
                    const pub = el("button", poll.status === "draft" ? "Publish poll" : "Reopen poll");
                    pub.type = "button";
                    pub.addEventListener("click", () => {
                        try { onSetPollStatus?.(poll.id, "active"); } catch (e) { voteErr.textContent = e?.message || ""; }
                    });
                    staffBtns.append(pub);
                }
                if (poll.status === "active") {
                    const closeBtn = el("button", "Close poll");
                    closeBtn.type = "button";
                    closeBtn.addEventListener("click", () => {
                        try { onSetPollStatus?.(poll.id, "closed"); } catch (e) { voteErr.textContent = e?.message || ""; }
                    });
                    staffBtns.append(closeBtn);
                }
                if (poll.status !== "archived") {
                    const archBtn = el("button", "Archive");
                    archBtn.type = "button";
                    archBtn.addEventListener("click", () => {
                        try { onSetPollStatus?.(poll.id, "archived"); } catch (e) { voteErr.textContent = e?.message || ""; }
                    });
                    staffBtns.append(archBtn);
                }
                card.append(staffBtns);
            }
            card.append(voteErr);
            cards.append(card);
        }
        pollsSec.append(cards);
    }
    container.append(pollsSec);

    // Student Poll Topic Suggestions & Improvement Proposals
    const sugSec = el("section", undefined, "intel-section");
    sugSec.dataset.section = "voting-suggestions";
    sugSec.append(el("h2", "Poll suggestions & improvement proposals"));

    const sugForm = el("form", undefined, "notice-form");
    const topicIn = el("input"); topicIn.name = "topic"; topicIn.maxLength = 140; topicIn.required = true;
    topicIn.placeholder = "Suggest a topic for a campus vote (e.g. More bicycle racks near Hostel Block)";
    const ratIn = el("textarea"); ratIn.name = "rationale"; ratIn.rows = 2; ratIn.maxLength = 500;
    ratIn.placeholder = "Why this improvement would help (avoid personal emails/phone numbers)";
    const sugLoc = buildLocationSelect("location");
    const sugErr = el("p", "", "error"); sugErr.setAttribute("role", "alert");
    const sugBtn = el("button", "Submit suggestion", "primary"); sugBtn.type = "submit";
    sugForm.append(labeled("Proposed topic", topicIn), labeled("Details", ratIn), labeled("Related location", sugLoc), sugErr, sugBtn);
    sugForm.addEventListener("submit", ev => {
        ev.preventDefault();
        sugErr.textContent = "";
        try {
            onSuggestTopic?.({ topic: topicIn.value, rationale: ratIn.value, location: sugLoc.value });
        } catch (error) {
            sugErr.textContent = error?.message || "Could not submit suggestion.";
        }
    });
    sugSec.append(sugForm);

    if (!data.suggestions.length) {
        sugSec.append(el("p", "No student poll proposals submitted yet.", "muted"));
    } else {
        const cards = el("div", undefined, "intel-cards");
        for (const sug of data.suggestions) {
            const card = el("article", undefined, "intel-card intel-card-compact");
            const meta = el("div", undefined, "badges");
            meta.append(
                el("span", sug.id, "pill"),
                el("span", sug.statusLabel, `pill ${sug.status === "approved" ? "pill-active" : (sug.status === "pending" ? "pill-waiting" : "pill-resolved")}`),
                el("span", `${sug.supportCount} support${sug.supportCount === 1 ? "" : "s"}`, "pill"),
                ...(sug.location ? [el("span", sug.location, "pill")] : []),
            );
            card.append(meta, el("strong", sug.topic), ...(sug.rationale ? [el("p", sug.rationale)] : []));
            if (sug.staffNote) card.append(el("p", `Staff note: ${sug.staffNote}`, "row-meta"));

            const rowErr = el("p", "", "error"); rowErr.setAttribute("role", "alert");
            const acts = el("div", undefined, "badges");
            if (sug.canSupport) {
                const upBtn = el("button", "Support proposal");
                upBtn.type = "button";
                upBtn.addEventListener("click", () => {
                    try { onSupportSuggestion?.(sug.id); } catch (e) { rowErr.textContent = e?.message || ""; }
                });
                acts.append(upBtn);
            } else if (sug.hasSupported) {
                acts.append(el("span", "Supported", "pill pill-assigned"));
            }

            if (isStaff && sug.status === "pending") {
                const appBtn = el("button", "Approve & publish poll", "primary");
                appBtn.type = "button";
                appBtn.addEventListener("click", () => {
                    try { onReviewSuggestion?.(sug.id, { decision: "approve" }); } catch (e) { rowErr.textContent = e?.message || ""; }
                });
                const rejBtn = el("button", "Decline");
                rejBtn.type = "button";
                rejBtn.addEventListener("click", () => {
                    try { onReviewSuggestion?.(sug.id, { decision: "reject" }); } catch (e) { rowErr.textContent = e?.message || ""; }
                });
                acts.append(appBtn, rejBtn);
            }
            card.append(acts, rowErr);
            cards.append(card);
        }
        sugSec.append(cards);
    }

    container.append(sugSec);
}

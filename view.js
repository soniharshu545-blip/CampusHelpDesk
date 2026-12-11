import { categories } from "./rules.js";
import { availablePriorities, statuses, teams } from "./store.js";
import { findSimilarRequests, suggestTriage } from "./ai.js";
import { appendVoiceTranscript, createSpeechController, isSpeechRecognitionSupported, VOICE_LANGUAGES } from "./voice.js";
import { sanitizePhotoRecord } from "./photo.js";

export function el(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
}

export function options(select, values, emptyLabel) {
    select.replaceChildren();
    for (const [key, label] of Object.entries(emptyLabel ? { "": emptyLabel, ...values } : values)) {
        const option = el("option", label);
        option.value = key;
        select.append(option);
    }
}

const categoryNames = Object.fromEntries(Object.entries(categories).map(([key, item]) => [key, item.label]));
const dateFormat = new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});
const when = value => {
    const ms = Date.parse(value ?? "");
    return Number.isNaN(ms) ? "Unavailable" : dateFormat.format(new Date(ms));
};

function action(label, click, className) {
    const button = el("button", label, className);
    button.type = "button";
    button.addEventListener("click", click);
    return button;
}

function statusPill(status) {
    return el("span", statuses[status], "pill pill-" + status);
}

function cameraIndicatorBadge() {
    const badge = el("span", undefined, "photo-badge");
    badge.title = "Photo attached";
    badge.setAttribute("aria-label", "Photo attached");
    badge.setAttribute("role", "img");
    if (typeof document.createElementNS === "function") {
        const ns = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("width", "14");
        svg.setAttribute("height", "14");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2");
        svg.setAttribute("aria-hidden", "true");
        const body = document.createElementNS(ns, "path");
        body.setAttribute("d", "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z");
        const lens = document.createElementNS(ns, "circle");
        lens.setAttribute("cx", "12");
        lens.setAttribute("cy", "13");
        lens.setAttribute("r", "4");
        svg.append(body, lens);
        badge.append(svg);
    } else {
        badge.append(el("span", "Photo", "row-meta"));
    }
    return badge;
}

export function renderList(container, requests, selected, staff, choose) {
    container.replaceChildren();
    if (!requests.length) {
        container.append(el("p", "No requests match this view.", "empty"));
        return;
    }
    for (const request of requests) {
        const row = action(undefined, () => choose(request.id), "request-row");
        row.dataset.id = request.id;
        row.setAttribute("aria-current", String(request.id === selected));
        const meta = el("span", request.id + " · " + (staff ? request.sender : when(request.receivedAt)), "row-meta");
        const title = el("strong", request.subject);
        const badges = el("span", undefined, "badges");
        badges.append(statusPill(request.review.status));
        if (staff && request.review.priority) {
            badges.append(el("span", availablePriorities[request.review.priority], "priority priority-" + request.review.priority));
        }
        if (sanitizePhotoRecord(request?.photo)) {
            badges.append(cameraIndicatorBadge());
        }
        row.append(meta, title, badges);
        container.append(row);
    }
}

function labeled(labelText, control) {
    const label = el("label", labelText);
    label.append(control);
    return label;
}

function selector(name, values, current, emptyLabel) {
    const select = el("select");
    select.name = name;
    options(select, values, emptyLabel);
    select.value = current;
    return select;
}

function submitButton(label) {
    const button = el("button", label, "primary");
    button.type = "submit";
    return button;
}

function getDraft(drafts, id) {
    if (!drafts.has(id)) {
        drafts.set(id, { dirtyReview: new Set(), review: {}, replyDirty: false, reply: "", internalDirty: false, internalNote: "" });
    }
    return drafts.get(id);
}

export function clearReviewDraft(drafts, id) {
    const draft = drafts?.get(id);
    if (!draft) return;
    draft.dirtyReview.clear();
    draft.review = {};
}

export function clearReplyDraft(drafts, id) {
    const draft = drafts?.get(id);
    if (!draft) return;
    draft.replyDirty = false;
    draft.reply = "";
}

export function clearInternalNoteDraft(drafts, id) {
    const draft = drafts?.get(id);
    if (!draft) return;
    draft.internalDirty = false;
    draft.internalNote = "";
}

function assistant(getRequest, setReviewField, setReplyField) {
    const panel = el("section", undefined, "assistant");
    const header = el("div", undefined, "assistant-head");
    header.append(el("h3", "Triage assistant"), el("span", "Trial build", "assistant-label"));
    const hint = el("p", "Preview a suggested category, priority, and handoff. Staff still decide what goes to the assigned team.");
    const result = el("p", "", "assistant-result");
    result.setAttribute("role", "status");
    const draftArea = el("div", undefined, "draft-area");
    const generate = action("Generate AI draft", async () => {
        generate.disabled = true;
        result.textContent = "Preparing a draft…";
        draftArea.replaceChildren();
        try {
            const { id, subject, location, text, review } = getRequest();
            const proposed = await suggestTriage({
                id, subject, location, text,
                current: { category: review.category, priority: review.priority, team: review.team },
            });
            if (!proposed) {
                result.textContent = "The assistant isn’t connected yet. Continue with manual triage.";
                return;
            }
            result.textContent = "Review the recommendation before using it.";
            const summary = el("dl", undefined, "recommendation");
            for (const [label, item] of [
                ["Category", categoryNames[proposed.category]],
                ["Priority", availablePriorities[proposed.priority]],
                ["Team", teams[proposed.team]],
                ["Reason", proposed.reason],
                ["Handoff", proposed.handoff],
                ["Proposed reply", proposed.reply],
            ]) {
                if (typeof item === "string" && item) summary.append(el("dt", label), el("dd", item));
            }
            const apply = action("Use draft in review", () => {
                if (Object.hasOwn(categoryNames, proposed.category)) setReviewField("category", proposed.category);
                if (Object.hasOwn(availablePriorities, proposed.priority)) setReviewField("priority", proposed.priority);
                if (Object.hasOwn(teams, proposed.team)) setReviewField("team", proposed.team);
                if (typeof proposed.handoff === "string") setReviewField("handoff", proposed.handoff);
                if (typeof proposed.reply === "string") setReplyField(proposed.reply);
                result.textContent = "Copied to editable fields. Review and save the triage or send the reply when ready.";
                setReviewField("category", undefined, true);
            });
            draftArea.append(summary, apply);
        } catch {
            result.textContent = "The assistant couldn’t prepare a draft. Continue with manual triage.";
        } finally {
            generate.disabled = false;
        }
    }, "assistant-button");
    panel.append(header, hint, generate, result, draftArea);
    return panel;
}

function manualReview(request, draft, getOnSave) {
    const { review } = request;
    const valueFor = name => (draft.dirtyReview.has(name) ? draft.review[name] : review[name]);
    const form = el("form", undefined, "review-form");
    form.setAttribute("aria-label", "Manual triage");
    const grid = el("div", undefined, "review-fields");
    grid.append(
        labeled("Category", selector("category", categoryNames, valueFor("category"), "Choose category")),
        labeled("Priority", selector("priority", availablePriorities, valueFor("priority"), "Choose priority")),
        labeled("Assign to team", selector("team", teams, valueFor("team"), "Unassigned")),
        labeled("Status", selector("status", statuses, valueFor("status"))),
    );
    const handoff = el("textarea");
    handoff.name = "handoff";
    handoff.value = valueFor("handoff");
    handoff.maxLength = 600;
    handoff.rows = 2;
    handoff.placeholder = "Tell the receiving team what to check or do.";
    const error = el("p", "", "error");
    error.setAttribute("role", "alert");
    form.append(el("h3", "Manual triage"), grid, labeled("Team handoff", handoff), error, submitButton("Save triage"));

    const recordDraft = target => {
        if (!target?.name || !["category", "priority", "team", "status", "handoff"].includes(target.name)) return;
        draft.dirtyReview.add(target.name);
        draft.review[target.name] = target.value;
    };
    form.addEventListener("input", event => recordDraft(event.target));
    form.addEventListener("change", event => recordDraft(event.target));
    form.addEventListener("submit", event => {
        event.preventDefault();
        error.textContent = "";
        const failure = getOnSave()(Object.fromEntries(new FormData(form)));
        if (failure) {
            error.textContent = failure.message;
            form.elements[failure.field]?.focus();
        }
    });
    return form;
}

function updateComposer(draft, getOnSend) {
    const form = el("form", undefined, "reply-form");
    const reply = el("textarea");
    reply.name = "reply";
    reply.maxLength = 1200;
    reply.rows = 3;
    reply.required = true;
    reply.placeholder = "Tell the student what happens next.";
    if (draft.replyDirty) reply.value = draft.reply;
    reply.addEventListener("input", () => {
        draft.replyDirty = true;
        draft.reply = reply.value;
    });

    const voiceBar = el("div", undefined, "voice-inline");
    const langSelect = el("select");
    langSelect.setAttribute("aria-label", "Staff voice language");
    for (const lang of VOICE_LANGUAGES) {
        const opt = el("option", lang.label);
        opt.value = lang.code;
        langSelect.append(opt);
    }
    const micBtn = el("button", isSpeechRecognitionSupported() ? "Speak update" : "Voice unavailable", "voice-btn");
    micBtn.type = "button";
    const voiceHint = el("span", isSpeechRecognitionSupported() ? "Or type update manually." : "Speech input unavailable — type update below.", "row-meta");
    voiceHint.setAttribute("role", "status");

    const speech = createSpeechController({
        lang: langSelect.value,
        onInterim: preview => { voiceHint.textContent = `Listening: "${preview}"`; },
        onResult: transcript => {
            reply.value = appendVoiceTranscript(reply.value, transcript);
            draft.replyDirty = true;
            draft.reply = reply.value;
            voiceHint.textContent = "Speech added to editable reply. Review before clicking Send update.";
            reply.focus();
        },
        onError: msg => { voiceHint.textContent = msg; },
        onEnd: () => { micBtn.textContent = isSpeechRecognitionSupported() ? "Speak update" : "Voice unavailable"; },
    });

    micBtn.addEventListener("click", () => {
        if (speech.isListening()) {
            speech.stop();
            micBtn.textContent = "Speak update";
            voiceHint.textContent = "Voice stopped. Edit text and click Send update manually.";
            return;
        }
        const started = speech.start(langSelect.value);
        if (started) micBtn.textContent = "Stop speaking";
    });

    voiceBar.append(langSelect, micBtn, voiceHint);
    form.append(labeled("Reply to student", reply), voiceBar, submitButton("Send update"));
    form.addEventListener("submit", event => {
        event.preventDefault();
        const text = reply.value.trim();
        if (text) getOnSend()(text);
    });
    return { form, reply };
}

/**
 * Derive honest milestone states from recorded timestamps and status without inventing missing past transitions.
 */
export function buildJourneyMilestones(request, { workOrders = [], complaintProof = null } = {}) {
    const rev = request?.review ?? {};
    const status = rev.status || "new";
    const history = Array.isArray(rev.stageHistory) ? rev.stageHistory : [];
    const findEvent = stage => history.find(item => item.stage === stage || item.status === stage);

    const reviewedEv = findEvent("reviewed");
    const assignedEv = findEvent("assigned");
    const activeEv = findEvent("active");
    const waitingEv = findEvent("waiting");
    const resolvedEv = findEvent("resolved");
    const hasAnyReviewMeta = Boolean(rev.category || rev.priority || rev.team || status !== "new");

    const milestones = [
        {
            key: "submitted",
            label: "Submitted",
            state: "done",
            timeText: when(request.receivedAt),
            detail: "Request logged",
        },
        {
            key: "reviewed",
            label: "Reviewed",
            state: reviewedEv || hasAnyReviewMeta ? (status === "new" && !assignedEv ? "current" : "done") : "pending",
            timeText: reviewedEv ? when(reviewedEv.at) : (hasAnyReviewMeta ? "Time not recorded" : "Pending"),
            detail: rev.category ? `Category: ${categoryNames[rev.category] ?? rev.category}` : (hasAnyReviewMeta ? "Triage saved" : "Awaiting staff review"),
        },
        {
            key: "assigned",
            label: "Assigned",
            state: status === "assigned" ? "current" : (assignedEv ? "done" : (rev.team && status !== "new" ? "done" : "pending")),
            timeText: assignedEv ? when(assignedEv.at) : (status === "assigned" ? "Time not recorded" : (rev.team && status !== "new" ? "Time not recorded" : "Not recorded")),
            detail: rev.team ? `Team: ${teams[rev.team] ?? rev.team}` : "Pending team assignment",
        },
        {
            key: "active",
            label: "In progress",
            state: status === "active" ? "current" : (activeEv ? "done" : "pending"),
            timeText: activeEv ? when(activeEv.at) : (status === "active" ? "Time not recorded" : "Not recorded"),
            detail: status === "active" ? "Team working on request" : (activeEv ? "Work started" : "Not started / not recorded"),
        },
    ];

    if (status === "waiting" || waitingEv) {
        milestones.push({
            key: "waiting",
            label: "Waiting on student",
            state: status === "waiting" ? "current" : "done",
            timeText: waitingEv ? when(waitingEv.at) : "Time not recorded",
            detail: "Awaiting student response",
        });
    }

    if (Array.isArray(workOrders) && workOrders.length > 0) {
        const latestWo = workOrders[0];
        const woDone = latestWo.status === "completed";
        milestones.push({
            key: "workorder",
            label: "Work order",
            state: woDone ? "done" : "current",
            timeText: when(woDone ? (latestWo.completedAt || latestWo.updatedAt) : latestWo.createdAt),
            detail: `${latestWo.id}: ${latestWo.statusLabel || latestWo.status}`,
        });
    }

    if (complaintProof) {
        const fbOutcome = complaintProof.studentFeedback?.outcome;
        milestones.push({
            key: "proof",
            label: "Repair proof",
            state: fbOutcome === "persists" ? "current" : "done",
            timeText: complaintProof.uploadedAt ? when(complaintProof.uploadedAt) : "Time not recorded",
            detail: fbOutcome === "resolved"
                ? "Student confirmed fixed"
                : (fbOutcome === "persists" ? "Student reported issue persists" : "Before/After evidence attached"),
        });
    }

    milestones.push({
        key: "resolved",
        label: "Resolved",
        state: status === "resolved" ? "done" : "pending",
        timeText: resolvedEv ? when(resolvedEv.at) : (status === "resolved" ? "Time not recorded" : "Pending"),
        detail: status === "resolved" ? "Marked resolved" : "Open",
    });

    return milestones;
}

function journeySection(request, extras = {}) {
    const section = el("section", undefined, "journey");
    section.dataset.section = "journey";
    const head = el("div", undefined, "journey-head");
    const updateCount = Array.isArray(request.review?.updates) ? request.review.updates.length : 0;
    head.append(
        el("h3", "Complaint journey"),
        el("span", `${updateCount} staff update${updateCount === 1 ? "" : "s"}`, "row-meta"),
    );

    const list = el("ol", undefined, "journey-steps");
    for (const step of buildJourneyMilestones(request, extras)) {
        const li = el("li", undefined, `journey-step journey-${step.state}`);
        const badge = el("span", step.label, "journey-title");
        const meta = el("span", `${step.timeText} · ${step.detail}`, "row-meta");
        li.append(badge, meta);
        list.append(li);
    }

    section.append(head, list);
    return section;
}

function internalNotesSection(request, draft, getOnAddInternalNote) {
    const notes = Array.isArray(request.review?.internalNotes) ? request.review.internalNotes : [];
    const section = el("section", undefined, "internal-notes");
    section.dataset.section = "internal-notes";
    const head = el("div", undefined, "assistant-head");
    head.append(el("h3", "Private internal staff notes"), el("span", "Staff only · Hidden from students", "assistant-label"));
    section.append(head);

    const list = el("div", undefined, "internal-notes-list");
    if (!notes.length) {
        list.append(el("p", "No internal notes recorded for this complaint.", "muted"));
    } else {
        for (const note of notes) {
            const item = el("article", undefined, "update internal-note-item");
            item.append(el("p", `${note.author} · ${when(note.at)}`, "row-meta"), el("p", note.text, "original"));
            list.append(item);
        }
    }
    section.append(list);

    const form = el("form", undefined, "internal-note-form");
    const input = el("textarea");
    input.name = "internalNote";
    input.maxLength = 1000;
    input.rows = 2;
    input.required = true;
    input.placeholder = "Private internal note (never shown to students)…";
    if (draft.internalDirty) input.value = draft.internalNote;
    input.addEventListener("input", () => {
        draft.internalDirty = true;
        draft.internalNote = input.value;
    });
    const saveBtn = el("button", "Save internal note");
    saveBtn.type = "submit";
    form.append(labeled("Add internal note", input), saveBtn);
    form.addEventListener("submit", event => {
        event.preventDefault();
        const text = input.value.trim();
        if (text) getOnAddInternalNote?.()(text);
    });
    section.append(form);
    return section;
}

function history(updates) {
    const section = el("section", undefined, "thread");
    section.append(el("h3", "Updates"));
    if (!updates.length) {
        section.append(el("p", "No updates have been sent.", "muted"));
    }
    for (const update of updates) {
        const article = el("article", undefined, "update");
        article.append(el("p", update.author + " · " + when(update.at), "row-meta"), el("p", update.text, "original"));
        section.append(article);
    }
    return section;
}

function ticketHead(request) {
    const cap = el("header", undefined, "ticket-head");
    const metadata = el("div", undefined, "ticket-meta");
    metadata.append(el("span", request.id), statusPill(request.review.status));
    cap.append(metadata, el("h2", request.subject),
        el("p", request.sender + " · " + request.channel + " · " + when(request.receivedAt), "muted"));
    return cap;
}

function assignmentSection(request, staff) {
    if (staff && request.review.team && request.review.handoff) {
        const assignment = el("section", undefined, "request-body");
        assignment.dataset.section = "assigned";
        assignment.append(el("h3", "Assigned work"), el("p", teams[request.review.team], "location"),
            el("p", request.review.handoff, "original"));
        return assignment;
    }
    if (!staff && request.review.team) {
        const owner = el("p", "Assigned to " + teams[request.review.team], "owner");
        owner.dataset.section = "assigned";
        return owner;
    }
    return null;
}

function duplicatesSection(matches, onSelect) {
    if (!matches.length) return null;
    const section = el("section", undefined, "request-body");
    section.dataset.section = "duplicates";
    section.append(el("h3", `Possible duplicate or related requests (${matches.length})`));
    for (const match of matches) {
        const card = el("article", undefined, "update");
        const header = el("div", undefined, "badges");
        const idButton = onSelect
            ? action(match.id, () => onSelect(match.id), "pill")
            : el("span", match.id, "pill");
        header.append(idButton, statusPill(match.status), el("strong", match.subject));
        const note = match.status === "resolved"
            ? `${match.reasons.join(" · ")} (Previously resolved)`
            : match.reasons.join(" · ");
        card.append(header, el("p", note, "row-meta"));
        section.append(card);
    }
    return section;
}

function syncTicketInPlace(container, request, staff, draft, matches, onSelect, { workOrders = [], complaintProof = null, onRenderTicketExtras } = {}) {
    container._request = request;
    const oldHead = container.querySelector(".ticket-head");
    if (oldHead) oldHead.replaceWith(ticketHead(request));

    const oldJourney = container.querySelector('[data-section="journey"]');
    if (oldJourney) oldJourney.replaceWith(journeySection(request, { workOrders, complaintProof }));

    const oldExtras = container.querySelector('[data-section="ticket-workorders-slot"]');
    if (oldExtras && onRenderTicketExtras) {
        onRenderTicketExtras(oldExtras, request);
    }

    const oldDuplicates = container.querySelector('[data-section="duplicates"]');
    const nextDuplicates = staff ? duplicatesSection(matches, onSelect) : null;
    if (oldDuplicates && nextDuplicates) oldDuplicates.replaceWith(nextDuplicates);
    else if (oldDuplicates) oldDuplicates.remove();
    else if (nextDuplicates) {
        const anchor = container.querySelector('[data-section="assigned"]')
            ?? container.querySelector(".assistant")
            ?? container.querySelector(".thread");
        if (anchor) anchor.before(nextDuplicates);
    }

    const oldAssigned = container.querySelector('[data-section="assigned"]');
    const nextAssigned = assignmentSection(request, staff);
    if (oldAssigned && nextAssigned) oldAssigned.replaceWith(nextAssigned);
    else if (oldAssigned) oldAssigned.remove();
    else if (nextAssigned) {
        const anchor = container.querySelector(".assistant") ?? container.querySelector(".thread");
        if (anchor) anchor.before(nextAssigned);
    }

    if (staff) {
        const reviewForm = container.querySelector(".review-form");
        if (reviewForm) {
            for (const name of ["category", "priority", "team", "status", "handoff"]) {
                const field = reviewForm.elements[name];
                if (field && !draft.dirtyReview.has(name)) {
                    field.value = request.review[name];
                }
            }
            const error = reviewForm.querySelector(".error");
            if (error && !draft.dirtyReview.size) error.textContent = "";
        }
        const replyField = container.querySelector(".reply-form")?.elements.reply;
        if (replyField && !draft.replyDirty) {
            replyField.value = "";
        }

        const oldNotesList = container.querySelector(".internal-notes-list");
        if (oldNotesList) {
            const notes = Array.isArray(request.review?.internalNotes) ? request.review.internalNotes : [];
            const nextList = el("div", undefined, "internal-notes-list");
            if (!notes.length) {
                nextList.append(el("p", "No internal notes recorded for this complaint.", "muted"));
            } else {
                for (const note of notes) {
                    const item = el("article", undefined, "update internal-note-item");
                    item.append(el("p", `${note.author} · ${when(note.at)}`, "row-meta"), el("p", note.text, "original"));
                    nextList.append(item);
                }
            }
            oldNotesList.replaceWith(nextList);
        }
        const internalField = container.querySelector(".internal-note-form")?.elements.internalNote;
        if (internalField && !draft.internalDirty) {
            internalField.value = "";
        }
    }

    const oldThread = container.querySelector(".thread");
    if (oldThread) oldThread.replaceWith(history(request.review.updates));
}

function ticketPhotoSection(request, getOnOpenPhoto) {
    const cleanPhoto = sanitizePhotoRecord(request?.photo);
    if (!cleanPhoto) return null;

    const box = el("div", undefined, "ticket-photo-box");
    box.dataset.section = "ticket-photo";
    const dims = cleanPhoto.width && cleanPhoto.height ? ` · ${cleanPhoto.width}×${cleanPhoto.height}` : "";
    const labelRow = el("div", undefined, "badges");
    labelRow.append(el("span", "Attached photo", "location"), el("span", `${cleanPhoto.fileName}${dims}`, "row-meta"));

    const thumbBtn = el("button", undefined, "photo-thumb-btn");
    thumbBtn.type = "button";
    thumbBtn.setAttribute("aria-label", `View attached photo: ${cleanPhoto.fileName}`);
    const img = el("img", undefined, "ticket-photo-thumb");
    img.src = cleanPhoto.dataUrl;
    img.alt = "Attached complaint photo thumbnail";
    const fallback = el("p", "Image preview could not be loaded.", "error");
    fallback.hidden = true;
    img.addEventListener?.("error", () => {
        img.hidden = true;
        fallback.hidden = false;
        thumbBtn.disabled = true;
    });
    thumbBtn.append(img, el("span", "Click to enlarge", "row-meta"));
    thumbBtn.addEventListener("click", () => {
        if (!img.hidden) getOnOpenPhoto()?.(cleanPhoto, thumbBtn);
    });

    box.append(labelRow, thumbBtn, fallback);
    return box;
}

export function renderTicket(container, request, staff, onSave, onSend, drafts = new Map(), {
    allRequests = [], onSelect, onAddInternalNote, onLocateProblem, onOpenPhoto,
    workOrders = [], complaintProof = null, onRenderTicketExtras,
} = {}) {
    container._onSave = onSave;
    container._onSend = onSend;
    container._onAddInternalNote = onAddInternalNote;
    container._onLocateProblem = onLocateProblem;
    container._onOpenPhoto = onOpenPhoto;
    container._onRenderTicketExtras = onRenderTicketExtras;
    container._request = request;
    if (!request) {
        container.dataset.requestId = "";
        container.dataset.staff = "";
        container.replaceChildren(el("p", "Select a request to see its details.", "empty"));
        return;
    }
    const matches = staff ? findSimilarRequests(request, allRequests) : [];
    const draft = getDraft(drafts, request.id);
    if (container.dataset.requestId === request.id && container.dataset.staff === String(Boolean(staff))) {
        syncTicketInPlace(container, request, staff, draft, matches, onSelect, {
            workOrders, complaintProof, onRenderTicketExtras: container._onRenderTicketExtras,
        });
        return;
    }

    container.dataset.requestId = request.id;
    container.dataset.staff = String(Boolean(staff));
    container.replaceChildren();

    const original = el("section", undefined, "request-body");
    original.append(el("h3", "Original report"));
    const d = request.locationDetails;
    if (d && (d.building || d.floor || d.room || d.landmark)) {
        const structuredLine = [d.area, d.building, d.floor, d.room, d.landmark].filter(Boolean).join(" → ");
        original.append(el("p", structuredLine, "location"));
    } else if (request.location) {
        original.append(el("p", request.location, "location"));
    }
    original.append(el("p", request.text, "original"));
    if (container._onLocateProblem) {
        const locRow = el("div", undefined, "badges");
        const locateBtn = el("button", "Locate Problem", "locate-btn");
        locateBtn.type = "button";
        locateBtn.addEventListener("click", () => container._onLocateProblem?.(container._request));
        locRow.append(locateBtn);
        original.append(locRow);
    }
    const photoSec = ticketPhotoSection(request, () => container._onOpenPhoto);
    if (photoSec) original.append(photoSec);
    container.append(ticketHead(request), original, journeySection(request, { workOrders, complaintProof }));

    if (container._onRenderTicketExtras) {
        const extrasEl = el("div", undefined, "ticket-extras");
        extrasEl.dataset.section = "ticket-workorders-slot";
        container._onRenderTicketExtras(extrasEl, request);
        container.append(extrasEl);
    }

    if (staff) {
        const duplicates = duplicatesSection(matches, onSelect);
        if (duplicates) container.append(duplicates);
    }

    const assigned = assignmentSection(request, staff);
    if (assigned) container.append(assigned);

    if (staff) {
        const review = manualReview(request, draft, () => container._onSave);
        const composer = updateComposer(draft, () => container._onSend);
        const setReviewField = (name, value, focusOnly) => {
            const field = review.elements[name];
            if (!field) return;
            if (focusOnly) { field.focus(); return; }
            const capped = field.maxLength > 0 ? value.slice(0, field.maxLength) : value;
            field.value = capped;
            draft.dirtyReview.add(name);
            draft.review[name] = capped;
        };
        const setReplyField = value => {
            const capped = composer.reply.maxLength > 0 ? value.slice(0, composer.reply.maxLength) : value;
            composer.reply.value = capped;
            draft.replyDirty = true;
            draft.reply = capped;
        };
        container.append(
            assistant(() => container._request, setReviewField, setReplyField),
            review,
            internalNotesSection(request, draft, () => container._onAddInternalNote),
            composer.form,
        );
    }
    container.append(history(request.review.updates));
}

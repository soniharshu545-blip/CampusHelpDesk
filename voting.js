import {
    cleanText, makeId, requireSignedIn, requireStaff, safeReadStorage, safeWriteStorage, scrubContactPII, isPlainObject,
} from "./storage-utils.js";

export const VOTING_STORAGE_KEY = "campus-helpdesk-polls-v1";
export const POLL_STATUSES = { draft: "Draft", active: "Active", closed: "Closed", archived: "Archived" };
export const SUGGESTION_STATUSES = { pending: "Pending review", approved: "Approved into poll", rejected: "Declined" };

function validOption(opt) {
    return isPlainObject(opt)
        && typeof opt.id === "string" && opt.id.trim().length > 0
        && typeof opt.label === "string" && opt.label.trim().length > 0
        && typeof opt.votes === "number" && Number.isInteger(opt.votes) && opt.votes >= 0;
}

function validPoll(entry) {
    return isPlainObject(entry)
        && typeof entry.id === "string" && entry.id.trim().length > 0
        && typeof entry.question === "string" && entry.question.trim().length > 0
        && Array.isArray(entry.options) && entry.options.length >= 2 && entry.options.every(validOption)
        && Object.hasOwn(POLL_STATUSES, entry.status)
        && typeof entry.createdAt === "string" && !Number.isNaN(Date.parse(entry.createdAt))
        && typeof entry.closesAt === "string" && !Number.isNaN(Date.parse(entry.closesAt));
}

function sanitizePoll(entry) {
    return {
        id: cleanText(entry.id, 40),
        question: cleanText(entry.question, 160),
        description: cleanText(entry.description, 500),
        location: cleanText(entry.location, 100),
        status: entry.status,
        durationDays: Number.isInteger(entry.durationDays) && entry.durationDays > 0 ? entry.durationDays : 7,
        options: entry.options.map(o => ({
            id: cleanText(o.id, 40),
            label: cleanText(o.label, 120),
            votes: o.votes,
        })),
        // Intentionally stores ONLY participation flags (never option choice per student).
        voterIds: Array.isArray(entry.voterIds)
            ? [...new Set(entry.voterIds.filter(id => typeof id === "string" && id.trim()))]
            : [],
        sourceSuggestionId: cleanText(entry.sourceSuggestionId, 40),
        createdAt: entry.createdAt,
        publishedAt: typeof entry.publishedAt === "string" && !Number.isNaN(Date.parse(entry.publishedAt)) ? entry.publishedAt : "",
        closesAt: entry.closesAt,
        closedAt: typeof entry.closedAt === "string" && !Number.isNaN(Date.parse(entry.closedAt)) ? entry.closedAt : "",
    };
}

function validSuggestion(entry) {
    return isPlainObject(entry)
        && typeof entry.id === "string" && entry.id.trim().length > 0
        && typeof entry.topic === "string" && entry.topic.trim().length > 0
        && Object.hasOwn(SUGGESTION_STATUSES, entry.status)
        && typeof entry.createdAt === "string" && !Number.isNaN(Date.parse(entry.createdAt));
}

function sanitizeSuggestion(entry) {
    return {
        id: cleanText(entry.id, 40),
        topic: scrubContactPII(cleanText(entry.topic, 140)),
        rationale: scrubContactPII(cleanText(entry.rationale, 500)),
        location: cleanText(entry.location, 100),
        status: entry.status,
        supporterIds: Array.isArray(entry.supporterIds)
            ? [...new Set(entry.supporterIds.filter(id => typeof id === "string" && id.trim()))]
            : [],
        createdById: typeof entry.createdById === "string" ? entry.createdById : "",
        createdAt: entry.createdAt,
        reviewedAt: typeof entry.reviewedAt === "string" && !Number.isNaN(Date.parse(entry.reviewedAt)) ? entry.reviewedAt : "",
        staffNote: cleanText(entry.staffNote, 240),
        linkedPollId: cleanText(entry.linkedPollId, 40),
    };
}

const emptyVotingData = () => ({ polls: [], suggestions: [] });

function sanitizeStoragePayload(parsed) {
    const hasPolls = Object.hasOwn(parsed, "polls");
    const hasSuggestions = Object.hasOwn(parsed, "suggestions");
    if ((hasPolls && !Array.isArray(parsed.polls)) || (hasSuggestions && !Array.isArray(parsed.suggestions)) || (!hasPolls && !hasSuggestions)) {
        return {
            status: "corrupted",
            writable: false,
            data: emptyVotingData(),
            skippedCount: 0,
            error: "Saved voting data has an unexpected structure. Existing storage was left untouched.",
        };
    }

    let skippedCount = 0;
    const polls = [];
    for (const row of parsed.polls ?? []) {
        if (validPoll(row)) polls.push(sanitizePoll(row));
        else skippedCount++;
    }
    const suggestions = [];
    for (const row of parsed.suggestions ?? []) {
        if (validSuggestion(row)) suggestions.push(sanitizeSuggestion(row));
        else skippedCount++;
    }

    return {
        status: skippedCount > 0 ? "partial" : "ok",
        writable: true,
        data: { polls, suggestions },
        skippedCount,
        error: skippedCount > 0 ? "Some malformed poll records were skipped while preserving valid voting data." : "",
    };
}

export function readVotingStorageState() {
    return safeReadStorage(VOTING_STORAGE_KEY, emptyVotingData, sanitizeStoragePayload, "community voting data");
}

function saveVotingPayload(data) {
    safeWriteStorage(
        VOTING_STORAGE_KEY,
        data,
        "Storage is full. Your poll or vote was not saved, and existing data remains untouched.",
    );
}

export function effectivePollStatus(poll, nowMs = Date.now()) {
    if (!poll) return "closed";
    if (poll.status === "archived" || poll.status === "closed" || poll.status === "draft") return poll.status;
    const closesMs = Date.parse(poll.closesAt ?? "");
    if (!Number.isNaN(closesMs) && closesMs <= nowMs) return "closed";
    return "active";
}

function presentPollForActor(poll, actor, nowMs = Date.now()) {
    const isStaff = actor?.role === "Staff";
    const status = effectivePollStatus(poll, nowMs);
    const hasVoted = Boolean(actor?.id && poll.voterIds.includes(actor.id));
    const totalVotes = poll.options.reduce((sum, o) => sum + o.votes, 0);
    const canSeeResults = isStaff || hasVoted || status === "closed" || status === "archived";

    return {
        id: poll.id,
        question: poll.question,
        description: poll.description,
        location: poll.location,
        status,
        rawStatus: poll.status,
        durationDays: poll.durationDays,
        createdAt: poll.createdAt,
        publishedAt: poll.publishedAt,
        closesAt: poll.closesAt,
        closedAt: poll.closedAt,
        sourceSuggestionId: poll.sourceSuggestionId,
        hasVoted,
        canVote: Boolean(actor?.id && status === "active" && !hasVoted),
        canSeeResults,
        totalVotes: canSeeResults ? totalVotes : null,
        options: poll.options.map(o => ({
            id: o.id,
            label: o.label,
            votes: canSeeResults ? o.votes : null,
            percent: canSeeResults ? (totalVotes > 0 ? Math.round((o.votes / totalVotes) * 100) : 0) : null,
        })),
    };
}

function presentSuggestionForActor(sug, actor) {
    const isStaff = actor?.role === "Staff";
    const hasSupported = Boolean(actor?.id && sug.supporterIds.includes(actor.id));
    return {
        id: sug.id,
        topic: sug.topic,
        rationale: sug.rationale,
        location: sug.location,
        status: sug.status,
        statusLabel: SUGGESTION_STATUSES[sug.status],
        supportCount: sug.supporterIds.length,
        hasSupported,
        isMine: Boolean(actor?.id && sug.createdById === actor.id),
        createdAt: sug.createdAt,
        reviewedAt: sug.reviewedAt,
        staffNote: sug.staffNote,
        linkedPollId: sug.linkedPollId,
        canSupport: Boolean(actor?.id && sug.status === "pending" && !hasSupported && !isStaff ? true : (actor?.id && sug.status === "pending" && !hasSupported)),
    };
}

/**
 * List polls and student suggestions formatted strictly for the signed-in actor without leaking voter identities.
 */
export function listCommunityVotingData(actor, { includeArchived = false } = {}, nowMs = Date.now()) {
    const state = readVotingStorageState();
    const isStaff = actor?.role === "Staff";
    const polls = state.data.polls
        .map(p => presentPollForActor(p, actor, nowMs))
        .filter(p => (isStaff ? (includeArchived || p.status !== "archived") : (p.status === "active" || p.status === "closed")))
        .sort((a, b) => {
            if (a.status === "active" && b.status !== "active") return -1;
            if (b.status === "active" && a.status !== "active") return 1;
            return Date.parse(b.createdAt) - Date.parse(a.createdAt);
        });

    const suggestions = state.data.suggestions
        .map(s => presentSuggestionForActor(s, actor))
        .filter(s => isStaff || s.status !== "rejected" || s.isMine)
        .sort((a, b) => b.supportCount - a.supportCount || Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return {
        storageState: { status: state.status, writable: state.writable, skippedCount: state.skippedCount, error: state.error },
        polls,
        suggestions,
    };
}

function normalizePollOptions(rawOptions) {
    const arr = Array.isArray(rawOptions)
        ? rawOptions
        : String(rawOptions ?? "").split(/\r?\n|,/).map(s => s.trim());
    const clean = [];
    const seen = new Set();
    for (const item of arr) {
        const label = cleanText(typeof item === "string" ? item : item?.label, 120);
        if (!label) continue;
        const lower = label.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        clean.push({ id: `OPT-${clean.length + 1}`, label, votes: 0 });
    }
    return clean;
}

export function createPoll({ question, description = "", options, durationDays = 7, location = "", publishNow = true, sourceSuggestionId = "" }, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can create community polls.");
    const state = readVotingStorageState();
    if (!state.writable) throw new Error(state.error);

    const cleanQ = cleanText(question, 160);
    if (!cleanQ) throw new Error("Enter a poll question.");
    const normOpts = normalizePollOptions(options);
    if (normOpts.length < 2) throw new Error("Provide at least two distinct options.");
    if (normOpts.length > 10) throw new Error("A poll can contain at most 10 options.");

    const days = Number(durationDays);
    if (!Number.isFinite(days) || days < 1 || days > 90) {
        throw new Error("Poll duration must be between 1 and 90 days.");
    }

    const createdAt = new Date(nowMs).toISOString();
    const closesAt = new Date(nowMs + Math.round(days) * 86_400_000).toISOString();
    const poll = {
        id: makeId("POLL"),
        question: cleanQ,
        description: cleanText(description, 500),
        location: cleanText(location, 100),
        status: publishNow ? "active" : "draft",
        durationDays: Math.round(days),
        options: normOpts,
        voterIds: [],
        sourceSuggestionId: cleanText(sourceSuggestionId, 40),
        createdAt,
        publishedAt: publishNow ? createdAt : "",
        closesAt,
        closedAt: "",
    };

    saveVotingPayload({ ...state.data, polls: [poll, ...state.data.polls] });
    return poll.id;
}

export function setPollStatus(pollId, nextStatus, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can update poll lifecycle status.");
    if (!["active", "closed", "archived"].includes(nextStatus)) {
        throw new Error("Choose a valid poll status.");
    }
    const state = readVotingStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.polls.findIndex(p => p.id === pollId);
    if (idx < 0) throw new Error("Poll not found.");

    const current = state.data.polls[idx];
    const nowIso = new Date(nowMs).toISOString();
    let closesAt = current.closesAt;
    if (nextStatus === "active" && Date.parse(closesAt) <= nowMs) {
        closesAt = new Date(nowMs + (current.durationDays || 7) * 86_400_000).toISOString();
    }

    const updated = {
        ...current,
        status: nextStatus,
        closesAt,
        publishedAt: nextStatus === "active" ? (current.publishedAt || nowIso) : current.publishedAt,
        closedAt: nextStatus === "closed" || nextStatus === "archived" ? nowIso : "",
    };

    const nextPolls = [...state.data.polls];
    nextPolls[idx] = updated;
    saveVotingPayload({ ...state.data, polls: nextPolls });
    return presentPollForActor(updated, actor, nowMs);
}

export function castPollVote(pollId, optionId, actor, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in before voting on a poll.");
    const state = readVotingStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.polls.findIndex(p => p.id === pollId);
    if (idx < 0) throw new Error("Poll not found.");

    const current = state.data.polls[idx];
    if (effectivePollStatus(current, nowMs) !== "active") {
        throw new Error("This poll is not currently accepting votes.");
    }
    if (current.voterIds.includes(actor.id)) {
        throw new Error("You have already voted on this poll.");
    }

    const optIdx = current.options.findIndex(o => o.id === optionId);
    if (optIdx < 0) {
        throw new Error("Select a valid option before voting.");
    }

    const nextOptions = current.options.map((o, i) => (i === optIdx ? { ...o, votes: o.votes + 1 } : o));
    const updated = {
        ...current,
        options: nextOptions,
        voterIds: [...current.voterIds, actor.id],
    };

    const nextPolls = [...state.data.polls];
    nextPolls[idx] = updated;
    saveVotingPayload({ ...state.data, polls: nextPolls });
    return presentPollForActor(updated, actor, nowMs);
}

export function suggestPollTopic({ topic, rationale = "", location = "" }, actor, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in to suggest a campus improvement topic.");
    const state = readVotingStorageState();
    if (!state.writable) throw new Error(state.error);

    const cleanTopic = scrubContactPII(cleanText(topic, 140));
    if (!cleanTopic) throw new Error("Enter a campus poll topic or improvement proposal.");

    const cleanRationale = scrubContactPII(cleanText(rationale, 500));
    const duplicate = state.data.suggestions.some(
        s => s.status === "pending" && s.topic.toLowerCase() === cleanTopic.toLowerCase(),
    );
    if (duplicate) {
        throw new Error("A similar pending proposal already exists — consider supporting it instead.");
    }

    const entry = {
        id: makeId("PROP"),
        topic: cleanTopic,
        rationale: cleanRationale,
        location: cleanText(location, 100),
        status: "pending",
        supporterIds: [actor.id],
        createdById: actor.id,
        createdAt: new Date(nowMs).toISOString(),
        reviewedAt: "",
        staffNote: "",
        linkedPollId: "",
    };

    saveVotingPayload({ ...state.data, suggestions: [entry, ...state.data.suggestions] });
    return entry.id;
}

export function supportPollSuggestion(suggestionId, actor) {
    requireSignedIn(actor, "Sign in to support a proposal.");
    const state = readVotingStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.suggestions.findIndex(s => s.id === suggestionId);
    if (idx < 0) throw new Error("Proposal not found.");

    const current = state.data.suggestions[idx];
    if (current.status !== "pending") {
        throw new Error("Only pending proposals can be upvoted.");
    }
    if (current.supporterIds.includes(actor.id)) {
        throw new Error("You have already supported this proposal.");
    }

    const updated = { ...current, supporterIds: [...current.supporterIds, actor.id] };
    const nextSuggestions = [...state.data.suggestions];
    nextSuggestions[idx] = updated;
    saveVotingPayload({ ...state.data, suggestions: nextSuggestions });
    return presentSuggestionForActor(updated, actor);
}

export function reviewPollSuggestion(suggestionId, { decision, options = ["Prioritize this issue", "Keep current schedule", "Needs more discussion"], durationDays = 7, staffNote = "" }, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can review student poll suggestions.");
    if (!["approve", "reject"].includes(decision)) {
        throw new Error("Choose approve or reject.");
    }
    const state = readVotingStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.suggestions.findIndex(s => s.id === suggestionId);
    if (idx < 0) throw new Error("Proposal not found.");
    const current = state.data.suggestions[idx];

    const nowIso = new Date(nowMs).toISOString();
    let linkedPollId = current.linkedPollId;
    let nextPolls = state.data.polls;

    if (decision === "approve") {
        const normOpts = normalizePollOptions(options);
        if (normOpts.length < 2) throw new Error("Provide at least two poll options to approve this proposal.");
        const days = Math.max(1, Math.min(90, Math.round(Number(durationDays) || 7)));
        const newPoll = {
            id: makeId("POLL"),
            question: current.topic,
            description: current.rationale,
            location: current.location,
            status: "active",
            durationDays: days,
            options: normOpts,
            voterIds: [],
            sourceSuggestionId: current.id,
            createdAt: nowIso,
            publishedAt: nowIso,
            closesAt: new Date(nowMs + days * 86_400_000).toISOString(),
            closedAt: "",
        };
        linkedPollId = newPoll.id;
        nextPolls = [newPoll, ...state.data.polls];
    }

    const updatedSug = {
        ...current,
        status: decision === "approve" ? "approved" : "rejected",
        reviewedAt: nowIso,
        staffNote: cleanText(staffNote, 240),
        linkedPollId,
    };
    const nextSuggestions = [...state.data.suggestions];
    nextSuggestions[idx] = updatedSug;

    saveVotingPayload({ polls: nextPolls, suggestions: nextSuggestions });
    return { suggestion: presentSuggestionForActor(updatedSug, actor), linkedPollId };
}

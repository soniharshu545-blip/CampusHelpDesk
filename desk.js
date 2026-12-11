import {
    accounts, addInternalNote, allRequests, availablePriorities, readSeed, readStorageState, saveReview, sendUpdate, statuses, submitRequest, validateReview,
} from "./store.js";
import { clearInternalNoteDraft, clearReplyDraft, clearReviewDraft, el, options, renderList, renderTicket } from "./view.js";
import { createIntelligenceController } from "./intelligence-controller.js";
import { renderIntelligenceDashboard } from "./intelligence-view.js";
import { LOCATION_TYPES, REGISTERED_LOCATIONS, findRegisteredLocation, validateLocationQrPayload } from "./campus-locations.js";
import { decodeQrFromImageData } from "./qr.js";
import {
    VOICE_LANGUAGES, appendVoiceTranscript, createSpeechController, isSpeechRecognitionSupported, suggestVoiceIntake,
} from "./voice.js";
import {
    NOTICES_STORAGE_KEY, buildNoticeDraftFromFinding, createNotice, expireNotice, listNotices, readNoticeStorageState, updateNotice,
} from "./notices.js";
import { renderNoticesSection } from "./notices-view.js";
import { renderQrDirectoryView } from "./qr-view.js";
import {
    FACILITY_STATUS_STORAGE_KEY, MAP_GROUP_LABELS, MAP_LAYOUT_STORAGE_KEY, buildCampusMapModel, resetSchematicLayout, saveFacilityStatus, saveLocationPosition,
} from "./campus-map.js";
import { renderCampusMapView } from "./map-view.js";
import {
    LOCATOR_CONFIG_STORAGE_KEY, addConfiguredFloorNode, addConfiguredPathway, computeCampusRoute,
    getMergedLocatorCatalog, groupComplaintsByLocation, resolveTicketDestination, validateStructuredLocation,
} from "./campus-navigator.js";
import {
    STORAGE_FULL_PHOTO_ERROR, compressPhotoFile, formatPhotoSizeKb, isSafePhotoDataUrl,
} from "./photo.js";
import {
    VOTING_STORAGE_KEY, castPollVote, createPoll, listCommunityVotingData, reviewPollSuggestion,
    setPollStatus, suggestPollTopic, supportPollSuggestion,
} from "./voting.js";
import { renderVotingSection } from "./voting-view.js";
import {
    WORKORDERS_STORAGE_KEY, addWorkOrderChecklistStep, addWorkOrderProgress, createWorkOrder,
    getComplaintWorkOrdersAndProof, listWorkOrdersForActor, toggleWorkOrderChecklistStep, updateWorkOrder,
} from "./work-orders.js";
import { renderWorkOrdersSection } from "./work-orders-view.js";
import { renderRepairProofBlock, saveRepairProof, submitRepairFeedback } from "./repair-proof.js";
import {
    LOST_FOUND_STORAGE_KEY, createLostFoundListing, listLostFoundForActor,
    moderateLostFoundListing, submitLostFoundClaim,
} from "./lost-found.js";
import { renderLostFoundSection } from "./lost-found-view.js";
import {
    QUEUE_STORAGE_KEY, bookQueueAppointment, callNextInQueue, cancelOwnAppointment,
    configureServiceDesk, defaultQueueDate, listQueueWorkspace, updateAppointmentStatus,
} from "./staff-queue.js";
import { renderQueueSection } from "./queue-view.js";
import {
    EXCHANGE_STORAGE_KEY, completeHelpExchangeRequest, createHelpExchangeRequest,
    listHelpExchangeForActor, moderateHelpExchangeRequest, offerHelpOnExchange,
    reportHelpExchangeAbuse, respondToHelpOffer,
} from "./help-exchange.js";
import { renderHelpExchangeSection } from "./help-exchange-view.js";
import { renderDashboardSection } from "./dashboard-view.js";

const byId = id => document.getElementById(id);
const screen = {
    signin: byId("signin"), signinForm: byId("signin-form"), picker: byId("account-picker"),
    workspace: byId("workspace"), title: byId("page-title"), description: byId("page-description"),
    name: byId("account-name"), role: byId("account-role"), notice: byId("notice"),
    query: byId("query"), status: byId("status-filter"), priority: byId("priority-filter"),
    priorityField: byId("priority-field"), count: byId("request-count"),
    list: byId("request-list"), ticket: byId("ticket"), intake: byId("intake"),
    form: byId("intake-form"), intakeTitle: byId("intake-title"), intakeError: byId("intake-error"),
    reporter: byId("reporter-field"), submit: byId("submit-intake"),
    newButton: byId("new-request"), intakeNav: byId("intake-nav"),
    mobileNavToggle: byId("mobile-nav-toggle"), workspaceNav: byId("workspace-nav"),
    dashboardNav: byId("dashboard-nav"), requestsNav: byId("requests-nav"), mapNav: byId("map-nav"), noticesNav: byId("notices-nav"),
    votingNav: byId("voting-nav"), workordersNav: byId("workorders-nav"),
    lostfoundNav: byId("lostfound-nav"), queueNav: byId("queue-nav"), helpexchangeNav: byId("helpexchange-nav"),
    intelligenceNav: byId("intelligence-nav"), qrNav: byId("qr-nav"),
    dashboardView: byId("dashboard-view"), requestsView: byId("requests-view"), mapView: byId("map-view"), intelligenceView: byId("intelligence-view"),
    noticesView: byId("notices-view"), votingView: byId("voting-view"), workordersView: byId("workorders-view"),
    lostfoundView: byId("lostfound-view"), queueView: byId("queue-view"), helpexchangeView: byId("helpexchange-view"),
    qrView: byId("qr-view"),
    regLocPicker: byId("registered-location-picker"), toggleQrBtn: byId("toggle-qr-scanner"),
    qrPanel: byId("qr-scanner-panel"), qrCamStart: byId("qr-camera-start"),
    qrCamStop: byId("qr-camera-stop"), qrVideo: byId("qr-video"),
    qrFile: byId("qr-file-input"), qrCodeInput: byId("qr-code-input"),
    qrVerifyBtn: byId("qr-verify-btn"), qrOpenMap: byId("qr-open-map"), qrSetStart: byId("qr-set-start"), qrStatus: byId("qr-status"),
    locArea: byId("intake-loc-area"), locBldg: byId("intake-loc-building"), locFloor: byId("intake-loc-floor"),
    locRoom: byId("intake-loc-room"), locLandmark: byId("intake-loc-landmark"),
    voiceLang: byId("voice-lang"), voiceMicBtn: byId("voice-mic-btn"),
    voiceStatus: byId("voice-status"), voicePreview: byId("voice-preview"),
    voiceConfirmWrap: byId("voice-confirm-wrap"), voiceConfirmCheck: byId("voice-confirm-checkbox"),
    photoInput: byId("photo-input"), photoCameraBtn: byId("photo-camera-btn"),
    photoCameraInput: byId("photo-camera-input"), photoStatus: byId("photo-status"),
    photoError: byId("photo-error"), photoPreview: byId("photo-preview"),
    photoPreviewImg: byId("photo-preview-img"), photoFilename: byId("photo-filename"),
    photoSizeInfo: byId("photo-size-info"), photoRemoveBtn: byId("photo-remove-btn"),
    photoModal: byId("photo-modal"), photoModalStage: byId("photo-modal-stage"),
    photoModalImg: byId("photo-modal-img"), photoModalError: byId("photo-modal-error"),
    photoModalMeta: byId("photo-modal-meta"), photoModalClose: byId("photo-modal-close"),
    themeToggle: byId("theme-toggle"), signinThemeToggle: byId("signin-theme-toggle"),
};

const state = {
    actor: null, selected: null, view: "requests", seed: [], seedError: false, drafts: new Map(), intelRunId: 0,
    noticeFilter: { query: "", target: "all", includeExpired: false },
    editingNotice: null, intelligenceNoticeDraft: null,
    qrFilter: { filterType: "all", searchQuery: "" },
    mapFilter: { query: "", group: "all", layer: "all" },
    selectedMapCode: null, mapEditMode: false, lastVerifiedQrCode: "",
    locateProblemTicketId: null, activeMapFloor: "", navStartPoint: "Campus Main Entrance", navRouteActive: false,
    usedVoiceInIntake: false, intakePreviewId: 0,
    pendingPhoto: null, photoRunId: 0, photoProcessing: false, lastPhotoTrigger: null,
    votingIncludeArchived: false,
    woFilter: "all", woPrefillComplaintId: "", proofDrafts: new Map(),
    lfFilter: { query: "", type: "all", category: "all", location: "all", status: "open_active", includeHidden: false },
    lfPhotoDraft: null,
    queueDeskId: "helpdesk", queueDate: defaultQueueDate(),
    hxFilter: { query: "", category: "all", status: "active", reportedOnly: false },
};
const sessionKey = "campus-helpdesk-demo-account";
const themeKey = "campus-helpdesk-theme-v1";
let currentTheme = "light";

function readSavedTheme() {
    try {
        return localStorage.getItem(themeKey) === "dark" ? "dark" : "light";
    } catch {
        return "light";
    }
}

function applyTheme(mode, { persist = true } = {}) {
    currentTheme = mode === "dark" ? "dark" : "light";
    if (typeof document !== "undefined" && document?.documentElement) {
        if (document.documentElement.dataset) {
            document.documentElement.dataset.theme = currentTheme;
        }
        document.documentElement.setAttribute?.("data-theme", currentTheme);
    }
    const isDark = currentTheme === "dark";
    for (const btn of [screen.themeToggle, screen.signinThemeToggle]) {
        if (!btn) continue;
        btn.textContent = isDark ? "Light mode" : "Dark mode";
        btn.setAttribute("aria-pressed", String(isDark));
        btn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
        btn.title = isDark ? "Switch to light mode" : "Switch to dark mode";
    }
    if (persist) {
        try {
            localStorage.setItem(themeKey, currentTheme);
        } catch {
            /* ignore storage errors when toggling theme */
        }
    }
}

applyTheme(readSavedTheme(), { persist: false });
screen.themeToggle?.addEventListener("click", () => applyTheme(currentTheme === "dark" ? "light" : "dark"));
screen.signinThemeToggle?.addEventListener("click", () => applyTheme(currentTheme === "dark" ? "light" : "dark"));
const isStaff = () => state.actor?.role === "Staff";
const intelligence = createIntelligenceController({
    getSeed: () => state.seed,
    getActor: () => state.actor,
});

/**
 * Evaluate consolidated five-module intelligence for the signed-in staff actor.
 */
export function getCampusIntelligence(options = {}) {
    return intelligence.evaluate({ targetTicketId: state.selected, options });
}

/**
 * Evaluate historical resolution recommendations for a selected ticket (staff only).
 */
export function getTicketResolutionHint(ticketId = state.selected) {
    return intelligence.getResolutionForTicket(ticketId);
}

options(screen.picker, Object.fromEntries(accounts.map(account => [account.id, account.label])));
options(screen.status, statuses, "All statuses");
options(screen.priority, availablePriorities, "All priorities");

function announce(message) {
    screen.notice.textContent = message;
}

function select(id) {
    state.selected = id;
    render();
    screen.list.querySelector('[data-id="' + CSS.escape(id) + '"]')?.focus();
}

function resetFilters() {
    screen.query.value = "";
    screen.status.value = "";
    screen.priority.value = "";
}

function setNavButtonText(btn, label) {
    if (!btn) return;
    const span = btn.querySelector?.(".nav-label");
    if (span) span.textContent = label;
    else btn.textContent = label;
}

function setMobileNavOpen(open) {
    if (!screen.workspaceNav || !screen.mobileNavToggle) return;
    const isOpen = Boolean(open);
    if (screen.workspaceNav.classList) {
        screen.workspaceNav.classList.toggle("is-open", isOpen);
    } else {
        const cls = String(screen.workspaceNav.className || "").split(/\s+/).filter(c => c && c !== "is-open");
        if (isOpen) cls.push("is-open");
        screen.workspaceNav.className = cls.join(" ");
    }
    screen.mobileNavToggle.setAttribute?.("aria-expanded", String(isOpen));
}

screen.mobileNavToggle?.addEventListener("click", () => {
    const currentlyOpen = screen.mobileNavToggle.getAttribute?.("aria-expanded") === "true";
    setMobileNavOpen(!currentlyOpen);
});

function write(change, notice) {
    try {
        change();
    } catch (error) {
        announce(error?.message || "The change could not be saved in this browser.");
        return false;
    }
    intelligence.invalidate();
    render();
    if (state.view === "dashboard") renderDashboardView();
    if (isStaff() && state.view === "intelligence") refreshIntelligenceView({ force: false });
    if (state.view === "map") renderMapView();
    announce(notice);
    return true;
}

function nextPaint() {
    if (typeof requestAnimationFrame === "function") {
        return new Promise(resolve => requestAnimationFrame(() => resolve()));
    }
    return Promise.resolve();
}

function applyWorkspaceView() {
    const staff = isStaff();
    setMobileNavOpen(false);
    if (!staff && (state.view === "intelligence" || state.view === "qr")) {
        state.view = screen.dashboardView ? "dashboard" : "requests";
    }
    const navMap = [
        [screen.dashboardNav, "dashboard", false],
        [screen.requestsNav, "requests", false],
        [screen.mapNav, "map", false],
        [screen.noticesNav, "notices", false],
        [screen.votingNav, "voting", false],
        [screen.workordersNav, "workorders", false],
        [screen.lostfoundNav, "lostfound", false],
        [screen.queueNav, "queue", false],
        [screen.helpexchangeNav, "helpexchange", false],
        [screen.intelligenceNav, "intelligence", true],
        [screen.qrNav, "qr", true],
    ];
    for (const [btn, key, staffOnly] of navMap) {
        if (!btn) continue;
        if (staffOnly) btn.hidden = !staff;
        if ((!staffOnly || staff) && state.view === key) btn.setAttribute("aria-current", "page");
        else btn.removeAttribute?.("aria-current");
    }

    if (screen.dashboardView) screen.dashboardView.hidden = state.view !== "dashboard";
    if (screen.requestsView) screen.requestsView.hidden = state.view !== "requests";
    if (screen.mapView) screen.mapView.hidden = state.view !== "map";
    if (screen.noticesView) screen.noticesView.hidden = state.view !== "notices";
    if (screen.votingView) screen.votingView.hidden = state.view !== "voting";
    if (screen.workordersView) screen.workordersView.hidden = state.view !== "workorders";
    if (screen.lostfoundView) screen.lostfoundView.hidden = state.view !== "lostfound";
    if (screen.queueView) screen.queueView.hidden = state.view !== "queue";
    if (screen.helpexchangeView) screen.helpexchangeView.hidden = state.view !== "helpexchange";
    if (screen.intelligenceView) {
        screen.intelligenceView.hidden = !(staff && state.view === "intelligence");
        if (!staff) screen.intelligenceView.replaceChildren();
    }
    if (screen.qrView) {
        screen.qrView.hidden = !(staff && state.view === "qr");
        if (!staff) screen.qrView.replaceChildren();
    }

    if (staff && state.view === "intelligence") {
        screen.title.textContent = "Campus Intelligence";
        screen.description.textContent = "Advisory incident patterns, hotspots, neglected complaints, and historical precedent. Staff verify all findings before acting.";
    } else if (state.view === "map") {
        screen.title.textContent = "Campus Map Intelligence";
        screen.description.textContent = staff
            ? "Editable schematic campus heatmap, confirmed facility statuses, notices, and advisory intelligence signals."
            : "Explore schematic campus locations, confirmed facility statuses, notices, or report an issue directly.";
    } else if (state.view === "notices") {
        screen.title.textContent = "Campus Notice Radar";
        screen.description.textContent = staff
            ? "Publish, edit, expire, or manually approve building-targeted campus announcements."
            : "Active campus announcements and advisories by hostel, building, and facility.";
    } else if (state.view === "voting") {
        screen.title.textContent = "Campus Community Voting";
        screen.description.textContent = staff
            ? "Create community polls, approve student topic suggestions, and review aggregate participation."
            : "Vote once on active campus polls or suggest improvement topics for staff review.";
    } else if (state.view === "workorders") {
        screen.title.textContent = "Campus Work Order System";
        screen.description.textContent = staff
            ? "Convert complaints into maintenance tasks, manage checklists, track overdue jobs, and attach before/after repair proof."
            : "Track maintenance work orders and review before/after repair evidence linked to your complaints.";
    } else if (state.view === "lostfound") {
        screen.title.textContent = "Campus Lost & Found";
        screen.description.textContent = staff
            ? "Review Lost & Found listings, inspect possible matches, moderate flagged posts, and settle disputed claims."
            : "Report lost or found campus items, review unverified match suggestions, and submit private ownership claims.";
    } else if (state.view === "queue") {
        screen.title.textContent = "Smart Staff Queue";
        screen.description.textContent = staff
            ? "Configure office desk hours and queue capacity, call next tokens, and update appointment statuses."
            : "Book available office time slots, receive a queue token, and track live queue position.";
    } else if (state.view === "helpexchange") {
        screen.title.textContent = "Campus Help Exchange";
        screen.description.textContent = staff
            ? "Peer-to-peer student assistance board (non-emergency). Review abuse reports and moderate inappropriate listings."
            : "Peer-to-peer non-emergency student assistance. Request or offer help in-app without sharing personal contacts.";
    } else if (staff && state.view === "qr") {
        screen.title.textContent = "Campus QR Connect";
        screen.description.textContent = "Generate and download verified location QR codes for classrooms, hostels, labs, libraries, and facilities.";
    } else if (state.view === "dashboard" && screen.dashboardView) {
        screen.title.textContent = "Dashboard";
        screen.description.textContent = staff
            ? "Live campus complaint volume, pending work orders, queue appointments, and key operational alerts."
            : "Overview of your submitted requests, active maintenance work orders, upcoming desk appointments, and notices.";
    } else if (state.actor) {
        screen.title.textContent = staff ? "Service desk" : "My requests";
        screen.description.textContent = staff
            ? "Read, assign, and respond to campus requests."
            : "Report a campus issue and follow updates from the helpdesk.";
    }
}

function updateNoticesNavCount() {
    if (!screen.noticesNav) return;
    const activeCount = listNotices({ includeExpired: false }).length;
    setNavButtonText(screen.noticesNav, activeCount > 0 ? `Notices (${activeCount})` : "Notices");
}

function navigateToView(viewKey, filterOpts = {}) {
    if (!state.actor) return;
    if (viewKey === "requests") {
        resetFilters();
        if (filterOpts.status && screen.status) screen.status.value = filterOpts.status;
        if (filterOpts.priority && isStaff() && screen.priority) screen.priority.value = filterOpts.priority;
        state.view = "requests";
        applyWorkspaceView();
        render();
        return;
    }
    if (viewKey === "dashboard" && screen.dashboardView) {
        state.view = "dashboard";
        applyWorkspaceView();
        renderDashboardView();
        return;
    }
    if (viewKey === "map") {
        state.view = "map";
        applyWorkspaceView();
        renderMapView();
        return;
    }
    if (viewKey === "notices") {
        state.view = "notices";
        applyWorkspaceView();
        renderNoticesView();
        return;
    }
    if (viewKey === "voting") {
        state.view = "voting";
        applyWorkspaceView();
        renderVotingView();
        return;
    }
    if (viewKey === "workorders") {
        state.view = "workorders";
        applyWorkspaceView();
        renderWorkOrdersView();
        return;
    }
    if (viewKey === "lostfound") {
        state.view = "lostfound";
        applyWorkspaceView();
        renderLostFoundView();
        return;
    }
    if (viewKey === "queue") {
        state.view = "queue";
        applyWorkspaceView();
        renderQueueView();
        return;
    }
    if (viewKey === "helpexchange") {
        state.view = "helpexchange";
        applyWorkspaceView();
        renderHelpExchangeView();
        return;
    }
    if (viewKey === "intelligence" && isStaff()) {
        state.view = "intelligence";
        applyWorkspaceView();
        refreshIntelligenceView({ force: true });
        return;
    }
    if (viewKey === "qr" && isStaff()) {
        state.view = "qr";
        applyWorkspaceView();
        renderQrView();
    }
}

function renderDashboardView() {
    if (!screen.dashboardView || !state.actor) return;
    const staff = isStaff();
    const allReqs = allRequests(state.seed);
    const visibleReqs = allReqs.filter(r => staff || r.studentId === state.actor.id);
    const woData = listWorkOrdersForActor(state.actor, allReqs, { filter: "all" });
    const qData = listQueueWorkspace(state.actor, { deskId: state.queueDeskId, date: state.queueDate });
    const today = defaultQueueDate();
    const upcomingItems = (qData.appointments ?? []).filter(a =>
        ["waiting", "called", "in_service"].includes(a.status) && (!a.date || a.date >= today)
    );
    const notices = listNotices({ includeExpired: false });
    const lfData = listLostFoundForActor(state.actor, { includeHidden: false });
    const intelSnap = staff ? getCampusIntelligence() : null;

    renderDashboardSection(screen.dashboardView, {
        actor: state.actor,
        isStaff: staff,
        requests: visibleReqs,
        seedError: state.seedError,
        storageError: systemNotice(),
        workOrdersSummary: {
            ...(woData.summary ?? { total: 0, pending: 0, overdue: 0, completed: 0 }),
            items: woData.workOrders ?? [],
        },
        queueSummary: {
            date: qData.date || today,
            upcomingCount: upcomingItems.length,
            items: upcomingItems,
            desks: qData.desks ?? [],
        },
        notices,
        lostFoundData: lfData,
        intelligenceSnapshot: intelSnap,
        onNavigate: (viewKey, opts) => navigateToView(viewKey, opts),
        onSelectTicket: ticketId => {
            if (!ticketId) return;
            resetFilters();
            state.selected = ticketId;
            state.view = "requests";
            applyWorkspaceView();
            render();
        },
        onOpenIntake: () => openIntake(),
    });
}

function renderVotingView() {
    if (!screen.votingView || !state.actor) return;
    const staff = isStaff();
    const data = listCommunityVotingData(state.actor, { includeArchived: staff && state.votingIncludeArchived });
    renderVotingSection(screen.votingView, {
        isStaff: staff,
        data,
        includeArchived: state.votingIncludeArchived,
        onToggleArchived: next => {
            state.votingIncludeArchived = Boolean(next);
            renderVotingView();
        },
        onCreatePoll: payload => {
            const id = createPoll(payload, state.actor);
            renderVotingView();
            announce(`Community poll ${id} saved.`);
        },
        onSetPollStatus: (pollId, status) => {
            setPollStatus(pollId, status, state.actor);
            renderVotingView();
            announce(`Poll ${pollId} status updated to ${status}.`);
        },
        onCastVote: (pollId, optionId) => {
            castPollVote(pollId, optionId, state.actor);
            renderVotingView();
            announce("Your vote has been recorded.");
        },
        onSuggestTopic: payload => {
            const id = suggestPollTopic(payload, state.actor);
            renderVotingView();
            announce(`Poll proposal ${id} submitted for staff review.`);
        },
        onSupportSuggestion: sugId => {
            supportPollSuggestion(sugId, state.actor);
            renderVotingView();
            announce("Proposal supported.");
        },
        onReviewSuggestion: (sugId, payload) => {
            reviewPollSuggestion(sugId, payload, state.actor);
            renderVotingView();
            announce("Proposal reviewed.");
        },
    });
}

function renderProofSlotForKey(slotEl, { workOrder = null, complaint = null } = {}) {
    const key = workOrder ? `WO:${workOrder.id}` : `CMP:${complaint?.id ?? ""}`;
    const staff = isStaff();
    const cid = workOrder?.complaintId || complaint?.id || "";
    const reqObj = complaint ?? allRequests(state.seed).find(r => r.id === cid) ?? null;
    const proof = workOrder?.repairProof ?? (cid ? getComplaintWorkOrdersAndProof(cid, state.actor, reqObj).complaintProof : null);
    const canFeedback = !staff && Boolean(reqObj && reqObj.studentId === state.actor?.id && proof);

    renderRepairProofBlock(slotEl, {
        proof,
        workOrderId: workOrder?.id ?? "",
        complaintId: cid,
        isStaff: staff,
        canStudentFeedback: canFeedback,
        draftState: state.proofDrafts.get(key) ?? null,
        onDraftChange: nextDraft => {
            state.proofDrafts.set(key, nextDraft);
        },
        onSaveProof: payload => {
            saveRepairProof(payload, state.actor);
            state.proofDrafts.delete(key);
            render();
            if (state.view === "workorders") renderWorkOrdersView();
            announce("Repair proof saved cleanly.");
        },
        onSubmitFeedback: payload => {
            submitRepairFeedback(payload, state.actor, reqObj);
            render();
            if (state.view === "workorders") renderWorkOrdersView();
            announce("Your repair verification feedback was saved.");
        },
        onOpenPhoto: (photo, trigger) => openPhotoModal(photo, trigger),
    });
}

function renderTicketWorkOrdersAndProof(extrasEl, request) {
    if (!extrasEl || !request || !state.actor) return;
    extrasEl.replaceChildren();
    const staff = isStaff();
    const { workOrders, complaintProof } = getComplaintWorkOrdersAndProof(request.id, state.actor, request);

    if (workOrders.length || staff) {
        const woBox = el("section", undefined, "request-body");
        woBox.dataset.section = "ticket-workorders";
        const head = el("div", undefined, "badges");
        head.append(el("h3", `Linked maintenance work orders (${workOrders.length})`));
        if (staff) {
            const createBtn = el("button", "Create / manage work order", "locate-btn");
            createBtn.type = "button";
            createBtn.addEventListener("click", () => {
                state.woPrefillComplaintId = request.id;
                state.view = "workorders";
                applyWorkspaceView();
                renderWorkOrdersView();
            });
            head.append(createBtn);
        } else if (workOrders.length) {
            const openBtn = el("button", "Open in Work Orders", "locate-btn");
            openBtn.type = "button";
            openBtn.addEventListener("click", () => {
                state.view = "workorders";
                applyWorkspaceView();
                renderWorkOrdersView();
            });
            head.append(openBtn);
        }
        woBox.append(head);

        if (!workOrders.length) {
            woBox.append(el("p", "No maintenance work order created for this complaint yet.", "muted"));
        } else {
            for (const wo of workOrders) {
                const row = el("div", undefined, "update");
                row.append(
                    el("strong", `${wo.id}: ${wo.title} (${wo.statusLabel})`),
                    el("p", `Assigned: ${wo.assignee || "Unassigned"} · Checklist ${wo.checklistProgress.done}/${wo.checklistProgress.total}`, "row-meta"),
                );
                if (wo.updates?.length) {
                    const lastUpd = wo.updates[wo.updates.length - 1];
                    row.append(el("p", `Latest update: ${lastUpd.text}`, "row-meta"));
                }
                woBox.append(row);
            }
        }
        extrasEl.append(woBox);
    }

    if (complaintProof || staff || workOrders.length) {
        const proofEl = el("section", undefined, "request-body");
        proofEl.dataset.section = "ticket-repair-proof";
        renderProofSlotForKey(proofEl, { complaint: request, workOrder: workOrders[0] ?? null });
        extrasEl.append(proofEl);
    }
}

function renderWorkOrdersView() {
    if (!screen.workordersView || !state.actor) return;
    const staff = isStaff();
    const allReqs = allRequests(state.seed);
    const data = listWorkOrdersForActor(state.actor, allReqs, { filter: state.woFilter });

    renderWorkOrdersSection(screen.workordersView, {
        isStaff: staff,
        data,
        complaints: staff ? allReqs : allReqs.filter(r => r.studentId === state.actor.id),
        filter: state.woFilter,
        prefillComplaintId: state.woPrefillComplaintId,
        onFilterChange: nextFilter => {
            state.woFilter = nextFilter || "all";
            renderWorkOrdersView();
        },
        onCreateWorkOrder: (payload, matchComplaint) => {
            const id = createWorkOrder(payload, state.actor, { complaint: matchComplaint });
            state.woPrefillComplaintId = "";
            renderWorkOrdersView();
            render();
            announce(`Work order ${id} created.`);
        },
        onUpdateWorkOrder: (woId, updates) => {
            updateWorkOrder(woId, updates, state.actor);
            renderWorkOrdersView();
            render();
            announce(`Work order ${woId} updated.`);
        },
        onAddChecklist: (woId, text) => {
            addWorkOrderChecklistStep(woId, text, state.actor);
            renderWorkOrdersView();
        },
        onToggleChecklist: (woId, stepId, done) => {
            toggleWorkOrderChecklistStep(woId, stepId, done, state.actor);
            renderWorkOrdersView();
        },
        onAddProgress: (woId, message) => {
            addWorkOrderProgress(woId, message, state.actor);
            renderWorkOrdersView();
            render();
            announce("Work order progress posted.");
        },
        onOpenMapLocation: wo => {
            const linked = allReqs.find(r => r.id === wo.complaintId);
            if (linked) locateProblemOnMap(linked);
            else if (wo.location?.locationCode) openMapAtLocation(wo.location.locationCode);
            else {
                state.view = "map";
                applyWorkspaceView();
                renderMapView();
            }
        },
        onOpenComplaint: cid => {
            state.selected = cid;
            state.view = "requests";
            applyWorkspaceView();
            render();
        },
        onRenderProofSlot: (slotEl, wo) => renderProofSlotForKey(slotEl, { workOrder: wo }),
    });
}

function renderLostFoundView() {
    if (!screen.lostfoundView || !state.actor) return;
    const staff = isStaff();
    const data = listLostFoundForActor(state.actor, {
        ...state.lfFilter,
        includeHidden: staff && Boolean(state.lfFilter.includeHidden),
    });

    renderLostFoundSection(screen.lostfoundView, {
        isStaff: staff,
        data,
        filterState: { ...state.lfFilter },
        photoDraft: state.lfPhotoDraft,
        onPhotoDraftChange: next => {
            state.lfPhotoDraft = next;
        },
        onFilterChange: next => {
            state.lfFilter = { ...state.lfFilter, ...next };
            renderLostFoundView();
        },
        onCreateListing: payload => {
            const id = createLostFoundListing(payload, state.actor);
            state.lfPhotoDraft = null;
            renderLostFoundView();
            announce(`Lost & Found listing ${id} published.`);
        },
        onSubmitClaim: (listingId, payload) => {
            submitLostFoundClaim(listingId, payload, state.actor);
            renderLostFoundView();
            announce("Claim or match report submitted safely in-app.");
        },
        onModerate: (listingId, payload) => {
            moderateLostFoundListing(listingId, payload, state.actor);
            renderLostFoundView();
            announce("Listing updated.");
        },
        onOpenPhoto: (photo, trigger) => openPhotoModal(photo, trigger),
    });
}

function renderQueueView() {
    if (!screen.queueView || !state.actor) return;
    const staff = isStaff();
    const data = listQueueWorkspace(state.actor, {
        deskId: state.queueDeskId,
        date: state.queueDate,
    });

    renderQueueSection(screen.queueView, {
        isStaff: staff,
        data,
        selectedDeskId: state.queueDeskId,
        onDateChange: nextDate => {
            state.queueDate = nextDate || defaultQueueDate();
            renderQueueView();
        },
        onSelectDesk: nextDeskId => {
            state.queueDeskId = nextDeskId;
            renderQueueView();
        },
        onConfigureDesk: (deskId, cfg) => {
            configureServiceDesk(deskId, cfg, state.actor);
            renderQueueView();
            announce("Service desk schedule and capacity updated.");
        },
        onBookSlot: payload => {
            const booked = bookQueueAppointment(payload, state.actor);
            renderQueueView();
            announce(`Appointment confirmed: ${booked.token} at ${booked.slotTime}.`);
        },
        onCancelBooking: bookingId => {
            cancelOwnAppointment(bookingId, state.actor);
            renderQueueView();
            announce("Appointment cancelled.");
        },
        onCallNext: (deskId, date) => {
            const called = callNextInQueue(deskId, date, state.actor);
            renderQueueView();
            announce(`Called ${called.token}.`);
        },
        onUpdateStatus: (bookingId, status) => {
            updateAppointmentStatus(bookingId, status, state.actor);
            renderQueueView();
            announce("Queue status updated.");
        },
        onOpenMapLocation: locCode => openMapAtLocation(locCode),
    });
}

function renderHelpExchangeView() {
    if (!screen.helpexchangeView || !state.actor) return;
    const staff = isStaff();
    const data = listHelpExchangeForActor(state.actor, {
        ...state.hxFilter,
        reportedOnly: staff && Boolean(state.hxFilter.reportedOnly),
    });

    renderHelpExchangeSection(screen.helpexchangeView, {
        isStaff: staff,
        data,
        filterState: { ...state.hxFilter },
        onFilterChange: next => {
            state.hxFilter = { ...state.hxFilter, ...next };
            renderHelpExchangeView();
        },
        onCreateRequest: payload => {
            const id = createHelpExchangeRequest(payload, state.actor);
            renderHelpExchangeView();
            announce(`Peer help request ${id} posted.`);
        },
        onOfferHelp: (reqId, payload) => {
            offerHelpOnExchange(reqId, payload, state.actor);
            renderHelpExchangeView();
            announce("Peer assistance offer sent in-app.");
        },
        onRespondOffer: (reqId, offerId, decision) => {
            respondToHelpOffer(reqId, offerId, decision, state.actor);
            renderHelpExchangeView();
            announce(`Offer ${decision}ed.`);
        },
        onCompleteRequest: (reqId, payload) => {
            completeHelpExchangeRequest(reqId, payload, state.actor);
            renderHelpExchangeView();
            announce("Peer assistance marked completed.");
        },
        onReportAbuse: (reqId, payload) => {
            reportHelpExchangeAbuse(reqId, payload, state.actor);
            renderHelpExchangeView();
            announce("Report flagged for staff moderation.");
        },
        onModerate: (reqId, payload) => {
            moderateHelpExchangeRequest(reqId, payload, state.actor);
            renderHelpExchangeView();
            announce("Help Exchange listing moderated.");
        },
        onOpenOfficialIntake: () => openIntake(),
    });
}

function renderNoticesView() {
    if (!screen.noticesView || !state.actor) return;
    const staff = isStaff();
    if (!staff) {
        state.editingNotice = null;
        state.intelligenceNoticeDraft = null;
        state.noticeFilter.includeExpired = false;
    }
    const storageState = readNoticeStorageState();
    const notices = listNotices({
        includeExpired: staff && Boolean(state.noticeFilter.includeExpired),
        query: state.noticeFilter.query,
        target: state.noticeFilter.target,
    });
    renderNoticesSection(screen.noticesView, {
        isStaff: staff,
        notices,
        storageState,
        filterState: { ...state.noticeFilter },
        editingNotice: state.editingNotice,
        intelligenceDraft: state.intelligenceNoticeDraft,
        onFilterChange: next => {
            state.noticeFilter = { ...state.noticeFilter, ...next };
            renderNoticesView();
        },
        onSubmitNotice: payload => {
            if (payload.id) {
                updateNotice(payload.id, payload, state.actor);
                state.editingNotice = null;
                announce("Notice updated.");
            } else {
                createNotice(payload, state.actor);
                state.intelligenceNoticeDraft = null;
                announce("Notice published.");
            }
            updateNoticesNavCount();
            renderNoticesView();
        },
        onEditNotice: notice => {
            state.intelligenceNoticeDraft = null;
            state.editingNotice = notice;
            renderNoticesView();
        },
        onExpireNotice: id => {
            expireNotice(id, state.actor);
            updateNoticesNavCount();
            renderNoticesView();
            announce("Notice expired.");
        },
        onReactivateNotice: id => {
            updateNotice(id, { status: "active" }, state.actor);
            updateNoticesNavCount();
            renderNoticesView();
            announce("Notice reactivated.");
        },
        onCancelDraft: () => {
            state.editingNotice = null;
            state.intelligenceNoticeDraft = null;
            renderNoticesView();
        },
    });
}

function renderQrView() {
    if (!screen.qrView || !state.actor) return;
    if (!isStaff()) {
        screen.qrView.replaceChildren();
        return;
    }
    renderQrDirectoryView(screen.qrView, {
        isStaff: true,
        filterType: state.qrFilter.filterType,
        searchQuery: state.qrFilter.searchQuery,
        onFilterChange: next => {
            state.qrFilter = { ...state.qrFilter, ...next };
            renderQrView();
        },
        onPrefillIntakeLocation: loc => {
            openIntake();
            applyLocationSelection(loc.label, loc.code);
        },
        onViewOnMap: loc => openMapAtLocation(loc.code),
    });
}

function openMapAtLocation(code) {
    if (!state.actor) return;
    state.selectedMapCode = code || null;
    state.activeMapFloor = "";
    state.view = "map";
    applyWorkspaceView();
    renderMapView();
}

function locateProblemOnMap(ticket) {
    if (!state.actor || !ticket) return;
    const dest = resolveTicketDestination(ticket);
    state.locateProblemTicketId = ticket.id;
    state.selectedMapCode = dest.locationCode || null;
    state.activeMapFloor = dest.floor || "";
    state.navRouteActive = false;
    state.view = "map";
    applyWorkspaceView();
    renderMapView();
    announce(`Locating ${ticket.id} on Campus Map${dest.building ? `: ${dest.building}` : ""}.`);
}

function renderMapView() {
    if (!screen.mapView || !state.actor) return;
    const staff = isStaff();
    const requests = allRequests(state.seed);
    const ownedRequests = staff ? requests : requests.filter(r => r.studentId === state.actor.id);
    const activeNotices = listNotices({ includeExpired: false });
    const dataAvailable = !state.seedError || requests.length > 0;
    const intelligenceData = staff ? getCampusIntelligence() : null;
    const locatorCatalog = getMergedLocatorCatalog();

    const model = buildCampusMapModel({
        requests,
        dataAvailable,
        notices: activeNotices,
        isStaff: staff,
        intelligenceData,
    });

    const activeProblemTicket = state.locateProblemTicketId
        ? ownedRequests.find(r => r.id === state.locateProblemTicketId) ?? null
        : null;
    const selectedRegLoc = state.selectedMapCode ? findRegisteredLocation(state.selectedMapCode) : null;
    const activeDestination = activeProblemTicket
        ? resolveTicketDestination(activeProblemTicket)
        : (selectedRegLoc
            ? resolveTicketDestination({
                location: selectedRegLoc.label,
                locationDetails: {
                    area: selectedRegLoc.type,
                    building: selectedRegLoc.building,
                    room: selectedRegLoc.label,
                    locationCode: selectedRegLoc.code,
                },
            })
            : null);
    const activeRoute = (state.navRouteActive && activeDestination)
        ? computeCampusRoute({ fromBuilding: state.navStartPoint, toDestination: activeDestination })
        : null;
    const groupedComplaintsByLoc = staff ? groupComplaintsByLocation(requests, { isStaff: true }) : [];

    renderCampusMapView(screen.mapView, model, {
        isStaff: staff,
        filterState: { ...state.mapFilter },
        selectedCode: state.selectedMapCode,
        editMode: staff && state.mapEditMode,
        activeProblemTicket,
        activeDestination,
        activeFloor: state.activeMapFloor,
        floorsByBuilding: locatorCatalog.floorsByBuilding,
        startingPoint: state.navStartPoint,
        startingPoints: locatorCatalog.startingPoints,
        activeRoute,
        groupedComplaintsByLoc,
        onFilterChange: next => {
            state.mapFilter = { ...state.mapFilter, ...next };
            renderMapView();
        },
        onSelectLocation: code => {
            state.selectedMapCode = code;
            state.locateProblemTicketId = null;
            state.activeMapFloor = "";
            state.navRouteActive = false;
            renderMapView();
        },
        onToggleEditMode: () => {
            if (!isStaff()) return;
            state.mapEditMode = !state.mapEditMode;
            renderMapView();
        },
        onResetLayout: () => {
            resetSchematicLayout(state.actor);
            renderMapView();
            announce("Schematic map layout reset to defaults.");
        },
        onSaveCoords: (code, coords) => {
            saveLocationPosition(code, coords, state.actor);
            renderMapView();
            announce(`Saved schematic coordinates for ${code}.`);
        },
        onSaveFacilityStatus: (code, domainKey, payload) => {
            saveFacilityStatus(code, domainKey, payload, state.actor);
            renderMapView();
            announce(`Confirmed facility status saved for ${code}.`);
        },
        onReportFromMap: loc => {
            openIntake();
            applyLocationSelection(loc.label, loc.code);
        },
        onJumpToTicket: jumpToTicketFromIntelligence,
        onOpenIntelligence: () => {
            if (!isStaff()) return;
            state.view = "intelligence";
            applyWorkspaceView();
            refreshIntelligenceView({ force: true });
        },
        onOpenNotices: loc => {
            state.noticeFilter = { ...state.noticeFilter, target: loc?.building || "all" };
            state.view = "notices";
            applyWorkspaceView();
            renderNoticesView();
        },
        onDraftNoticeForLocation: loc => {
            if (!isStaff()) return;
            state.editingNotice = null;
            state.intelligenceNoticeDraft = {
                title: `Notice: ${loc.label}`,
                message: `Operational update for ${loc.label} (${loc.building}). Review details carefully before publishing.`,
                target: loc.code,
                sourceFindingId: `MAP-${loc.code}`,
                fromIntelligence: false,
                approved: true,
            };
            state.view = "notices";
            applyWorkspaceView();
            renderNoticesView();
        },
        onSelectFloor: fl => {
            state.activeMapFloor = fl || "";
            renderMapView();
        },
        onAddFloorNode: payload => {
            addConfiguredFloorNode(payload, state.actor);
            if (payload?.floor) state.activeMapFloor = payload.floor;
            refreshStructuredLocationOptions({ preserveSelection: true });
            renderMapView();
            announce("Configured indoor room/landmark added.");
        },
        onAddPathway: payload => {
            addConfiguredPathway(payload, state.actor);
            renderMapView();
            announce("Configured campus pathway saved.");
        },
        onChangeStart: startKey => {
            state.navStartPoint = startKey || "Campus Main Entrance";
            if (state.navRouteActive) renderMapView();
        },
        onTriggerTakeMeThere: () => {
            state.navRouteActive = true;
            renderMapView();
            announce("Route directions updated on Campus Map.");
        },
        onReturnToTicket: ticketId => {
            state.view = "requests";
            if (ticketId) state.selected = ticketId;
            applyWorkspaceView();
            render();
        },
        onLocateComplaintItem: id => {
            const target = ownedRequests.find(r => r.id === id);
            if (target) locateProblemOnMap(target);
        },
    });
}

function jumpToTicketFromIntelligence(id) {
    if (!isStaff() || !id) return;
    resetFilters();
    state.view = "requests";
    applyWorkspaceView();
    select(id);
}

function openNoticeDraftFromFinding(finding) {
    if (!isStaff()) return;
    state.editingNotice = null;
    state.intelligenceNoticeDraft = buildNoticeDraftFromFinding(finding);
    state.view = "notices";
    applyWorkspaceView();
    renderNoticesView();
}

async function refreshIntelligenceView({ force = true } = {}) {
    if (!screen.intelligenceView) return;
    if (!isStaff()) {
        screen.intelligenceView.replaceChildren();
        return;
    }

    const runId = ++state.intelRunId;
    if (force) intelligence.invalidate();

    renderIntelligenceDashboard(screen.intelligenceView, null, {
        isStaff: true,
        isLoading: true,
        errorMessage: systemNotice(),
        onRefresh: () => refreshIntelligenceView({ force: true }),
    });

    await nextPaint();
    if (runId !== state.intelRunId || !isStaff()) return;

    try {
        const snapshot = getCampusIntelligence();
        renderIntelligenceDashboard(screen.intelligenceView, snapshot, {
            isStaff: true,
            isLoading: false,
            errorMessage: systemNotice(),
            onRefresh: () => refreshIntelligenceView({ force: true }),
            onJumpToTicket: jumpToTicketFromIntelligence,
            onLookupTicket: ticketId => getTicketResolutionHint(ticketId),
            onDraftNotice: openNoticeDraftFromFinding,
        });
    } catch (error) {
        renderIntelligenceDashboard(screen.intelligenceView, null, {
            isStaff: true,
            isLoading: false,
            errorMessage: error?.message || "Campus Intelligence could not be evaluated right now.",
            onRefresh: () => refreshIntelligenceView({ force: true }),
        });
    }
}

function systemNotice() {
    const messages = [];
    const storageState = readStorageState();
    if (storageState.error) messages.push(storageState.error);
    if (state.seedError) messages.push("Sample requests could not be loaded.");
    return messages.join(" ");
}

function render() {
    if (!state.actor) return;
    const staff = isStaff();
    const owned = allRequests(state.seed).filter(request => staff || request.studentId === state.actor.id);
    const query = screen.query.value.trim().toLowerCase();
    const visible = owned.filter(request => {
        const searchable = [request.id, request.subject, request.text, staff ? request.sender : ""].join(" ").toLowerCase();
        return searchable.includes(query) && (!screen.status.value || request.review.status === screen.status.value)
            && (!staff || !screen.priority.value || request.review.priority === screen.priority.value);
    });
    const selected = visible.find(request => request.id === state.selected) ?? visible[0];
    state.selected = selected?.id ?? null;
    screen.count.textContent = visible.length + " of " + owned.length + " requests";
    renderList(screen.list, visible, state.selected, staff, select);
    const ticketExtras = selected
        ? getComplaintWorkOrdersAndProof(selected.id, state.actor, selected)
        : { workOrders: [], complaintProof: null };
    renderTicket(screen.ticket, selected, staff, changes => {
        const validation = validateReview(changes);
        if (!validation.ok) {
            announce(validation.message);
            return validation;
        }
        write(() => {
            saveReview(selected.id, validation.value, state.actor);
            clearReviewDraft(state.drafts, selected.id);
        }, "Triage saved.");
        return null;
    }, text => {
        write(() => {
            sendUpdate(selected.id, text, state.actor);
            clearReplyDraft(state.drafts, selected.id);
        }, "Update sent to the student.");
    }, state.drafts, {
        allRequests: owned,
        onSelect: select,
        onLocateProblem: target => locateProblemOnMap(target),
        onOpenPhoto: (photo, triggerEl) => openPhotoModal(photo, triggerEl),
        workOrders: ticketExtras.workOrders,
        complaintProof: ticketExtras.complaintProof,
        onRenderTicketExtras: (extrasEl, req) => renderTicketWorkOrdersAndProof(extrasEl, req),
        onAddInternalNote: noteText => {
            write(() => {
                addInternalNote(selected.id, noteText, state.actor);
                clearInternalNoteDraft(state.drafts, selected.id);
            }, "Internal staff note saved.");
        },
    });
}

let qrStream = null;
let qrScanTimer = null;

function stopQrCamera() {
    if (qrScanTimer) {
        clearInterval(qrScanTimer);
        qrScanTimer = null;
    }
    if (qrStream) {
        for (const track of qrStream.getTracks?.() ?? []) track.stop?.();
        qrStream = null;
    }
    if (screen.qrVideo) {
        screen.qrVideo.srcObject = null;
        screen.qrVideo.hidden = true;
    }
    if (screen.qrCamStop) screen.qrCamStop.hidden = true;
    if (screen.qrCamStart) screen.qrCamStart.hidden = false;
}

function applyLocationSelection(label, code = "") {
    const locField = screen.form.elements.location;
    if (locField) {
        locField.value = label;
        locField.dataset.autoSync = "";
    }
    if (screen.regLocPicker && code) screen.regLocPicker.value = code;
    if (code && screen.locArea && screen.locBldg) {
        const reg = findRegisteredLocation(code);
        if (reg) {
            screen.locArea.value = reg.type || "";
            syncStructuredBuildings(reg.type || "", reg.building);
            const resolved = resolveTicketDestination({ location: reg.label, locationDetails: { building: reg.building, locationCode: reg.code } });
            syncStructuredFloors(reg.building, resolved.floor || "");
            syncStructuredRooms(reg.building, resolved.floor || "", reg.label);
        }
    }
    updateVoicePreview();
}

function handleQrPayloadInput(rawPayload) {
    const result = validateLocationQrPayload(rawPayload);
    if (!result.valid) {
        state.lastVerifiedQrCode = "";
        if (screen.qrOpenMap) screen.qrOpenMap.hidden = true;
        if (screen.qrSetStart) screen.qrSetStart.hidden = true;
        if (screen.qrStatus) screen.qrStatus.textContent = result.error;
        return false;
    }
    applyLocationSelection(result.location.label, result.location.code);
    state.lastVerifiedQrCode = result.location.code;
    if (screen.qrOpenMap) screen.qrOpenMap.hidden = false;
    if (screen.qrSetStart) screen.qrSetStart.hidden = false;
    if (screen.qrCodeInput) screen.qrCodeInput.value = "";
    if (screen.qrStatus) {
        screen.qrStatus.textContent = `Verified location: ${result.location.label} (${result.location.code})`;
    }
    stopQrCamera();
    return true;
}

async function updateVoicePreview() {
    if (!screen.voicePreview) return;
    const id = ++state.intakePreviewId;
    const fields = new FormData(screen.form);
    const suggestion = await suggestVoiceIntake({
        subject: String(fields.get("subject") || ""),
        location: String(fields.get("location") || ""),
        text: String(fields.get("message") || ""),
    });
    if (id !== state.intakePreviewId) return;

    if (!suggestion.hasContent) {
        screen.voicePreview.hidden = true;
        screen.voicePreview.replaceChildren();
        return;
    }

    screen.voicePreview.hidden = false;
    screen.voicePreview.replaceChildren(
        el("strong", `Live suggestion (${state.usedVoiceInIntake ? "Voice + Rules" : "Rules preview"})`),
        el(
            "p",
            `Category: ${suggestion.categoryLabel} · Priority: ${suggestion.priorityLabel}`
            + (suggestion.suggestedLocation ? ` · Detected location: ${suggestion.suggestedLocation}` : ""),
        ),
    );
    const currentLoc = String(screen.form.elements.location?.value || "").trim();
    if (suggestion.suggestedLocation && !currentLoc) {
        const useLocBtn = el("button", `Use location "${suggestion.suggestedLocation}"`);
        useLocBtn.type = "button";
        useLocBtn.addEventListener("click", () => {
            applyLocationSelection(suggestion.suggestedLocation, suggestion.suggestedLocationCode);
        });
        screen.voicePreview.append(useLocBtn);
    }
}

function clearPendingPhoto({ clearError = true } = {}) {
    state.photoRunId++;
    state.pendingPhoto = null;
    state.photoProcessing = false;
    if (screen.submit) screen.submit.disabled = false;
    if (screen.photoInput) screen.photoInput.value = "";
    if (screen.photoCameraInput) screen.photoCameraInput.value = "";
    if (clearError && screen.photoError) screen.photoError.textContent = "";
    if (screen.photoPreviewImg) {
        screen.photoPreviewImg.removeAttribute?.("src");
        screen.photoPreviewImg.src = "";
        screen.photoPreviewImg.hidden = false;
    }
    if (screen.photoFilename) screen.photoFilename.textContent = "";
    if (screen.photoSizeInfo) screen.photoSizeInfo.textContent = "";
    if (screen.photoPreview) screen.photoPreview.hidden = true;
    if (screen.photoStatus) screen.photoStatus.textContent = "One photo max. Compressed in your browser before saving.";
}

function renderPhotoPreview(photo) {
    if (!photo || !isSafePhotoDataUrl(photo.dataUrl)) return;
    if (screen.photoPreviewImg) {
        screen.photoPreviewImg.hidden = false;
        screen.photoPreviewImg.src = photo.dataUrl;
    }
    if (screen.photoFilename) screen.photoFilename.textContent = photo.fileName || "complaint-photo.jpg";
    if (screen.photoSizeInfo) {
        const dims = photo.width && photo.height ? `${photo.width}×${photo.height} JPEG · ` : "";
        screen.photoSizeInfo.textContent = `${dims}${formatPhotoSizeKb(photo.estimatedBytes)}`;
    }
    if (screen.photoPreview) screen.photoPreview.hidden = false;
    if (screen.photoStatus) screen.photoStatus.textContent = "Photo ready to attach (saved only on submit).";
}

async function handlePhotoSelection(file) {
    if (!file) return;
    const runId = ++state.photoRunId;
    if (screen.photoError) screen.photoError.textContent = "";
    if (screen.intakeError) screen.intakeError.textContent = "";
    state.photoProcessing = true;
    if (screen.submit) screen.submit.disabled = true;
    if (screen.photoStatus) screen.photoStatus.textContent = "Validating and compressing photo…";
    try {
        const compressed = await compressPhotoFile(file);
        if (runId !== state.photoRunId) return;
        state.pendingPhoto = compressed;
        renderPhotoPreview(compressed);
    } catch (error) {
        if (runId !== state.photoRunId) return;
        clearPendingPhoto({ clearError: false });
        if (screen.photoError) {
            screen.photoError.textContent = error?.message || "Please select a JPG, PNG or WebP image.";
        }
        if (screen.photoStatus) screen.photoStatus.textContent = "Photo was not attached.";
    } finally {
        if (runId === state.photoRunId) {
            state.photoProcessing = false;
            if (screen.submit) screen.submit.disabled = false;
        }
    }
}

function closePhotoModal() {
    screen.photoModal?.close?.();
    if (screen.photoModalImg) {
        screen.photoModalImg.removeAttribute?.("src");
        screen.photoModalImg.src = "";
        screen.photoModalImg.hidden = false;
    }
    if (screen.photoModalError) {
        screen.photoModalError.textContent = "";
        screen.photoModalError.hidden = true;
    }
    if (screen.photoModalMeta) screen.photoModalMeta.textContent = "";
    const trigger = state.lastPhotoTrigger;
    state.lastPhotoTrigger = null;
    trigger?.focus?.();
}

function openPhotoModal(photo, triggerEl = null) {
    if (!screen.photoModal || !photo || !isSafePhotoDataUrl(photo.dataUrl)) return;
    state.lastPhotoTrigger = triggerEl;
    if (screen.photoModalError) {
        screen.photoModalError.textContent = "";
        screen.photoModalError.hidden = true;
    }
    if (screen.photoModalImg) {
        screen.photoModalImg.hidden = false;
        screen.photoModalImg.src = photo.dataUrl;
    }
    if (screen.photoModalMeta) {
        const dims = photo.width && photo.height ? ` · ${photo.width}×${photo.height} JPEG` : "";
        screen.photoModalMeta.textContent = `${photo.fileName || "Attached photo"}${dims}`;
    }
    screen.photoModal.showModal?.();
    screen.photoModalClose?.focus?.();
}

screen.photoInput?.addEventListener("change", () => {
    const file = screen.photoInput.files?.[0];
    if (file) handlePhotoSelection(file);
});
screen.photoCameraBtn?.addEventListener("click", () => {
    screen.photoCameraInput?.click?.();
});
screen.photoCameraInput?.addEventListener("change", () => {
    const file = screen.photoCameraInput.files?.[0];
    if (file) handlePhotoSelection(file);
});
screen.photoRemoveBtn?.addEventListener("click", () => {
    clearPendingPhoto();
    screen.photoInput?.focus?.();
});
screen.photoPreviewImg?.addEventListener("error", () => {
    if (!screen.photoPreviewImg?.src) return;
    if (screen.photoError) screen.photoError.textContent = "Preview image could not be decoded.";
    clearPendingPhoto({ clearError: false });
});
screen.photoModalImg?.addEventListener("error", () => {
    if (!screen.photoModalImg?.src) return;
    screen.photoModalImg.hidden = true;
    if (screen.photoModalError) {
        screen.photoModalError.textContent = "Attached photo could not be displayed.";
        screen.photoModalError.hidden = false;
    }
});
screen.photoModalClose?.addEventListener("click", closePhotoModal);
screen.photoModal?.addEventListener("click", event => {
    if (event.target === screen.photoModal || event.target === screen.photoModalStage) closePhotoModal();
});
screen.photoModal?.addEventListener("cancel", event => {
    event.preventDefault?.();
    closePhotoModal();
});
screen.photoModal?.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        event.preventDefault?.();
        closePhotoModal();
    }
});

function resetVoiceAndQrTransientState({ keepDraft = false } = {}) {
    stopQrCamera();
    if (screen.qrStatus && !keepDraft) screen.qrStatus.textContent = "";
    if (!keepDraft) {
        state.lastVerifiedQrCode = "";
        if (screen.qrOpenMap) screen.qrOpenMap.hidden = true;
        if (screen.qrSetStart) screen.qrSetStart.hidden = true;
        state.usedVoiceInIntake = false;
        if (screen.voiceConfirmWrap) screen.voiceConfirmWrap.hidden = true;
        if (screen.voiceConfirmCheck) screen.voiceConfirmCheck.checked = false;
        if (screen.voicePreview) {
            screen.voicePreview.hidden = true;
            screen.voicePreview.replaceChildren();
        }
        if (screen.voiceStatus) {
            screen.voiceStatus.textContent = isSpeechRecognitionSupported()
                ? "Optional speech-to-text, or type normally."
                : "Speech input unsupported in this browser — type normally.";
        }
        if (screen.regLocPicker) screen.regLocPicker.value = "";
        if (screen.form.elements.location) screen.form.elements.location.dataset.autoSync = "";
        refreshStructuredLocationOptions({ preserveSelection: false });
        clearPendingPhoto();
    }
}

function syncStructuredBuildings(areaFilter = "", preferred = "") {
    if (!screen.locBldg) return;
    const { buildings } = getMergedLocatorCatalog();
    const list = areaFilter
        ? buildings.filter(b => b.area === areaFilter || REGISTERED_LOCATIONS.some(l => l.building === b.building && l.type === areaFilter))
        : buildings;
    screen.locBldg.replaceChildren();
    const def = el("option", "Select building / block…");
    def.value = "";
    screen.locBldg.append(def);
    for (const b of list) {
        const opt = el("option", b.building);
        opt.value = b.building;
        screen.locBldg.append(opt);
    }
    screen.locBldg.value = list.some(b => b.building === preferred) ? preferred : "";
}

function syncStructuredFloors(buildingName = "", preferred = "") {
    if (!screen.locFloor) return;
    const { floorsByBuilding } = getMergedLocatorCatalog();
    const floors = buildingName && floorsByBuilding[buildingName] ? floorsByBuilding[buildingName].floors : [];
    screen.locFloor.replaceChildren();
    const def = el("option", buildingName ? (floors.length ? "Select floor…" : "No configured floors (enter manually)") : "Select floor…");
    def.value = "";
    screen.locFloor.append(def);
    for (const fl of floors) {
        const opt = el("option", fl);
        opt.value = fl;
        screen.locFloor.append(opt);
    }
    screen.locFloor.value = floors.includes(preferred) ? preferred : "";
}

function syncStructuredRooms(buildingName = "", floorName = "", preferred = "") {
    if (!screen.locRoom) return;
    const { floorsByBuilding } = getMergedLocatorCatalog();
    const schemaNodes = (buildingName && floorsByBuilding[buildingName]?.nodes) || [];
    const filteredNodes = schemaNodes.filter(n => (!floorName || n.floor === floorName) && !["corridor", "entrance"].includes(n.type));
    const regMatches = buildingName
        ? REGISTERED_LOCATIONS.filter(l => l.building === buildingName && (!floorName || filteredNodes.some(n => n.code === l.code) || schemaNodes.every(n => !n.code)))
        : [];
    const seen = new Set();
    const roomChoices = [];
    for (const n of filteredNodes) {
        if (!seen.has(n.label)) { seen.add(n.label); roomChoices.push(n.label); }
    }
    for (const r of regMatches) {
        if (!seen.has(r.label)) { seen.add(r.label); roomChoices.push(r.label); }
    }
    screen.locRoom.replaceChildren();
    const def = el("option", "Select room / facility (optional)…");
    def.value = "";
    screen.locRoom.append(def);
    for (const label of roomChoices) {
        const opt = el("option", label);
        opt.value = label;
        screen.locRoom.append(opt);
    }
    screen.locRoom.value = roomChoices.includes(preferred) ? preferred : "";
}

function refreshStructuredLocationOptions({ preserveSelection = true } = {}) {
    if (!screen.locArea || !screen.locBldg) return;
    const prevArea = preserveSelection ? screen.locArea.value : "";
    const prevBldg = preserveSelection ? screen.locBldg.value : "";
    const prevFloor = preserveSelection && screen.locFloor ? screen.locFloor.value : "";
    const prevRoom = preserveSelection && screen.locRoom ? screen.locRoom.value : "";

    screen.locArea.replaceChildren();
    const areaDef = el("option", "Select campus area…");
    areaDef.value = "";
    screen.locArea.append(areaDef);
    for (const [k, label] of Object.entries(MAP_GROUP_LABELS)) {
        const opt = el("option", label);
        opt.value = k;
        screen.locArea.append(opt);
    }
    screen.locArea.value = Object.hasOwn(MAP_GROUP_LABELS, prevArea) ? prevArea : "";
    syncStructuredBuildings(screen.locArea.value, prevBldg);
    syncStructuredFloors(screen.locBldg.value, prevFloor);
    syncStructuredRooms(screen.locBldg.value, screen.locFloor?.value || "", prevRoom);
    if (!preserveSelection && screen.locLandmark) screen.locLandmark.value = "";
}

function syncManualLocationFromStructured() {
    const locField = screen.form.elements.location;
    if (!locField) return;
    const area = screen.locArea?.value || "";
    const building = screen.locBldg?.value || "";
    const floor = screen.locFloor?.value || "";
    const room = screen.locRoom?.value || "";
    const landmark = screen.locLandmark?.value || "";
    if (!area && !building && !floor && !room) return;
    const check = validateStructuredLocation({ area, building, floor, room, landmark, manualText: "" });
    if (check.ok && check.location) {
        locField.value = check.location;
        locField.dataset.autoSync = "1";
        updateVoicePreview();
    }
}

refreshStructuredLocationOptions({ preserveSelection: false });
screen.form.elements.location?.addEventListener("input", () => {
    screen.form.elements.location.dataset.autoSync = "";
});
screen.locArea?.addEventListener("change", () => {
    syncStructuredBuildings(screen.locArea.value, screen.locBldg?.value || "");
    syncStructuredFloors(screen.locBldg?.value || "", "");
    syncStructuredRooms(screen.locBldg?.value || "", "", "");
    syncManualLocationFromStructured();
});
screen.locBldg?.addEventListener("change", () => {
    syncStructuredFloors(screen.locBldg.value, "");
    syncStructuredRooms(screen.locBldg.value, "", "");
    syncManualLocationFromStructured();
});
screen.locFloor?.addEventListener("change", () => {
    syncStructuredRooms(screen.locBldg?.value || "", screen.locFloor.value, screen.locRoom?.value || "");
    syncManualLocationFromStructured();
});
screen.locRoom?.addEventListener("change", () => {
    syncManualLocationFromStructured();
});
screen.locLandmark?.addEventListener("input", () => {
    const locField = screen.form.elements.location;
    if (!locField) return;
    if (!locField.value || locField.dataset.autoSync === "1") syncManualLocationFromStructured();
});

if (screen.regLocPicker) {
    const emptyOpt = el("option", "Choose registered campus location (fallback)…");
    emptyOpt.value = "";
    screen.regLocPicker.append(emptyOpt);
    for (const [typeKey, typeLabel] of Object.entries(LOCATION_TYPES)) {
        const group = el("optgroup");
        group.label = typeLabel;
        for (const loc of REGISTERED_LOCATIONS.filter(l => l.type === typeKey)) {
            const opt = el("option", `${loc.label} (${loc.code})`);
            opt.value = loc.code;
            group.append(opt);
        }
        screen.regLocPicker.append(group);
    }
    screen.regLocPicker.addEventListener("change", () => {
        const loc = findRegisteredLocation(screen.regLocPicker.value);
        if (loc) applyLocationSelection(loc.label, loc.code);
    });
}

if (screen.voiceLang) {
    for (const lang of VOICE_LANGUAGES) {
        const opt = el("option", lang.label);
        opt.value = lang.code;
        screen.voiceLang.append(opt);
    }
}

const intakeSpeech = createSpeechController({
    onInterim: preview => {
        if (screen.voiceStatus) screen.voiceStatus.textContent = `Listening: "${preview}"`;
    },
    onResult: transcript => {
        const msgEl = screen.form.elements.message;
        if (msgEl) msgEl.value = appendVoiceTranscript(msgEl.value, transcript);
        state.usedVoiceInIntake = true;
        if (screen.voiceConfirmWrap) screen.voiceConfirmWrap.hidden = false;
        if (screen.voiceConfirmCheck) screen.voiceConfirmCheck.checked = false;
        if (screen.voiceStatus) screen.voiceStatus.textContent = "Speech converted to editable text. Review and confirm before submitting.";
        updateVoicePreview();
        msgEl?.focus();
    },
    onError: msg => {
        if (screen.voiceStatus) screen.voiceStatus.textContent = msg;
    },
    onEnd: () => {
        if (screen.voiceMicBtn) {
            screen.voiceMicBtn.textContent = isSpeechRecognitionSupported() ? "Speak complaint" : "Voice unavailable (type instead)";
        }
    },
});

if (screen.voiceMicBtn) {
    if (!isSpeechRecognitionSupported()) {
        screen.voiceMicBtn.textContent = "Voice unavailable (type instead)";
        if (screen.voiceStatus) screen.voiceStatus.textContent = "Speech input unsupported in this browser — type normally.";
    }
    screen.voiceMicBtn.addEventListener("click", () => {
        if (intakeSpeech.isListening()) {
            intakeSpeech.stop();
            screen.voiceMicBtn.textContent = "Speak complaint";
            if (screen.voiceStatus) screen.voiceStatus.textContent = "Voice capture stopped. Edit text above before submitting.";
            return;
        }
        const started = intakeSpeech.start(screen.voiceLang?.value || "en-IN");
        if (started) screen.voiceMicBtn.textContent = "Stop speaking";
    });
}

screen.form.elements.subject?.addEventListener("input", updateVoicePreview);
screen.form.elements.location?.addEventListener("input", updateVoicePreview);
screen.form.elements.message?.addEventListener("input", updateVoicePreview);

screen.toggleQrBtn?.addEventListener("click", () => {
    if (!screen.qrPanel) return;
    screen.qrPanel.hidden = !screen.qrPanel.hidden;
    if (screen.qrPanel.hidden) stopQrCamera();
});
screen.qrVerifyBtn?.addEventListener("click", () => {
    handleQrPayloadInput(screen.qrCodeInput?.value || "");
});
screen.qrOpenMap?.addEventListener("click", () => {
    if (!state.lastVerifiedQrCode) return;
    intakeSpeech.stop();
    stopQrCamera();
    screen.intake.close();
    state.locateProblemTicketId = null;
    state.navRouteActive = false;
    openMapAtLocation(state.lastVerifiedQrCode);
});
screen.qrSetStart?.addEventListener("click", () => {
    if (!state.lastVerifiedQrCode) return;
    state.navStartPoint = state.lastVerifiedQrCode;
    const startLoc = findRegisteredLocation(state.lastVerifiedQrCode);
    intakeSpeech.stop();
    stopQrCamera();
    screen.intake.close();
    if (state.locateProblemTicketId) state.navRouteActive = true;
    state.view = "map";
    applyWorkspaceView();
    renderMapView();
    announce(`Navigation starting point set to ${startLoc ? startLoc.label : state.lastVerifiedQrCode}.`);
});
screen.qrCamStop?.addEventListener("click", () => {
    stopQrCamera();
    if (screen.qrStatus) screen.qrStatus.textContent = "Camera stopped.";
});
screen.qrCamStart?.addEventListener("click", async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        if (screen.qrStatus) screen.qrStatus.textContent = "Camera access unavailable here. Scan a QR image file, enter code, or pick location above.";
        return;
    }
    if (typeof window?.BarcodeDetector !== "function") {
        if (screen.qrStatus) screen.qrStatus.textContent = "Live camera BarcodeDetector unsupported in this browser. Upload a QR image or use the location picker.";
        return;
    }
    try {
        qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (screen.qrVideo) {
            screen.qrVideo.srcObject = qrStream;
            screen.qrVideo.hidden = false;
            await screen.qrVideo.play?.();
        }
        if (screen.qrCamStart) screen.qrCamStart.hidden = true;
        if (screen.qrCamStop) screen.qrCamStop.hidden = false;
        if (screen.qrStatus) screen.qrStatus.textContent = "Point camera at a Campus Helpdesk location QR code…";
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        qrScanTimer = setInterval(async () => {
            if (!screen.qrVideo || screen.qrVideo.readyState < 2) return;
            try {
                const hits = await detector.detect(screen.qrVideo);
                if (hits?.length && hits[0]?.rawValue) handleQrPayloadInput(hits[0].rawValue);
            } catch { /* wait next frame */ }
        }, 350);
    } catch {
        stopQrCamera();
        if (screen.qrStatus) screen.qrStatus.textContent = "Camera permission denied or unavailable. Enter QR code or select location manually.";
    }
});
screen.qrFile?.addEventListener("change", async () => {
    const file = screen.qrFile.files?.[0];
    if (!file) return;
    try {
        if (typeof window?.BarcodeDetector === "function" && typeof createImageBitmap === "function") {
            const bitmap = await createImageBitmap(file);
            const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
            const hits = await detector.detect(bitmap);
            bitmap.close?.();
            if (hits?.length && hits[0]?.rawValue && handleQrPayloadInput(hits[0].rawValue)) return;
        }
        // Fallback pure-JS raster QR decoder for downloaded Campus Helpdesk PNGs/images
        if (typeof URL?.createObjectURL === "function" && typeof Image === "function") {
            const url = URL.createObjectURL(file);
            const img = new Image();
            await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
            URL.revokeObjectURL?.(url);
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0);
            const decoded = decodeQrFromImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));
            if (decoded && handleQrPayloadInput(decoded)) return;
        }
        if (screen.qrStatus) screen.qrStatus.textContent = "Could not detect a valid Campus Helpdesk QR code in that image. Paste code or select location manually.";
    } catch {
        if (screen.qrStatus) screen.qrStatus.textContent = "QR image could not be scanned. Enter the code or pick a location manually.";
    } finally {
        screen.qrFile.value = "";
    }
});

function openWorkspace(account) {
    intelligence.clear();
    state.intelRunId++;
    state.actor = account;
    state.selected = null;
    state.view = screen.dashboardView ? "dashboard" : "requests";
    state.editingNotice = null;
    state.intelligenceNoticeDraft = null;
    state.selectedMapCode = null;
    state.mapEditMode = false;
    state.locateProblemTicketId = null;
    state.activeMapFloor = "";
    state.navStartPoint = "Campus Main Entrance";
    state.navRouteActive = false;
    state.woPrefillComplaintId = "";
    state.proofDrafts.clear();
    state.lfPhotoDraft = null;
    state.drafts.clear();
    screen.ticket.dataset.requestId = "";
    screen.ticket.dataset.staff = "";
    screen.form.reset();
    resetVoiceAndQrTransientState({ keepDraft: false });
    closePhotoModal();
    screen.signin.hidden = true;
    screen.workspace.hidden = false;
    screen.name.textContent = account.name;
    screen.role.textContent = account.role;
    const action = isStaff() ? "Log a message" : "New request";
    screen.newButton.textContent = action;
    setNavButtonText(screen.intakeNav, action);
    screen.priorityField.hidden = !isStaff();
    resetFilters();
    updateNoticesNavCount();
    applyWorkspaceView();
    render();
    if (state.view === "dashboard") renderDashboardView();
    applyDeepLinkLocation();
    announce(systemNotice());
}

function applyDeepLinkLocation() {
    if (typeof window === "undefined" || !window.location) return;
    const raw = (window.location.search || "") + (window.location.hash || "");
    if (!raw.includes("loc=")) return;
    const check = validateLocationQrPayload(raw);
    if (check.valid) {
        applyLocationSelection(check.location.label, check.location.code);
        openMapAtLocation(check.location.code);
        announce(`Verified QR location opened on Campus Map: ${check.location.label}.`);
    }
}

function openIntake() {
    const staff = isStaff();
    refreshStructuredLocationOptions({ preserveSelection: true });
    screen.intakeError.textContent = "";
    screen.reporter.hidden = !staff;
    screen.form.elements.reporter.required = staff;
    screen.intakeTitle.textContent = staff ? "Log a message" : "New request";
    screen.submit.textContent = staff ? "Add to service desk" : "Submit request";
    screen.intake.showModal();
}

screen.signinForm.addEventListener("submit", event => {
    event.preventDefault();
    const account = accounts.find(item => item.id === screen.picker.value);
    if (!account) return;
    sessionStorage.setItem(sessionKey, account.id);
    openWorkspace(account);
});
byId("signout").addEventListener("click", () => {
    sessionStorage.removeItem(sessionKey);
    intelligence.clear();
    intakeSpeech.stop();
    state.intelRunId++;
    state.actor = null;
    state.selected = null;
    state.view = "requests";
    state.editingNotice = null;
    state.intelligenceNoticeDraft = null;
    state.selectedMapCode = null;
    state.mapEditMode = false;
    state.locateProblemTicketId = null;
    state.activeMapFloor = "";
    state.navStartPoint = "Campus Main Entrance";
    state.navRouteActive = false;
    state.woPrefillComplaintId = "";
    state.proofDrafts.clear();
    state.lfPhotoDraft = null;
    state.drafts.clear();
    screen.ticket.dataset.requestId = "";
    screen.ticket.dataset.staff = "";
    screen.form.reset();
    resetVoiceAndQrTransientState({ keepDraft: false });
    closePhotoModal();
    screen.ticket.replaceChildren();
    screen.list.replaceChildren();
    setMobileNavOpen(false);
    for (const viewEl of [
        screen.dashboardView, screen.mapView, screen.intelligenceView, screen.qrView, screen.noticesView,
        screen.votingView, screen.workordersView, screen.lostfoundView, screen.queueView, screen.helpexchangeView,
    ]) {
        if (viewEl) {
            viewEl.replaceChildren();
            viewEl.hidden = true;
        }
    }
    if (screen.intelligenceNav) {
        screen.intelligenceNav.hidden = true;
        screen.intelligenceNav.removeAttribute?.("aria-current");
    }
    if (screen.qrNav) {
        screen.qrNav.hidden = true;
        screen.qrNav.removeAttribute?.("aria-current");
    }
    if (screen.requestsView) screen.requestsView.hidden = Boolean(screen.dashboardView);
    if (screen.dashboardView) screen.dashboardView.hidden = false;
    screen.workspace.hidden = true;
    screen.signin.hidden = false;
    screen.picker.focus();
});
screen.dashboardNav?.addEventListener("click", () => {
    navigateToView("dashboard");
});
byId("requests-nav").addEventListener("click", () => {
    navigateToView("requests");
});
screen.mapNav?.addEventListener("click", () => {
    state.view = "map";
    applyWorkspaceView();
    renderMapView();
});
screen.noticesNav?.addEventListener("click", () => {
    state.view = "notices";
    applyWorkspaceView();
    renderNoticesView();
});
screen.votingNav?.addEventListener("click", () => {
    state.view = "voting";
    applyWorkspaceView();
    renderVotingView();
});
screen.workordersNav?.addEventListener("click", () => {
    state.view = "workorders";
    applyWorkspaceView();
    renderWorkOrdersView();
});
screen.lostfoundNav?.addEventListener("click", () => {
    state.view = "lostfound";
    applyWorkspaceView();
    renderLostFoundView();
});
screen.queueNav?.addEventListener("click", () => {
    state.view = "queue";
    applyWorkspaceView();
    renderQueueView();
});
screen.helpexchangeNav?.addEventListener("click", () => {
    state.view = "helpexchange";
    applyWorkspaceView();
    renderHelpExchangeView();
});
screen.intelligenceNav?.addEventListener("click", () => {
    if (!isStaff()) return;
    state.view = "intelligence";
    applyWorkspaceView();
    refreshIntelligenceView({ force: true });
});
screen.qrNav?.addEventListener("click", () => {
    if (!isStaff()) return;
    state.view = "qr";
    applyWorkspaceView();
    renderQrView();
});
byId("close-intake").addEventListener("click", () => {
    intakeSpeech.stop();
    stopQrCamera();
    clearPendingPhoto();
    screen.intake.close();
});
screen.intake.addEventListener?.("cancel", () => {
    intakeSpeech.stop();
    stopQrCamera();
    clearPendingPhoto();
});
screen.form.addEventListener?.("reset", () => {
    clearPendingPhoto();
});
screen.intakeNav.addEventListener("click", () => {
    setMobileNavOpen(false);
    openIntake();
});
screen.newButton.addEventListener("click", openIntake);
screen.form.addEventListener("submit", event => {
    event.preventDefault();
    if (state.photoProcessing) {
        screen.intakeError.textContent = "Please wait a moment while your photo finishes compressing.";
        return;
    }
    const fields = new FormData(screen.form);
    const value = key => String(fields.get(key) || "").trim();
    const structCheck = validateStructuredLocation({
        area: screen.locArea?.value || "",
        building: screen.locBldg?.value || "",
        floor: screen.locFloor?.value || "",
        room: screen.locRoom?.value || "",
        landmark: screen.locLandmark?.value || value("landmark"),
        manualText: value("location"),
    });
    if (!structCheck.ok) {
        screen.intakeError.textContent = structCheck.message;
        return;
    }
    const values = {
        reporter: value("reporter"),
        subject: value("subject"),
        location: structCheck.location,
        locationDetails: structCheck.locationDetails,
        photo: state.pendingPhoto,
        text: value("message"),
    };
    if (!values.subject || !values.text || (isStaff() && !values.reporter)) {
        screen.intakeError.textContent = "Enter the required details before submitting.";
        return;
    }
    if (state.usedVoiceInIntake && screen.voiceConfirmCheck && !screen.voiceConfirmCheck.checked) {
        screen.intakeError.textContent = "Please review your voice-captured text and check the confirmation box before submitting.";
        return;
    }
    try {
        state.selected = submitRequest(values, state.actor);
    } catch (error) {
        screen.intakeError.textContent = error?.message || STORAGE_FULL_PHOTO_ERROR;
        return;
    }
    intelligence.invalidate();
    intakeSpeech.stop();
    screen.form.reset();
    resetVoiceAndQrTransientState({ keepDraft: false });
    screen.intake.close();
    resetFilters();
    state.view = "requests";
    applyWorkspaceView();
    render();
    announce("Request saved as " + state.selected + ".");
});
screen.query.addEventListener("input", render);
screen.status.addEventListener("change", render);
screen.priority.addEventListener("change", render);
window.addEventListener("storage", event => {
    if (event.key === "campus-helpdesk-workspace-v2" || event.key === null) {
        intelligence.invalidate();
        render();
        if (state.view === "dashboard") renderDashboardView();
        if (isStaff() && state.view === "intelligence") refreshIntelligenceView({ force: false });
        if (state.view === "map") renderMapView();
        const notice = systemNotice();
        if (notice) announce(notice);
    }
    if (event.key === NOTICES_STORAGE_KEY || event.key === null) {
        updateNoticesNavCount();
        if (state.view === "dashboard") renderDashboardView();
        if (state.view === "notices") renderNoticesView();
        if (state.view === "map") renderMapView();
    }
    if (event.key === MAP_LAYOUT_STORAGE_KEY || event.key === FACILITY_STATUS_STORAGE_KEY || event.key === LOCATOR_CONFIG_STORAGE_KEY || event.key === null) {
        refreshStructuredLocationOptions({ preserveSelection: true });
        if (state.view === "map") renderMapView();
    }
    if (event.key === themeKey || event.key === null) {
        applyTheme(readSavedTheme(), { persist: false });
    }
    if (event.key === VOTING_STORAGE_KEY || event.key === null) {
        if (state.view === "voting") renderVotingView();
    }
    if (event.key === WORKORDERS_STORAGE_KEY || event.key === null) {
        if (state.view === "dashboard") renderDashboardView();
        if (state.view === "workorders") renderWorkOrdersView();
        render();
    }
    if (event.key === LOST_FOUND_STORAGE_KEY || event.key === null) {
        if (state.view === "dashboard") renderDashboardView();
        if (state.view === "lostfound") renderLostFoundView();
    }
    if (event.key === QUEUE_STORAGE_KEY || event.key === null) {
        if (state.view === "dashboard") renderDashboardView();
        if (state.view === "queue") renderQueueView();
    }
    if (event.key === EXCHANGE_STORAGE_KEY || event.key === null) {
        if (state.view === "helpexchange") renderHelpExchangeView();
    }
});

const signedIn = accounts.find(account => account.id === sessionStorage.getItem(sessionKey));
if (signedIn) openWorkspace(signedIn);
try {
    state.seed = await readSeed();
    intelligence.invalidate();
    render();
    if (state.view === "dashboard") renderDashboardView();
    if (isStaff() && state.view === "intelligence") refreshIntelligenceView({ force: false });
    if (state.view === "map") renderMapView();
} catch {
    state.seedError = true;
    if (state.view === "dashboard") renderDashboardView();
    if (isStaff() && state.view === "intelligence") refreshIntelligenceView({ force: false });
    if (state.view === "map") renderMapView();
    if (state.actor) announce(systemNotice());
}

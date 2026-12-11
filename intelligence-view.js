import { categories } from "./rules.js";
import { statuses, teams } from "./store.js";
import { el } from "./view.js";

const categoryLabels = Object.fromEntries(Object.entries(categories).map(([key, item]) => [key, item.label]));

const dateFormat = new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});

function formatWhen(iso) {
    if (!iso) return "Unavailable";
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return "Unavailable";
    return dateFormat.format(new Date(ms));
}

function humanizeToken(token) {
    return String(token ?? "")
        .replace(/_/g, " ")
        .replace(/\b\w/g, ch => ch.toUpperCase());
}

function badge(text, toneClass = "") {
    return el("span", text, toneClass ? `pill ${toneClass}` : "pill");
}

function ticketLinkButton(ticketId, onJumpToTicket) {
    const id = String(ticketId ?? "");
    if (!onJumpToTicket) return badge(id);
    const btn = el("button", id, "pill intel-ticket-link");
    btn.type = "button";
    btn.title = `Open request ${id} in Service desk`;
    btn.addEventListener("click", () => onJumpToTicket(id));
    return btn;
}

function appendTicketButtons(container, label, ticketIds, onJumpToTicket, suffixNote = "") {
    if (!Array.isArray(ticketIds) || !ticketIds.length) return;
    const row = el("div", undefined, "intel-ticket-row");
    row.append(el("span", label + ":", "intel-field-label"));
    const list = el("div", undefined, "badges");
    for (const id of ticketIds) {
        list.append(ticketLinkButton(id, onJumpToTicket));
    }
    if (suffixNote) list.append(el("span", suffixNote, "row-meta"));
    row.append(list);
    container.append(row);
}

function sectionHeader(titleText, subtitleText, badgeText, badgeTone = "") {
    const head = el("header", undefined, "intel-section-head");
    const left = el("div");
    left.append(el("h2", titleText), el("p", subtitleText, "muted"));
    head.append(left);
    if (badgeText) head.append(badge(badgeText, badgeTone));
    return head;
}

function draftNoticeButton(finding, onDraftNotice) {
    if (!onDraftNotice) return null;
    const btn = el("button", "Draft notice from finding", "intel-draft-notice");
    btn.type = "button";
    btn.addEventListener("click", () => onDraftNotice(finding));
    return btn;
}

function emptyCard(titleText, detailText) {
    const box = el("div", undefined, "intel-empty");
    box.append(el("strong", titleText), el("p", detailText, "muted"));
    return box;
}

function renderSummaryAndBanner(data, { onRefresh, isLoading, errorMessage }) {
    const frag = document.createDocumentFragment();

    // Top control & status toolbar
    const toolbar = el("div", undefined, "intel-toolbar");
    const meta = el("div", undefined, "intel-toolbar-meta");
    meta.append(
        badge("Staff-only · Advisory Intelligence", "pill-advisory"),
        el(
            "span",
            data?.referenceTime
                ? `Reference window: ${formatWhen(data.referenceTime)} (${data.timelineMode ?? "auto"})`
                : "Reference window: Ready to evaluate",
            "row-meta",
        ),
    );
    const refreshBtn = el("button", isLoading ? "Refreshing…" : "Refresh intelligence", "primary");
    refreshBtn.type = "button";
    refreshBtn.id = "intel-refresh";
    refreshBtn.disabled = Boolean(isLoading);
    refreshBtn.addEventListener("click", () => onRefresh?.());
    toolbar.append(meta, refreshBtn);
    frag.append(toolbar);

    // Loading state
    if (isLoading) {
        const loading = el("div", undefined, "intel-banner intel-banner-loading");
        loading.setAttribute("role", "status");
        loading.append(
            el("strong", "Analyzing campus requests…"),
            el("p", "Running Ripple Effect Detector, Campus Pulse, Silent Crisis Detector, Smart Resolution, and Incident Correlation."),
        );
        frag.append(loading);
    }

    // Error state
    if (errorMessage) {
        const err = el("div", undefined, "intel-banner intel-banner-error");
        err.setAttribute("role", "alert");
        err.append(
            el("strong", "Intelligence status warning"),
            el("p", errorMessage),
        );
        frag.append(err);
    }

    // Permanent non-assertive advisory & safety disclosure
    const disclaimer = el("div", undefined, "intel-banner intel-banner-advisory");
    disclaimer.append(
        el("strong", "Unverified advisory signals only"),
        el("p", "Findings below highlight candidate patterns and precedent from local requests. Staff must verify details before assigning teams, replying, or resolving tickets. No records are modified automatically."),
    );
    frag.append(disclaimer);

    if (!data) return frag;

    // Data quality warnings (clock skew, short multi-day span, missing timestamps/locations, storage state)
    const warnings = data.dataQuality?.warnings ?? [];
    if (warnings.length) {
        const qualityBox = el("div", undefined, "intel-banner intel-banner-warn");
        qualityBox.append(el("strong", "Data quality & timeline notes"));
        const ul = el("ul", undefined, "intel-list");
        for (const w of warnings) ul.append(el("li", w));
        qualityBox.append(ul);
        frag.append(qualityBox);
    }

    // KPI overview strip
    const s = data.summary ?? {};
    const stats = el("section", undefined, "intel-kpis");
    stats.setAttribute("aria-label", "Intelligence summary metrics");
    for (const [label, value, tone] of [
        ["Requests analyzed", String(s.totalTicketsAnalyzed ?? 0), ""],
        ["Correlated incidents", String(s.correlatedIncidentCount ?? 0), (s.correlatedIncidentCount ?? 0) > 0 ? "kpi-alert" : ""],
        ["Ripple alerts", String(s.rippleCount ?? 0), (s.rippleCount ?? 0) > 0 ? "kpi-alert" : ""],
        ["Silent crises", String(s.silentCrisisCount ?? 0), (s.silentCrisisCount ?? 0) > 0 ? "kpi-alert" : ""],
        ["Pulse patterns", String((s.recurringCount ?? 0) + (s.hotspotCount ?? 0) + (s.risingCount ?? 0)), ""],
        ["Resolution matches", String(s.resolutionHintsCount ?? 0), ""],
    ]) {
        const card = el("div", undefined, tone ? `intel-kpi ${tone}` : "intel-kpi");
        card.append(el("span", label, "intel-kpi-label"), el("strong", value, "intel-kpi-value"));
        stats.append(card);
    }
    frag.append(stats);

    return frag;
}

function renderRippleSection(ripples, onJumpToTicket, onDraftNotice) {
    const section = el("section", undefined, "intel-section");
    section.dataset.module = "ripple";
    section.append(
        sectionHeader(
            "1. Ripple Effect Detector",
            "Detects possible widespread multi-location outages or connected complaints within short time windows.",
            `${ripples.length} cluster${ripples.length === 1 ? "" : "s"}`,
            ripples.length ? "priority-high" : "",
        ),
    );

    if (!ripples.length) {
        section.append(emptyCard(
            "No widespread multi-location clusters detected",
            "Ripple triggers when 3+ unresolved complaints from distinct campus locations (or 3+ portal/exam reporters) share the same active symptom within the detection window.",
        ));
        return section;
    }

    const grid = el("div", undefined, "intel-cards");
    for (const inc of ripples) {
        const card = el("article", undefined, "intel-card");
        const top = el("div", undefined, "badges");
        top.append(
            badge(inc.incidentId),
            badge(humanizeToken(inc.scope), "pill-waiting"),
            badge(`${humanizeToken(inc.confidence)} confidence`, inc.confidence === "high" ? "priority-high" : ""),
            badge("Unverified hypothesis", "pill-advisory"),
        );
        card.append(top, el("h3", inc.symptomLabel), el("p", inc.explanation));

        const facts = el("dl", undefined, "recommendation");
        facts.append(
            el("dt", "Locations"),
            el("dd", inc.distinctLocations?.length ? `${inc.distinctLocations.join(", ")} (${inc.zones?.join(", ") || "campus"})` : "Centralized / no room specified"),
            el("dt", "Estimated impact"),
            el("dd", `${inc.affectedCount} reports · ~${inc.estimatedAffectedStudents} distinct reporter(s) · ${inc.timeSpan?.spanMinutes ?? 0} min span`),
            el("dt", "Hypothesis"),
            el("dd", inc.hypothesis),
            el("dt", "Suggested check"),
            el("dd", inc.recommendedCheck),
        );
        card.append(facts);
        appendTicketButtons(card, "Related cluster tickets", inc.ticketIds, onJumpToTicket);
        const draftBtn = draftNoticeButton(inc, onDraftNotice);
        if (draftBtn) card.append(draftBtn);
        grid.append(card);
    }
    section.append(grid);
    return section;
}

function renderPulseSection(pulse, onJumpToTicket, onDraftNotice) {
    const section = el("section", undefined, "intel-section");
    section.dataset.module = "campus-pulse";
    const summary = pulse?.summary ?? {};
    const totalFindings = (summary.recurringCount ?? 0) + (summary.hotspotCount ?? 0) + (summary.risingCount ?? 0);
    section.append(
        sectionHeader(
            "2. Campus Pulse",
            "Longer-term recurring campus problems, location hotspots, category trends, and rising frequency patterns.",
            `${summary.totalEpisodes ?? 0} episode(s) · ${totalFindings} finding(s)`,
            totalFindings ? "pill-waiting" : "",
        ),
    );

    const dq = pulse?.dataQuality ?? {};
    const subgrid = el("div", undefined, "intel-pulse-grid");

    // 2a. Recurring Problems
    const recPanel = el("div", undefined, "intel-subpanel");
    recPanel.append(el("h3", `Recurring problems (${pulse?.recurringProblems?.length ?? 0})`));
    if (!pulse?.recurringProblems?.length) {
        recPanel.append(emptyCard(
            dq.sufficientForRecurrence ? "No multi-day recurring issues found" : "Insufficient history for multi-day recurrence",
            dq.sufficientForRecurrence
                ? "No same-issue clusters repeated across separate days."
                : "Requires complaint timestamps spanning at least 2 calendar days across 2+ distinct episodes.",
        ));
    } else {
        for (const item of pulse.recurringProblems) {
            const card = el("article", undefined, "intel-card intel-card-compact");
            const badges = el("div", undefined, "badges");
            badges.append(
                badge(humanizeToken(item.subDomain)),
                badge(`${item.confidence} confidence`),
                badge("Advisory", "pill-advisory"),
            );
            card.append(badges, el("strong", `${item.location || item.zone || "Campus"} — ${humanizeToken(item.issueKey)}`), el("p", item.explanation));
            appendTicketButtons(card, "Supporting tickets", item.ticketIds, onJumpToTicket);
            recPanel.append(card);
        }
    }

    // 2b. Complaint Hotspots
    const hotPanel = el("div", undefined, "intel-subpanel");
    hotPanel.append(el("h3", `Location hotspots (${pulse?.hotspots?.length ?? 0})`));
    if (!pulse?.hotspots?.length) {
        hotPanel.append(emptyCard(
            dq.sufficientForHotspots ? "No anomalous location hotspots" : "Insufficient located records for hotspots",
            dq.sufficientForHotspots
                ? "Complaint volume is evenly distributed across recorded areas."
                : "Requires at least 6 located complaints distributed across 2 or more campus locations.",
        ));
    } else {
        for (const spot of pulse.hotspots) {
            const card = el("article", undefined, "intel-card intel-card-compact");
            const badges = el("div", undefined, "badges");
            badges.append(
                badge(humanizeToken(spot.level)),
                badge(`${spot.episodeCount} episode(s)`),
                badge(`${spot.confidence} confidence`),
                badge("Advisory", "pill-advisory"),
            );
            card.append(badges, el("strong", spot.locationLabel), el("p", spot.explanation));
            appendTicketButtons(card, "Hotspot tickets", spot.ticketIds, onJumpToTicket);
            const draftBtn = draftNoticeButton(spot, onDraftNotice);
            if (draftBtn) card.append(draftBtn);
            hotPanel.append(card);
        }
    }

    // 2c. Rising Complaint Trends & Maintenance Suggestions
    const risePanel = el("div", undefined, "intel-subpanel");
    risePanel.append(el("h3", `Rising complaint trends (${pulse?.risingIssues?.length ?? 0})`));
    if (!pulse?.risingIssues?.length) {
        risePanel.append(emptyCard(
            dq.sufficientForTrends ? "No statistically significant surges" : "Insufficient multi-day span for trend detection",
            dq.sufficientForTrends
                ? "Category and zone frequencies show no sharp surge vs baseline."
                : "Requires at least 8 timed complaints spanning 4+ days to compare baseline vs recent rates.",
        ));
    } else {
        for (const ris of pulse.risingIssues) {
            const card = el("article", undefined, "intel-card intel-card-compact");
            const badges = el("div", undefined, "badges");
            badges.append(badge(ris.scopeType === "zone" ? "Area surge" : "Category surge", "pill-waiting"), badge("Advisory", "pill-advisory"));
            card.append(
                badges,
                el("strong", `${ris.label}: ${ris.baselineCount} → ${ris.recentCount} episodes`),
                el("p", ris.explanation),
            );
            appendTicketButtons(card, "Recent tickets", ris.ticketIds, onJumpToTicket);
            const draftBtn = draftNoticeButton(ris, onDraftNotice);
            if (draftBtn) card.append(draftBtn);
            risePanel.append(card);
        }
    }

    subgrid.append(recPanel, hotPanel, risePanel);
    section.append(subgrid);

    if (pulse?.maintenanceSuggestions?.length) {
        const suggBox = el("div", undefined, "intel-subpanel intel-suggestions");
        suggBox.append(el("h3", "Preventive investigation suggestions (Unverified)"));
        for (const sug of pulse.maintenanceSuggestions) {
            const row = el("article", undefined, "intel-card intel-card-compact");
            row.append(
                el("div", undefined, "badges"),
                el("p", sug.suggestion),
            );
            row.firstChild.append(badge(humanizeToken(sug.sourceType)), badge("Unverified suggestion", "pill-advisory"));
            suggBox.append(row);
        }
        section.append(suggBox);
    }

    return section;
}

function renderSilentCrisisSection(silentCrisis, onJumpToTicket) {
    const alerts = silentCrisis?.alerts ?? [];
    const section = el("section", undefined, "intel-section");
    section.dataset.module = "silent-crisis";
    section.append(
        sectionHeader(
            "3. Silent Crisis Detector",
            "Identifies high-severity emergencies awaiting triage, stagnating tickets, and post-resolution repeat failures.",
            `${alerts.length} alert${alerts.length === 1 ? "" : "s"}`,
            alerts.some(a => a.riskLevel === "critical" || a.riskLevel === "high") ? "priority-high" : "",
        ),
    );

    if (!alerts.length) {
        section.append(emptyCard(
            "No neglected or stagnating crisis alerts",
            "All unresolved complaints are within expected response thresholds or lack overdue high-severity indicators.",
        ));
        return section;
    }

    const grid = el("div", undefined, "intel-cards");
    for (const alert of alerts) {
        const card = el("article", undefined, "intel-card");
        const top = el("div", undefined, "badges");
        top.append(
            ticketLinkButton(alert.ticketId, onJumpToTicket),
            badge(`Neglect score ${alert.neglectScore}/100 · ${humanizeToken(alert.riskLevel)}`,
                alert.riskLevel === "critical" || alert.riskLevel === "high" ? "priority-high" : "pill-waiting"),
            badge(statuses[alert.status] ?? alert.status, `pill-${alert.status}`),
            badge(categoryLabels[alert.category] ?? alert.category),
            badge("Unverified alert", "pill-advisory"),
        );

        const detail = el("ul", undefined, "intel-list");
        for (const reason of alert.reasons ?? []) detail.append(el("li", reason));

        const facts = el("dl", undefined, "recommendation");
        facts.append(
            el("dt", "Location"),
            el("dd", alert.location || "Not specified"),
            el("dt", "Age / Update gap"),
            el("dd", alert.ageHours !== null ? `${alert.ageHours}h old · ${alert.hoursSinceLastUpdate ?? alert.ageHours}h since update (${alert.updateCount ?? 0} updates)` : "Timestamp unavailable"),
            el("dt", "Attention needed"),
            el("dd", alert.recommendedAction),
        );

        card.append(top, detail, facts);
        appendTicketButtons(card, "Consolidated related tickets", alert.relatedTicketIds, onJumpToTicket);
        appendTicketButtons(card, "Prior resolved failures", alert.priorResolvedTicketIds, onJumpToTicket, "Historical");
        grid.append(card);
    }
    section.append(grid);
    return section;
}

function renderSmartResolutionSection(smartResolution, activeTicketIds, { onJumpToTicket, onLookupTicket }) {
    const byId = smartResolution?.byTicketId ?? {};
    const matchedHints = Object.values(byId).filter(item => item?.hasRecommendation);

    const section = el("section", undefined, "intel-section");
    section.dataset.module = "smart-resolution";
    section.append(
        sectionHeader(
            "4. Smart Resolution Intelligence",
            "Compares open complaints strictly against previously resolved tickets that carry documented handoffs or updates.",
            `${matchedHints.length} match${matchedHints.length === 1 ? "" : "es"}`,
            matchedHints.length ? "pill-assigned" : "",
        ),
    );

    // Optional on-demand inspector for any active ticket ID (privacy-safe: ID only, zero PII)
    if (Array.isArray(activeTicketIds) && activeTicketIds.length && onLookupTicket) {
        const pickerRow = el("div", undefined, "intel-lookup-row");
        const select = el("select");
        select.id = "intel-resolution-ticket";
        const blank = el("option", "Inspect open ticket ID against resolved history…");
        blank.value = "";
        select.append(blank);
        for (const id of activeTicketIds.slice(0, 60)) {
            const opt = el("option", id);
            opt.value = id;
            if (id === smartResolution?.targetTicketId) opt.selected = true;
            select.append(opt);
        }
        const inspectBtn = el("button", "Check resolved precedent");
        inspectBtn.type = "button";
        const liveResult = el("div", undefined, "intel-lookup-result");
        inspectBtn.addEventListener("click", () => {
            liveResult.replaceChildren();
            if (!select.value) {
                liveResult.append(el("p", "Select an active ticket ID first.", "muted"));
                return;
            }
            const res = onLookupTicket(select.value);
            if (!res?.hasRecommendation) {
                liveResult.append(emptyCard(`No precedent match for ${select.value}`, res?.reason || "No sufficiently similar resolved tickets found."));
            } else {
                liveResult.append(renderResolutionCard(res, onJumpToTicket));
            }
        });
        pickerRow.append(select, inspectBtn);
        section.append(pickerRow, liveResult);
    }

    if (!matchedHints.length) {
        section.append(emptyCard(
            "No historical resolution suggestions available yet",
            "Smart Resolution only learns from tickets marked Resolved with a documented team handoff or staff update. Once complaints are resolved, matching precedent appears here as advisory evidence.",
        ));
        return section;
    }

    const grid = el("div", undefined, "intel-cards");
    for (const hint of matchedHints) {
        grid.append(renderResolutionCard(hint, onJumpToTicket));
    }
    section.append(grid);
    return section;
}

function renderResolutionCard(hint, onJumpToTicket) {
    const rec = hint.inferredRecommendation ?? {};
    const card = el("article", undefined, "intel-card");
    const top = el("div", undefined, "badges");
    top.append(
        el("span", "For ticket:", "intel-field-label"),
        ticketLinkButton(hint.ticketId, onJumpToTicket),
        badge(`${hint.confidenceScore}/100 confidence (${hint.confidenceLevel})`, hint.confidenceLevel === "high" ? "pill-assigned" : "pill-waiting"),
        badge("Advisory only · Unverified", "pill-advisory"),
    );

    const facts = el("dl", undefined, "recommendation");
    facts.append(
        el("dt", "Suggested team"),
        el("dd", teams[rec.suggestedTeam] ?? (rec.suggestedTeam || "Verify manually")),
        el("dt", "Advisory pattern"),
        el("dd", rec.summary || hint.reason),
        el("dt", "Handoff basis"),
        el("dd", rec.candidateHandoffBasis || "Review cited historical tickets below before drafting handoff."),
    );
    card.append(top, facts);

    if (Array.isArray(hint.documentedEvidence) && hint.documentedEvidence.length) {
        const evWrap = el("div", undefined, "intel-evidence-list");
        evWrap.append(el("strong", "Supporting resolved evidence:"));
        for (const ev of hint.documentedEvidence) {
            const evItem = el("div", undefined, "intel-evidence-item");
            const head = el("div", undefined, "badges");
            head.append(
                ticketLinkButton(ev.ticketId, onJumpToTicket),
                badge(`${ev.similarityScore}/100 similarity`),
                badge(ev.postResolutionStable ? "Stable after resolution" : "Subsequent recurrence noted",
                    ev.postResolutionStable ? "pill-assigned" : "priority-high"),
            );
            evItem.append(head);
            if (ev.matchReasons?.length) evItem.append(el("p", `Matched: ${ev.matchReasons.join(" · ")}`, "row-meta"));
            if (ev.documentedHandoff) evItem.append(el("p", `Documented handoff: ${ev.documentedHandoff}`, "original"));
            if (ev.documentedUpdates?.length) evItem.append(el("p", `Documented update: ${ev.documentedUpdates.join(" | ")}`, "row-meta"));
            evWrap.append(evItem);
        }
        card.append(evWrap);
    }

    return card;
}

function renderIncidentIntelligenceSection(correlated, onJumpToTicket, onDraftNotice) {
    const incidents = correlated?.incidents ?? [];
    const section = el("section", undefined, "intel-section");
    section.dataset.module = "campus-intelligence";
    section.append(
        sectionHeader(
            "5. Campus Incident Intelligence",
            "Correlates findings across all upstream modules into deduplicated, prioritized incident briefs with uncertainty tracking.",
            `${incidents.length} incident${incidents.length === 1 ? "" : "s"}`,
            incidents.length ? "priority-high" : "",
        ),
    );

    if (!incidents.length) {
        section.append(emptyCard(
            "Insufficient corroborating evidence for consolidated incidents",
            correlated?.reason || "No incident crossed correlation or severity thresholds yet.",
        ));
        return section;
    }

    const grid = el("div", undefined, "intel-cards");
    for (const inc of incidents) {
        const card = el("article", undefined, "intel-card intel-card-featured");
        const top = el("div", undefined, "badges");
        top.append(
            badge(inc.incidentId),
            badge(`Priority ${inc.priorityScore}/100 (${inc.priorityLevel})`,
                inc.priorityLevel === "critical" || inc.priorityLevel === "high" ? "priority-high" : "pill-waiting"),
            badge(`Confidence ${inc.combinedConfidenceScore}/100 (${inc.combinedConfidenceLevel})`, "pill-assigned"),
            badge(categoryLabels[inc.category] ?? inc.category),
            badge("Unverified · Advisory only", "pill-advisory"),
        );

        card.append(top, el("h3", inc.title));

        const contribNames = Object.keys(inc.moduleConfidences ?? {}).map(humanizeToken);
        const facts = el("dl", undefined, "recommendation");
        facts.append(
            el("dt", "Affected locations"),
            el("dd", inc.distinctLocations?.length ? `${inc.distinctLocations.join(", ")}${inc.zones?.length ? ` (${inc.zones.join(", ")})` : ""}` : (inc.zones?.join(", ") || "Campus-wide / location unspecified")),
            el("dt", "Contributing modules"),
            el("dd", contribNames.length ? contribNames.join(", ") : "None"),
            el("dt", "Confidence note"),
            el("dd", inc.confidenceExplanation || "See breakdown"),
        );
        card.append(facts);

        if (inc.conflicts?.length) {
            const confBox = el("div", undefined, "intel-conflict");
            confBox.append(el("strong", "Cross-module uncertainty / conflict:"), el("ul", undefined, "intel-list"));
            for (const c of inc.conflicts) confBox.lastChild.append(el("li", c));
            card.append(confBox);
        }

        appendTicketButtons(card, `Active tickets (${inc.unresolvedCount} unresolved)`, inc.activeTicketIds, onJumpToTicket);
        appendTicketButtons(card, "Historical reference tickets", inc.historicalTicketIds, onJumpToTicket, "Excluded from active count");

        if (inc.evidenceTrail?.length) {
            const evBox = el("div", undefined, "intel-evidence-list");
            evBox.append(el("strong", "Evidence trail:"));
            for (const step of inc.evidenceTrail) {
                const row = el("div", undefined, "intel-evidence-item");
                const modHead = el("div", undefined, "badges");
                modHead.append(badge(humanizeToken(step.module)), badge(humanizeToken(step.signalType)));
                row.append(modHead, el("p", step.summary));
                appendTicketButtons(row, "Tickets", step.ticketIds, onJumpToTicket);
                evBox.append(row);
            }
            card.append(evBox);
        }

        if (inc.recommendations?.length) {
            const recBox = el("div", undefined, "intel-rec-list");
            recBox.append(el("strong", "Suggested staff actions (Advisory only):"));
            const ul = el("ul", undefined, "intel-list");
            for (const r of inc.recommendations) {
                ul.append(el("li", typeof r === "string" ? r : r.text));
            }
            recBox.append(ul);
            card.append(recBox);
        }

        const draftBtn = draftNoticeButton(inc, onDraftNotice);
        if (draftBtn) card.append(draftBtn);

        grid.append(card);
    }
    section.append(grid);
    return section;
}

/**
 * Safely render the complete five-module staff-only Campus Intelligence dashboard
 * into the target container using textContent DOM creation and privacy-safe data.
 */
export function renderIntelligenceDashboard(container, data, options = {}) {
    if (!container) return;
    const {
        isStaff = false,
        isLoading = false,
        errorMessage = "",
        onRefresh,
        onJumpToTicket,
        onLookupTicket,
        onDraftNotice,
    } = options;

    container.replaceChildren();
    if (!isStaff || data?.authorized === false) {
        return;
    }

    container.append(renderSummaryAndBanner(data, { onRefresh, isLoading, errorMessage }));

    if (!data) {
        if (!isLoading && !errorMessage) {
            container.append(emptyCard(
                "No intelligence snapshot loaded yet",
                "Click Refresh intelligence to run all five analysis modules on current requests.",
            ));
        }
        return;
    }

    const modules = data.modules ?? {};
    const activeTicketIds = modules.smartResolution?.availableOpenTicketIds
        ?? data.historicalSeparation?.activeTicketIds
        ?? [];

    container.append(
        renderRippleSection(modules.ripple ?? [], onJumpToTicket, onDraftNotice),
        renderPulseSection(modules.campusPulse, onJumpToTicket, onDraftNotice),
        renderSilentCrisisSection(modules.silentCrisis, onJumpToTicket),
        renderSmartResolutionSection(modules.smartResolution, activeTicketIds, { onJumpToTicket, onLookupTicket }),
        renderIncidentIntelligenceSection(data.correlatedIntelligence, onJumpToTicket, onDraftNotice),
    );
}

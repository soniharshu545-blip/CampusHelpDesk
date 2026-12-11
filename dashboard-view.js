import { formatDateShort, formatWhen } from "./storage-utils.js";
import { priorityFor } from "./rules.js";
import { statuses, teams } from "./store.js";
import { el } from "./view.js";

function sortByNewest(items, getIso) {
    return [...items].sort((a, b) => {
        const ams = Date.parse(getIso(a) ?? "") || 0;
        const bms = Date.parse(getIso(b) ?? "") || 0;
        return bms - ams;
    });
}

function makeKpiCard({ label, value, hint, tone = "", onClick }) {
    const card = onClick ? el("button", undefined, `dash-kpi${tone ? ` ${tone}` : ""}`) : el("article", undefined, `dash-kpi${tone ? ` ${tone}` : ""}`);
    if (onClick) {
        card.type = "button";
        card.addEventListener("click", onClick);
    }
    card.append(
        el("span", label, "dash-kpi-label"),
        el("strong", String(value), "dash-kpi-value"),
        ...(hint ? [el("span", hint, "dash-kpi-hint")] : []),
    );
    return card;
}

/**
 * Render the simple, real-data Campus Helpdesk Dashboard.
 * Never fabricates statistics; respects Student vs. Staff visibility boundaries.
 */
export function renderDashboardSection(container, {
    actor = null,
    isStaff = false,
    requests = [],
    seedError = false,
    storageError = "",
    workOrdersSummary = { total: 0, pending: 0, overdue: 0, completed: 0, items: [] },
    queueSummary = { date: "", upcomingCount: 0, items: [], desks: [] },
    notices = [],
    lostFoundData = { listings: [] },
    intelligenceSnapshot = null,
    onNavigate,
    onSelectTicket,
    onOpenIntake,
} = {}) {
    if (!container) return;
    container.replaceChildren();

    const today = queueSummary.date || new Date().toISOString().slice(0, 10);
    const totalComplaints = requests.length;
    const resolvedComplaints = requests.filter(r => r.review?.status === "resolved").length;
    const pendingComplaints = totalComplaints - resolvedComplaints;
    const criticalIssues = requests.filter(r => r.review?.priority === "high" && r.review?.status !== "resolved").length;
    const activeWorkOrders = workOrdersSummary?.pending ?? 0;
    const upcomingAppointments = queueSummary?.upcomingCount ?? 0;

    // Seed / Storage status alerts (honest disclosure, zero fake numbers)
    if (storageError) {
        const errBanner = el("div", undefined, "intel-banner intel-banner-error");
        errBanner.setAttribute("role", "alert");
        errBanner.append(el("strong", "Browser storage warning"), el("p", storageError));
        container.append(errBanner);
    }
    if (seedError && totalComplaints === 0) {
        const seedBanner = el("div", undefined, "intel-banner intel-banner-warn");
        seedBanner.setAttribute("role", "alert");
        seedBanner.append(
            el("strong", "Sample requests could not be loaded"),
            el("p", "Only locally saved browser requests are shown. Counts below reflect loaded local data only."),
        );
        container.append(seedBanner);
    }

    // 1. Six Core Summary Cards (100% real data)
    const kpiSection = el("section", undefined, "dash-section");
    kpiSection.dataset.section = "dashboard-kpis";
    kpiSection.setAttribute("aria-label", "Workspace summary metrics");

    const kpiGrid = el("div", undefined, "dash-kpis");
    kpiGrid.append(
        makeKpiCard({
            label: "Total Complaints",
            value: totalComplaints,
            hint: isStaff ? "All loaded campus requests" : "Your submitted requests",
            onClick: () => onNavigate?.("requests"),
        }),
        makeKpiCard({
            label: "Pending Complaints",
            value: pendingComplaints,
            hint: "New, assigned, active & waiting",
            tone: pendingComplaints > 0 ? "dash-kpi-warn" : "",
            onClick: () => onNavigate?.("requests", { status: "new" }),
        }),
        makeKpiCard({
            label: "Resolved Complaints",
            value: resolvedComplaints,
            hint: "Marked resolved by staff",
            tone: "dash-kpi-ok",
            onClick: () => onNavigate?.("requests", { status: "resolved" }),
        }),
        makeKpiCard({
            label: "Critical Issues",
            value: criticalIssues,
            hint: criticalIssues > 0 ? "Open high-priority issues" : "No open critical complaints",
            tone: criticalIssues > 0 ? "dash-kpi-critical" : "",
            onClick: () => onNavigate?.("requests", isStaff ? { priority: "high" } : {}),
        }),
        makeKpiCard({
            label: "Active Work Orders",
            value: activeWorkOrders,
            hint: workOrdersSummary?.overdue > 0 ? `${workOrdersSummary.overdue} overdue` : "Pending, assigned & active",
            tone: workOrdersSummary?.overdue > 0 ? "dash-kpi-critical" : "",
            onClick: () => onNavigate?.("workorders"),
        }),
        makeKpiCard({
            label: "Upcoming Appointments",
            value: upcomingAppointments,
            hint: `Queue schedule from ${formatDateShort(today)}`,
            onClick: () => onNavigate?.("queue"),
        }),
    );
    kpiSection.append(kpiGrid);
    container.append(kpiSection);

    // 2. Quick Actions Bar (Clean horizontal workflow shortcuts)
    const actionsSection = el("section", undefined, "intel-section");
    actionsSection.dataset.section = "dashboard-quick-actions";
    const actHead = el("div", undefined, "intel-section-head");
    const actLeft = el("div");
    actLeft.append(
        el("h2", "Quick Actions"),
        el("p", isStaff ? "Jump directly into service desk triage, field work orders, or campus operations." : "Submit a new complaint, inspect campus notices, or book a helpdesk slot.", "muted"),
    );
    actHead.append(actLeft);
    actionsSection.append(actHead);

    const actRow = el("div", undefined, "dash-actions");
    const primaryCta = el("button", isStaff ? "Log a message" : "Submit new request", "primary");
    primaryCta.type = "button";
    primaryCta.addEventListener("click", () => onOpenIntake?.());
    actRow.append(primaryCta);

    const shortcutDefs = isStaff
        ? [
            ["Review requests", () => onNavigate?.("requests")],
            ["Open Campus Map", () => onNavigate?.("map")],
            ["Campus Intelligence", () => onNavigate?.("intelligence")],
            ["Manage Work Orders", () => onNavigate?.("workorders")],
            ["Call Staff Queue", () => onNavigate?.("queue")],
            ["Post Campus Notice", () => onNavigate?.("notices")],
            ["Location QRs", () => onNavigate?.("qr")],
        ]
        : [
            ["Track my requests", () => onNavigate?.("requests")],
            ["Explore Campus Map", () => onNavigate?.("map")],
            ["View Notices", () => onNavigate?.("notices")],
            ["Book Staff Queue", () => onNavigate?.("queue")],
            ["Campus Voting", () => onNavigate?.("voting")],
            ["Lost & Found", () => onNavigate?.("lostfound")],
            ["Help Exchange", () => onNavigate?.("helpexchange")],
        ];
    for (const [label, handler] of shortcutDefs) {
        const btn = el("button", label);
        btn.type = "button";
        btn.addEventListener("click", handler);
        actRow.append(btn);
    }
    actionsSection.append(actRow);
    container.append(actionsSection);

    // 3. Lower 2-Column Responsive Grid: Recent Activity + Important Alerts
    const lowerGrid = el("div", undefined, "dash-columns");

    // --- Column A: Recent Activity ---
    const recentSec = el("section", undefined, "intel-section");
    recentSec.dataset.section = "dashboard-recent-activity";
    const recentHead = el("div", undefined, "intel-section-head");
    const recentLeft = el("div");
    recentLeft.append(
        el("h2", "Recent Activity"),
        el("p", isStaff ? "Latest campus submissions and maintenance progress." : "Your most recent complaints and scheduled appointments.", "muted"),
    );
    const viewAllBtn = el("button", "All requests");
    viewAllBtn.type = "button";
    viewAllBtn.addEventListener("click", () => onNavigate?.("requests"));
    recentHead.append(recentLeft, viewAllBtn);
    recentSec.append(recentHead);

    const activityItems = [];
    for (const req of sortByNewest(requests, r => r.receivedAt).slice(0, 5)) {
        const st = req.review?.status || "new";
        const latestUpdate = Array.isArray(req.review?.updates) && req.review.updates.length
            ? req.review.updates[req.review.updates.length - 1]
            : null;
        activityItems.push({
            sortMs: Date.parse(latestUpdate?.at || req.receivedAt || "") || 0,
            kind: "complaint",
            id: req.id,
            title: req.subject,
            status: st,
            statusLabel: statuses[st] ?? st,
            priority: isStaff ? req.review?.priority : "",
            meta: `${req.id}${req.location ? ` · ${req.location}` : ""}${req.review?.team ? ` · ${teams[req.review.team] ?? req.review.team}` : ""}`,
            whenText: formatWhen(latestUpdate?.at || req.receivedAt),
            actionLabel: "Open",
            onAction: () => onSelectTicket?.(req.id),
        });
    }
    for (const wo of sortByNewest(workOrdersSummary?.items ?? [], w => w.updatedAt || w.createdAt).slice(0, 3)) {
        activityItems.push({
            sortMs: Date.parse(wo.updatedAt || wo.createdAt || "") || 0,
            kind: "workorder",
            id: wo.id,
            title: `Work order: ${wo.title}`,
            status: wo.status === "completed" ? "resolved" : "active",
            statusLabel: wo.statusLabel || wo.status,
            priority: wo.priority,
            meta: `${wo.id} · Complaint ${wo.complaintId}`,
            whenText: formatWhen(wo.updatedAt || wo.createdAt),
            actionLabel: "Work Orders",
            onAction: () => onNavigate?.("workorders"),
        });
    }
    activityItems.sort((a, b) => b.sortMs - a.sortMs);
    const topActivity = activityItems.slice(0, 6);

    if (!topActivity.length) {
        const empty = el("div", undefined, "intel-empty");
        empty.append(
            el("strong", "No recent workspace activity"),
            el("p", isStaff ? "Submitted student complaints and work orders will appear here." : "Submit your first request using the button above to start tracking progress.", "muted"),
        );
        recentSec.append(empty);
    } else {
        const feed = el("div", undefined, "dash-list");
        for (const item of topActivity) {
            const row = el("article", undefined, "dash-list-item");
            const top = el("div", undefined, "dash-list-top");
            const badges = el("div", undefined, "badges");
            badges.append(el("span", item.statusLabel, `pill pill-${item.status}`));
            if (item.priority === "high") {
                badges.append(el("span", "High priority", "priority priority-high"));
            }
            const openBtn = el("button", item.actionLabel, "pill intel-ticket-link");
            openBtn.type = "button";
            openBtn.addEventListener("click", item.onAction);
            top.append(badges, openBtn);
            row.append(
                top,
                el("strong", item.title),
                el("p", `${item.meta} · ${item.whenText}`, "row-meta"),
            );
            feed.append(row);
        }
        recentSec.append(feed);
    }

    // --- Column B: Important Alerts ---
    const alertsSec = el("section", undefined, "intel-section");
    alertsSec.dataset.section = "dashboard-alerts";
    const alertsHead = el("div", undefined, "intel-section-head");
    const alertsLeft = el("div");
    alertsLeft.append(
        el("h2", "Important Alerts"),
        el("p", isStaff ? "High-priority queue items, overdue tasks, advisory patterns, and active notices." : "Urgent updates, active campus advisories, and upcoming queue items.", "muted"),
    );
    alertsHead.append(alertsLeft);
    alertsSec.append(alertsHead);

    const alerts = [];
    if (criticalIssues > 0) {
        const topCrit = requests.find(r => r.review?.priority === "high" && r.review?.status !== "resolved");
        alerts.push({
            tone: "intel-banner-error",
            badgeText: "Critical",
            badgeClass: "priority-high",
            title: `${criticalIssues} open high-priority ${criticalIssues === 1 ? "complaint requires" : "complaints require"} attention`,
            detail: topCrit ? `Latest: ${topCrit.id} — ${topCrit.subject}` : "Review open high-priority requests.",
            ctaLabel: "Inspect critical",
            onCta: () => {
                if (topCrit?.id && onSelectTicket) onSelectTicket(topCrit.id);
                else onNavigate?.("requests", isStaff ? { priority: "high" } : {});
            },
        });
    }
    if (isStaff) {
        const untriagedEmergency = requests.filter(r =>
            !r.review?.priority && r.review?.status !== "resolved" && priorityFor(`${r.subject}\n${r.text}`) === "high"
        );
        if (untriagedEmergency.length > 0) {
            const firstEm = untriagedEmergency[0];
            alerts.push({
                tone: "intel-banner-error",
                badgeText: "Triage Needed · Unverified",
                badgeClass: "priority-high",
                title: `${untriagedEmergency.length} untriaged ${untriagedEmergency.length === 1 ? "complaint shows" : "complaints show"} emergency indicators`,
                detail: `Latest untriaged: ${firstEm.id} — ${firstEm.subject}. Review and set priority manually.`,
                ctaLabel: `Review ${firstEm.id}`,
                onCta: () => onSelectTicket?.(firstEm.id),
            });
        }
    }
    if ((workOrdersSummary?.overdue ?? 0) > 0) {
        alerts.push({
            tone: "intel-banner-error",
            badgeText: "Overdue",
            badgeClass: "priority-high",
            title: `${workOrdersSummary.overdue} maintenance work ${workOrdersSummary.overdue === 1 ? "order is" : "orders are"} past deadline`,
            detail: "Open Work Orders to review checklists, team assignment, and completion proof.",
            ctaLabel: "View Work Orders",
            onCta: () => onNavigate?.("workorders"),
        });
    }
    if (isStaff && intelligenceSnapshot?.authorized) {
        const rippleCount = intelligenceSnapshot.modules?.ripple?.incidents?.length ?? 0;
        const crisisCount = intelligenceSnapshot.modules?.silentCrisis?.alerts?.length ?? 0;
        if (rippleCount > 0 || crisisCount > 0) {
            alerts.push({
                tone: "intel-banner-warn",
                badgeText: "Advisory · Unverified",
                badgeClass: "pill-advisory",
                title: `Campus Intelligence detected ${rippleCount} ripple cluster${rippleCount === 1 ? "" : "s"} and ${crisisCount} neglected-ticket alert${crisisCount === 1 ? "" : "s"}`,
                detail: "Advisory findings require staff review before action.",
                ctaLabel: "Open Intelligence",
                onCta: () => onNavigate?.("intelligence"),
            });
        }
    }
    if (isStaff) {
        const disputedLf = (lostFoundData?.listings ?? []).filter(l => l.status === "disputed" || (l.reportCount ?? 0) > 0).length;
        if (disputedLf > 0) {
            alerts.push({
                tone: "intel-banner-warn",
                badgeText: "Moderation",
                badgeClass: "pill-waiting",
                title: `${disputedLf} Lost & Found ${disputedLf === 1 ? "listing needs" : "listings need"} staff review`,
                detail: "Disputed claims or flagged listings are waiting in Lost & Found.",
                ctaLabel: "Review Lost & Found",
                onCta: () => onNavigate?.("lostfound"),
            });
        }
    }
    if (upcomingAppointments > 0) {
        const nextAppt = (queueSummary.items ?? []).find(a => ["waiting", "called", "in_service"].includes(a.status));
        alerts.push({
            tone: "intel-banner-advisory",
            badgeText: nextAppt?.status === "called" ? "Called" : "Queue",
            badgeClass: nextAppt?.status === "called" ? "pill-waiting" : "pill-active",
            title: isStaff
                ? `${upcomingAppointments} active queue appointment${upcomingAppointments === 1 ? "" : "s"} scheduled`
                : `You have ${upcomingAppointments} active queue appointment${upcomingAppointments === 1 ? "" : "s"}`,
            detail: nextAppt ? `Token ${nextAppt.token} · ${nextAppt.deskName} on ${formatDateShort(nextAppt.date)} at ${nextAppt.slotTime}` : "Check Smart Staff Queue for timing.",
            ctaLabel: "Open Staff Queue",
            onCta: () => onNavigate?.("queue"),
        });
    }
    for (const notice of notices.slice(0, 2)) {
        alerts.push({
            tone: "intel-banner-advisory",
            badgeText: notice.targetLabel || "Notice",
            badgeClass: "pill-assigned",
            title: notice.title,
            detail: `${notice.message} · Published ${formatWhen(notice.publishedAt)}`,
            ctaLabel: "All notices",
            onCta: () => onNavigate?.("notices"),
        });
    }

    if (!alerts.length) {
        const emptyAlerts = el("div", undefined, "intel-empty");
        emptyAlerts.append(
            el("strong", "No urgent alerts right now"),
            el("p", "Critical complaints, overdue work orders, queue calls, and campus notices will surface here automatically.", "muted"),
        );
        alertsSec.append(emptyAlerts);
    } else {
        const alertList = el("div", undefined, "dash-alerts");
        for (const a of alerts) {
            const box = el("article", undefined, `intel-banner ${a.tone}`);
            const top = el("div", undefined, "badges");
            top.append(el("span", a.badgeText, `pill ${a.badgeClass}`));
            box.append(top, el("strong", a.title), el("p", a.detail));
            if (a.onCta) {
                const act = el("div", undefined, "badges");
                const btn = el("button", a.ctaLabel);
                btn.type = "button";
                btn.addEventListener("click", a.onCta);
                act.append(btn);
                box.append(act);
            }
            alertList.append(box);
        }
        alertsSec.append(alertList);
    }

    lowerGrid.append(recentSec, alertsSec);
    container.append(lowerGrid);
}

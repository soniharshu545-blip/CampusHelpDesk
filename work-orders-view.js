import { BUILDING_REGISTRY, resolveTicketDestination } from "./campus-navigator.js";
import { teams } from "./store.js";
import { formatDateShort, formatWhen } from "./storage-utils.js";
import { WORKORDER_PRIORITIES, WORKORDER_STATUSES } from "./work-orders.js";
import { el, options } from "./view.js";

function labeled(labelText, control) {
    const lbl = el("label", labelText);
    lbl.append(control);
    return lbl;
}

/**
 * Render the Maintenance Work Orders workspace for Staff (full creation, assignment,
 * checklist, progress & proof attachment) and Students (own complaint progress only).
 */
export function renderWorkOrdersSection(container, {
    isStaff = false,
    data = { storageState: {}, workOrders: [], summary: { total: 0, pending: 0, overdue: 0, completed: 0 } },
    complaints = [],
    filter = "all",
    prefillComplaintId = "",
    onFilterChange,
    onCreateWorkOrder,
    onUpdateWorkOrder,
    onAddChecklist,
    onToggleChecklist,
    onAddProgress,
    onOpenMapLocation,
    onOpenComplaint,
    onRenderProofSlot,
} = {}) {
    if (!container) return;
    container.replaceChildren();

    const banner = el("div", undefined, "intel-banner intel-banner-advisory");
    banner.append(
        el("strong", isStaff ? "Campus Work Order System · Staff Operations" : "My Maintenance Work Orders · Read-Only Progress"),
        el("p", "Work orders track hands-on maintenance execution cleanly alongside original complaints. Completing a work order keeps its linked complaint intact until staff review and resolve it."),
    );
    container.append(banner);

    if (data.storageState?.error) {
        const errBanner = el("div", undefined, "intel-banner intel-banner-error");
        errBanner.setAttribute("role", "alert");
        errBanner.append(el("strong", "Work order storage warning"), el("p", data.storageState.error));
        container.append(errBanner);
    }

    // KPI strip
    const kpiRow = el("section", undefined, "intel-kpis");
    for (const [label, val, cls] of [
        ["Total work orders", data.summary?.total ?? 0, ""],
        ["Pending / active", data.summary?.pending ?? 0, ""],
        ["Overdue", data.summary?.overdue ?? 0, (data.summary?.overdue ?? 0) > 0 ? "kpi-alert" : ""],
        ["Completed", data.summary?.completed ?? 0, ""],
    ]) {
        const card = el("div", undefined, `intel-kpi${cls ? ` ${cls}` : ""}`);
        card.append(el("span", label, "intel-kpi-label"), el("strong", String(val), "intel-kpi-value"));
        kpiRow.append(card);
    }
    container.append(kpiRow);

    // Filter toolbar
    const filterBar = el("div", undefined, "notice-filters");
    const filterSel = el("select");
    filterSel.id = "wo-filter-select";
    options(filterSel, {
        all: "All work orders",
        pending: "Pending / active jobs",
        overdue: "Overdue only",
        completed: "Completed jobs",
    });
    filterSel.value = filter || "all";
    filterSel.addEventListener("change", () => onFilterChange?.(filterSel.value));
    filterBar.append(labeled("Show work orders", filterSel));
    container.append(filterBar);

    // Staff-only Create Work Order Composer
    if (isStaff) {
        const compSec = el("section", undefined, "intel-section");
        compSec.dataset.section = "wo-creator";
        compSec.append(el("h2", "Create work order from complaint"));

        const form = el("form", undefined, "notice-form");
        const cSel = el("select"); cSel.name = "complaintId"; cSel.required = true;
        const cMap = {};
        for (const c of complaints) {
            cMap[c.id] = `${c.id} · ${c.subject}`;
        }
        options(cSel, cMap, complaints.length ? "Select complaint..." : "No complaints loaded");
        if (prefillComplaintId && Object.hasOwn(cMap, prefillComplaintId)) cSel.value = prefillComplaintId;

        const titleIn = el("input"); titleIn.name = "title"; titleIn.maxLength = 140; titleIn.required = true;
        titleIn.placeholder = "e.g. Replace burnt breaker panel and inspect wiring";
        const descIn = el("textarea"); descIn.name = "description"; descIn.rows = 2; descIn.maxLength = 1500;
        descIn.placeholder = "Maintenance scope, safety instructions, and inspection details";

        const grid1 = el("div", undefined, "review-fields");
        const assigneeIn = el("input"); assigneeIn.name = "assignee"; assigneeIn.maxLength = 100;
        assigneeIn.placeholder = "e.g. R. Sharma (Electrical Technician)";
        const teamSel = el("select"); teamSel.name = "team";
        options(teamSel, teams);
        const prioSel = el("select"); prioSel.name = "priority";
        options(prioSel, WORKORDER_PRIORITIES);
        prioSel.value = "medium";
        const deadIn = el("input"); deadIn.type = "date"; deadIn.name = "deadline";
        grid1.append(
            labeled("Assigned technician / staff", assigneeIn),
            labeled("Maintenance team", teamSel),
            labeled("Priority", prioSel),
            labeled("Deadline", deadIn),
        );

        const locGrid = el("div", undefined, "locator-fields");
        const bldgSel = el("select"); bldgSel.name = "building";
        const bOpts = { "": "Select building..." };
        for (const b of BUILDING_REGISTRY) if (b.building !== "Campus Main Entrance") bOpts[b.building] = b.building;
        options(bOpts ? bldgSel : bldgSel, bOpts);
        const floorIn = el("input"); floorIn.name = "floor"; floorIn.maxLength = 60; floorIn.placeholder = "Floor (e.g. 2nd Floor)";
        const roomIn = el("input"); roomIn.name = "room"; roomIn.maxLength = 120; roomIn.placeholder = "Room / facility";
        const matIn = el("input"); matIn.name = "materials"; matIn.maxLength = 300; matIn.placeholder = "Materials (comma-separated, e.g. 32A MCB, insulation tape)";
        locGrid.append(
            labeled("Building", bldgSel),
            labeled("Floor", floorIn),
            labeled("Room", roomIn),
            labeled("Required materials / equipment", matIn),
        );

        const chkIn = el("textarea"); chkIn.name = "checklist"; chkIn.rows = 2;
        chkIn.placeholder = "Checklist items (one per line, e.g.\nTurn off main power\nInspect breaker & replace switchboard\nTest voltage load)";

        const prefillFromComplaint = cid => {
            const match = complaints.find(c => c.id === cid);
            if (!match) return;
            if (!titleIn.value) titleIn.value = `Repair: ${match.subject}`.slice(0, 140);
            const dest = resolveTicketDestination(match);
            if (dest.building && Object.hasOwn(bOpts, dest.building)) bldgSel.value = dest.building;
            if (dest.floor) floorIn.value = dest.floor;
            if (dest.room) roomIn.value = dest.room;
            if (match.review?.priority && Object.hasOwn(WORKORDER_PRIORITIES, match.review.priority)) prioSel.value = match.review.priority;
            if (match.review?.team && Object.hasOwn(teams, match.review.team)) teamSel.value = match.review.team;
        };
        if (cSel.value) prefillFromComplaint(cSel.value);
        cSel.addEventListener("change", () => prefillFromComplaint(cSel.value));

        const err = el("p", "", "error"); err.setAttribute("role", "alert");
        const submitBtn = el("button", "Create work order", "primary"); submitBtn.type = "submit";
        form.append(
            labeled("Linked complaint", cSel),
            labeled("Task title", titleIn),
            labeled("Task description", descIn),
            grid1,
            locGrid,
            labeled("Maintenance checklist (one step per line)", chkIn),
            err,
            submitBtn,
        );
        form.addEventListener("submit", ev => {
            ev.preventDefault();
            err.textContent = "";
            try {
                const match = complaints.find(c => c.id === cSel.value) ?? null;
                onCreateWorkOrder?.({
                    complaintId: cSel.value,
                    title: titleIn.value,
                    description: descIn.value,
                    assignee: assigneeIn.value,
                    team: teamSel.value,
                    priority: prioSel.value,
                    deadline: deadIn.value,
                    building: bldgSel.value,
                    floor: floorIn.value,
                    room: roomIn.value,
                    materials: matIn.value,
                    checklist: chkIn.value,
                }, match);
            } catch (error) {
                err.textContent = error?.message || "Could not create work order.";
            }
        });
        compSec.append(form);
        container.append(compSec);
    }

    // Work Order Cards List
    const listSec = el("section", undefined, "intel-section");
    listSec.dataset.section = "wo-list";
    listSec.append(el("h2", `Work orders (${data.workOrders.length})`));

    if (!data.workOrders.length) {
        const empty = el("div", undefined, "intel-empty");
        empty.append(
            el("strong", "No work orders match this filter"),
            el("p", isStaff ? "Create a work order from an existing complaint above." : "No maintenance work orders have been opened for your complaints yet.", "muted"),
        );
        listSec.append(empty);
        container.append(listSec);
        return;
    }

    const cards = el("div", undefined, "intel-cards");
    for (const wo of data.workOrders) {
        const card = el("article", undefined, `intel-card${wo.isOverdue ? " intel-card-featured" : ""}`);
        card.dataset.workOrderId = wo.id;

        const badges = el("div", undefined, "badges");
        const stCls = wo.status === "completed" ? "pill-resolved" : (wo.status === "on_hold" ? "pill-waiting" : "pill-active");
        badges.append(
            el("span", wo.id, "pill"),
            el("span", `Complaint: ${wo.complaintId}`, "pill"),
            el("span", wo.statusLabel, `pill ${stCls}`),
            el("span", `Priority: ${wo.priorityLabel}`, `priority priority-${wo.priority}`),
        );
        if (wo.isOverdue) badges.append(el("span", "Overdue", "pill priority-high"));
        if (wo.deadline) badges.append(el("span", `Due: ${formatDateShort(wo.deadline)}`, "pill"));

        const locStr = [wo.location?.building, wo.location?.floor, wo.location?.room].filter(Boolean).join(" · ");
        card.append(
            badges,
            el("h3", wo.title),
            ...(wo.description ? [el("p", wo.description)] : []),
            el("p", `Assigned: ${wo.assignee || "Unassigned"} (${teams[wo.team] ?? wo.team})${locStr ? ` · Location: ${locStr}` : ""}`, "row-meta"),
        );
        if (wo.status === "completed") {
            card.append(el("p", `Maintenance completed${wo.completedAt ? ` on ${formatWhen(wo.completedAt)}` : ""}. Linked complaint stays independent until staff review.`, "notice"));
        }
        if (wo.materials?.length) {
            card.append(el("p", `Materials / equipment: ${wo.materials.join(", ")}`, "row-meta"));
        }

        // Cross-navigation links (Campus Map + Original Complaint)
        const navBtns = el("div", undefined, "badges");
        const mapBtn = el("button", "Open location on Map", "locate-btn");
        mapBtn.type = "button";
        mapBtn.addEventListener("click", () => onOpenMapLocation?.(wo));
        navBtns.append(mapBtn);
        if (onOpenComplaint) {
            const cmpBtn = el("button", `View complaint ${wo.complaintId}`, "intel-ticket-link pill");
            cmpBtn.type = "button";
            cmpBtn.addEventListener("click", () => onOpenComplaint(wo.complaintId));
            navBtns.append(cmpBtn);
        }
        card.append(navBtns);

        const rowErr = el("p", "", "error"); rowErr.setAttribute("role", "alert");

        // Checklist section
        const chkSec = el("div", undefined, "map-subcard");
        chkSec.append(el("strong", `Maintenance checklist (${wo.checklistProgress.done}/${wo.checklistProgress.total} completed)`));
        if (wo.checklist.length) {
            const ul = el("div", undefined, "wo-checklist");
            for (const step of wo.checklist) {
                if (isStaff) {
                    const row = el("label", undefined, "notice-checkbox-label");
                    const box = el("input"); box.type = "checkbox"; box.checked = Boolean(step.done);
                    box.addEventListener("change", () => {
                        try { onToggleChecklist?.(wo.id, step.id, box.checked); } catch (e) { rowErr.textContent = e?.message || ""; }
                    });
                    row.append(box, el("span", step.text));
                    ul.append(row);
                } else {
                    ul.append(el("p", `${step.done ? "[Done]" : "[Pending]"} ${step.text}`, "row-meta"));
                }
            }
            chkSec.append(ul);
        } else {
            chkSec.append(el("p", "No checklist items recorded yet.", "muted"));
        }
        if (isStaff) {
            const addChkForm = el("form", undefined, "qr-manual-row");
            const stepIn = el("input"); stepIn.placeholder = "Add checklist step..."; stepIn.maxLength = 160;
            const addBtn = el("button", "Add step"); addBtn.type = "submit";
            addChkForm.append(stepIn, addBtn);
            addChkForm.addEventListener("submit", ev => {
                ev.preventDefault();
                rowErr.textContent = "";
                try { onAddChecklist?.(wo.id, stepIn.value); } catch (e) { rowErr.textContent = e?.message || ""; }
            });
            chkSec.append(addChkForm);
        }
        card.append(chkSec);

        // Staff status / progress update controls
        if (isStaff) {
            const stForm = el("form", undefined, "qr-manual-row");
            const stSel = el("select"); stSel.name = "status";
            options(stSel, WORKORDER_STATUSES);
            stSel.value = wo.status;
            const assIn = el("input"); assIn.name = "assignee"; assIn.value = wo.assignee; assIn.placeholder = "Assignee";
            const saveBtn = el("button", "Update status / assignee", "primary"); saveBtn.type = "submit";
            stForm.append(stSel, assIn, saveBtn);
            stForm.addEventListener("submit", ev => {
                ev.preventDefault();
                rowErr.textContent = "";
                try {
                    onUpdateWorkOrder?.(wo.id, { status: stSel.value, assignee: assIn.value });
                } catch (e) {
                    rowErr.textContent = e?.message || "";
                }
            });
            card.append(stForm);

            const progForm = el("form", undefined, "qr-manual-row");
            const progIn = el("input"); progIn.placeholder = "Post public progress update for maintenance work..."; progIn.maxLength = 600;
            const progBtn = el("button", "Post progress"); progBtn.type = "submit";
            progForm.append(progIn, progBtn);
            progForm.addEventListener("submit", ev => {
                ev.preventDefault();
                rowErr.textContent = "";
                try { onAddProgress?.(wo.id, progIn.value); } catch (e) { rowErr.textContent = e?.message || ""; }
            });
            card.append(progForm);
        }

        // Public progress timeline
        if (wo.updates?.length) {
            const updBox = el("div", undefined, "map-subcard");
            updBox.append(el("strong", "Work progress updates"));
            for (const upd of wo.updates) {
                const item = el("div", undefined, "update");
                item.append(el("p", `${upd.author} · ${formatWhen(upd.at)}`, "row-meta"), el("p", upd.text));
                updBox.append(item);
            }
            card.append(updBox);
        }

        // Feature 3: Before & After Proof slot (rendered cleanly when provided)
        if (onRenderProofSlot) {
            const proofWrap = el("div", undefined, "map-subcard");
            proofWrap.dataset.section = "wo-proof-slot";
            onRenderProofSlot(proofWrap, wo);
            card.append(proofWrap);
        }

        card.append(rowErr);
        cards.append(card);
    }
    listSec.append(cards);
    container.append(listSec);
}

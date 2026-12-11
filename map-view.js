import {
    FACILITY_DOMAINS, FACILITY_STATUS_STATES, MAP_GROUP_LABELS, SCHEMATIC_CANVAS,
} from "./campus-map.js";
import { BUILDING_REGISTRY } from "./campus-navigator.js";
import { el, options } from "./view.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const dateFormat = new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});

function formatWhen(iso) {
    if (!iso) return "Unavailable";
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? "Unavailable" : dateFormat.format(new Date(ms));
}

function svgEl(tag, attrs = {}, text = undefined) {
    const node = typeof document.createElementNS === "function"
        ? document.createElementNS(SVG_NS, tag)
        : el(tag);
    for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute?.(k, String(v));
    }
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function heatFill(loc) {
    if (!loc.dataAvailable) return "#8d968c";
    switch (loc.heatLevel) {
        case "critical": return "#9c2f1f";
        case "active": return "#c26d24";
        case "resolved": return "#3b6e52";
        default: return "#4f6458";
    }
}

function statusPillTone(status) {
    switch (status) {
        case "operational": return "pill-active";
        case "degraded": return "pill-waiting";
        case "maintenance": return "pill-waiting";
        case "outage": return "priority-high";
        default: return "";
    }
}

function shortMarkerLabel(label) {
    return label
        .replace(/^Neelkanth Hostel Room\s+/i, "NK-")
        .replace(/^Classroom\s+/i, "")
        .replace(/^Chemistry Lab\s+/i, "Chem ")
        .replace(/^Electronics Lab\s+/i, "Elec ")
        .replace(/^Library Reading Hall$/i, "Reading Hall")
        .replace(/^Seminar Room\s+/i, "Sem ");
}

/**
 * Filter map locations cleanly by search query, group, and activity/intelligence layer.
 */
export function filterMapLocations(locations, { query = "", group = "all", layer = "all", isStaff = false } = {}) {
    const q = String(query ?? "").trim().toLowerCase();
    return locations.filter(loc => {
        if (group !== "all" && loc.type !== group) return false;
        if (layer === "issues") {
            const hasActivity = loc.dataAvailable && ((loc.counts?.pending ?? 0) + (loc.counts?.active ?? 0) + (loc.counts?.critical ?? 0) > 0);
            if (!hasActivity) return false;
        } else if (layer === "outages") {
            if (!["outage", "degraded"].includes(loc.confirmedFacilityState)) return false;
        } else if (layer === "intelligence" && isStaff) {
            if (!loc.intelligenceSignals?.length) return false;
        }
        if (!q) return true;
        return [loc.code, loc.label, loc.building, loc.groupLabel].join(" ").toLowerCase().includes(q);
    });
}

function renderSvgMap(model, visibleLocations, selectedCode, { isStaff, activeRoute, activeDestination, onSelectLocation }) {
    const svg = svgEl("svg", {
        class: "campus-map-svg",
        viewBox: model.schematic.viewBox,
        role: "img",
        "aria-label": "Editable schematic Campus Helpdesk map",
    });

    svg.append(svgEl("rect", {
        class: "map-svg-bg",
        x: 0, y: 0, width: SCHEMATIC_CANVAS.width, height: SCHEMATIC_CANVAS.height,
        rx: 6, fill: "#fbfaf3", stroke: "#d9dbce", "stroke-width": 2,
    }));

    svg.append(svgEl("text", {
        class: "map-svg-note",
        x: SCHEMATIC_CANVAS.width - 18, y: 24, "text-anchor": "end",
        fill: "#647063", "font-size": "11", "font-weight": "600",
    }, "EDITABLE SCHEMATIC LAYOUT — NOT SURVEYED GEOGRAPHY"));

    // Draw zone blocks
    for (const z of model.zones) {
        svg.append(svgEl("rect", {
            class: "map-zone-rect",
            x: z.x, y: z.y, width: z.w, height: z.h, rx: 6,
            fill: z.fill, stroke: "#c4cab9", "stroke-width": 1.5, "stroke-dasharray": "5 3",
        }));
        svg.append(svgEl("text", {
            class: "map-zone-label",
            x: z.x + 12, y: z.y + 22, fill: "#263f34", "font-size": "13", "font-weight": "700",
        }, z.label));
    }

    // Draw Take Me There route polyline along configured campus nodes
    if (activeRoute?.pathPoints?.length >= 2) {
        const ptsAttr = activeRoute.pathPoints.map(p => `${p.x},${p.y}`).join(" ");
        svg.append(svgEl("polyline", {
            class: "map-route-line",
            points: ptsAttr,
            fill: "none",
            stroke: activeRoute.verifiedRoute ? "#1f6a45" : "#b95b3c",
            "stroke-width": 4,
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            "stroke-dasharray": activeRoute.verifiedRoute ? "none" : "8 5",
        }));

        const startPt = activeRoute.pathPoints[0];
        const endPt = activeRoute.pathPoints[activeRoute.pathPoints.length - 1];
        svg.append(svgEl("circle", { cx: startPt.x, cy: startPt.y, r: 9, fill: "#1f6a45", stroke: "#fff", "stroke-width": 2 }));
        svg.append(svgEl("text", { x: startPt.x, y: startPt.y + 4, "text-anchor": "middle", fill: "#fff", "font-size": "10", "font-weight": "700" }, "A"));
        svg.append(svgEl("circle", { cx: endPt.x, cy: endPt.y, r: 19, fill: "none", stroke: "#9c2f1f", "stroke-width": 3 }));
    }

    const visibleSet = new Set(visibleLocations.map(l => l.code));

    for (const loc of model.locations) {
        const shown = visibleSet.has(loc.code);
        const isSelected = loc.code === selectedCode;
        const isRouteDest = activeDestination?.locationCode === loc.code
            || (!activeDestination?.locationCode && activeDestination?.building && loc.building === activeDestination.building);
        const { x, y } = loc.coords;

        const g = svgEl("g", {
            class: `map-marker${isSelected ? " map-marker-selected" : ""}${shown ? "" : " map-marker-dim"}`,
            transform: `translate(${x}, ${y})`,
            role: "button",
            tabindex: shown ? "0" : "-1",
            "aria-pressed": String(isSelected),
            "aria-label": `${loc.label} (${loc.code})`,
            "data-location-code": loc.code,
        });

        if (isStaff && loc.intelligenceSignals.length > 0 && shown) {
            g.append(svgEl("circle", {
                r: 24, fill: "none", stroke: "#b95b3c", "stroke-width": 2.5, "stroke-dasharray": "4 3",
            }));
        }

        if (isSelected || isRouteDest) {
            g.append(svgEl("circle", {
                r: 23, fill: "#f1cd99", opacity: "0.38",
            }));
            g.append(svgEl("circle", {
                r: 21, fill: "none", stroke: isRouteDest ? "#9c2f1f" : "#263f34", "stroke-width": 3.5,
            }));
        }

        g.append(svgEl("circle", {
            r: 15,
            fill: heatFill(loc),
            stroke: "#ffffff",
            "stroke-width": 2.5,
            opacity: shown ? "1" : "0.28",
        }));

        const openCount = loc.dataAvailable ? ((loc.counts?.pending ?? 0) + (loc.counts?.active ?? 0)) : "?";
        g.append(svgEl("text", {
            y: 4, "text-anchor": "middle", fill: "#ffffff", "font-size": "11", "font-weight": "700",
        }, String(openCount)));

        if (loc.confirmedFacilityState !== "unconfirmed") {
            const dotColor = loc.confirmedFacilityState === "outage"
                ? "#9c2f1f"
                : (loc.confirmedFacilityState === "degraded" ? "#b4742a" : "#1f6a45");
            g.append(svgEl("circle", { cx: 12, cy: -12, r: 5.5, fill: dotColor, stroke: "#fff", "stroke-width": 1.5 }));
        }

        g.append(svgEl("text", {
            class: "map-marker-label",
            y: 30, "text-anchor": "middle", fill: "#212820", "font-size": "11.5", "font-weight": isSelected ? "700" : "600",
            opacity: shown ? "1" : "0.35",
        }, shortMarkerLabel(loc.label)));

        if (shown) {
            g.addEventListener("click", () => onSelectLocation?.(loc.code));
            g.addEventListener("keydown", ev => {
                if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelectLocation?.(loc.code);
                }
            });
        }

        svg.append(g);
    }

    return svg;
}

function renderIndoorFloorSection(panel, building, floorSchema, activeFloor, activeDestination, {
    isStaff, editMode, onSelectFloor, onAddFloorNode,
}) {
    const sec = el("section", undefined, "map-subcard");
    sec.dataset.section = "map-indoor";
    const head = el("div", undefined, "badges");
    head.append(
        el("h3", `Indoor floor map — ${building}`),
        el("span", floorSchema?.verified ? "Staff-configured" : "Conceptual schematic fallback", "pill pill-advisory"),
    );
    sec.append(head);

    if (!floorSchema || !floorSchema.floors?.length) {
        sec.append(el("p", `No indoor floor schematic is configured for ${building} yet.`, "muted"));
        panel.append(sec);
        return;
    }

    const chosenFloor = floorSchema.floors.includes(activeFloor) ? activeFloor : floorSchema.floors[0];
    const floorTabs = el("div", undefined, "badges");
    for (const fl of floorSchema.floors) {
        const btn = el("button", fl, fl === chosenFloor ? "pill map-floor-chip map-chip-selected" : "pill map-floor-chip");
        btn.type = "button";
        btn.dataset.floor = fl;
        btn.addEventListener("click", () => onSelectFloor?.(fl));
        floorTabs.append(btn);
    }
    sec.append(floorTabs);

    const floorNodes = (floorSchema.nodes ?? []).filter(n => n.floor === chosenFloor);
    const svg = svgEl("svg", {
        class: "indoor-map-svg",
        viewBox: "0 0 420 200",
        role: "img",
        "aria-label": `${building} ${chosenFloor} indoor schematic`,
    });
    svg.append(svgEl("rect", { class: "indoor-svg-bg", x: 8, y: 8, width: 404, height: 184, rx: 5, fill: "#faf8f1", stroke: "#c4cab9", "stroke-width": 1.5 }));
    svg.append(svgEl("rect", { class: "indoor-corridor", x: 24, y: 98, width: 372, height: 22, rx: 3, fill: "#e6ebe1", stroke: "#cad2c3", "stroke-width": 1 }));
    svg.append(svgEl("text", { class: "indoor-corridor-label", x: 30, y: 113, fill: "#515b50", "font-size": "10", "font-weight": "600" }, `${chosenFloor} — Conceptual corridor passage`));

    for (const node of floorNodes) {
        const isDest = activeDestination && (
            (activeDestination.locationCode && node.code === activeDestination.locationCode)
            || (activeDestination.room && node.label.toLowerCase() === activeDestination.room.toLowerCase())
        );
        const fill = isDest
            ? "#9c2f1f"
            : (node.type === "entrance" ? "#1f6a45" : (node.type === "stairs" || node.type === "lift" ? "#2b5b84" : "#263f34"));
        const ng = svgEl("g", { class: "indoor-node", transform: `translate(${node.x}, ${node.y})` });
        if (isDest) ng.append(svgEl("circle", { r: 16, fill: "none", stroke: "#9c2f1f", "stroke-width": 2.5 }));
        ng.append(svgEl("circle", { r: 10, fill, stroke: "#fff", "stroke-width": 1.5 }));
        ng.append(svgEl("text", { class: "indoor-node-label", y: 20, "text-anchor": "middle", fill: "#212820", "font-size": "10", "font-weight": isDest ? "700" : "600" }, node.label));
        svg.append(ng);
    }
    sec.append(svg);

    if (floorNodes.length) {
        const list = el("ul", undefined, "intel-list");
        for (const n of floorNodes) {
            list.append(el("li", `${n.label} [${n.type}]${n.landmark ? ` — ${n.landmark}` : ""}`));
        }
        sec.append(list);
    }

    if (isStaff && editMode && onAddFloorNode) {
        const form = el("form", undefined, "map-facility-form");
        const floorIn = el("input"); floorIn.name = "floor"; floorIn.value = chosenFloor; floorIn.placeholder = "Floor (e.g. 2nd Floor)"; floorIn.required = true;
        const labelIn = el("input"); labelIn.name = "label"; labelIn.placeholder = "Room / Stairs / Lift / Entrance name"; labelIn.required = true;
        const typeSel = el("select"); typeSel.name = "type";
        options(typeSel, { room: "Room", lab: "Laboratory", facility: "Facility", entrance: "Entrance / Exit", stairs: "Stairs", lift: "Lift", corridor: "Corridor / Landmark" });
        const landIn = el("input"); landIn.name = "landmark"; landIn.placeholder = "Landmark note (e.g. Near Electrical Panel)";
        const err = el("p", "", "error"); err.setAttribute("role", "alert");
        const addBtn = el("button", "Add floor marker"); addBtn.type = "submit";
        form.append(floorIn, labelIn, typeSel, landIn, err, addBtn);
        form.addEventListener("submit", ev => {
            ev.preventDefault();
            err.textContent = "";
            try {
                onAddFloorNode({ building, floor: floorIn.value, label: labelIn.value, type: typeSel.value, landmark: landIn.value });
            } catch (error) {
                err.textContent = error?.message || "Could not add floor marker.";
            }
        });
        sec.append(form);
    }

    panel.append(sec);
}

function renderTakeMeThereSection(panel, {
    activeDestination, startingPoint, startingPoints, activeRoute, buildings, isStaff, editMode,
    onChangeStart, onTriggerTakeMeThere, onAddPathway,
}) {
    const navSec = el("section", undefined, "map-subcard");
    navSec.dataset.section = "map-navigation";
    const head = el("div", undefined, "badges");
    head.append(
        el("h3", "Take Me There Navigation"),
        el("span", activeRoute?.verifiedRoute ? "Verified route" : "Schematic / Partial",
            activeRoute?.verifiedRoute ? "pill pill-active" : "pill pill-advisory"),
    );
    navSec.append(head);

    const startSel = el("select");
    startSel.id = "map-start-point";
    startSel.setAttribute("aria-label", "Navigation starting point");
    for (const sp of startingPoints ?? []) {
        const opt = el("option", sp.label);
        opt.value = sp.key;
        startSel.append(opt);
    }
    startSel.value = startingPoint || "Campus Main Entrance";
    startSel.addEventListener("change", () => onChangeStart?.(startSel.value));

    const controls = el("div", undefined, "badges");
    const goBtn = el("button", "Take Me There", "primary");
    goBtn.type = "button";
    goBtn.id = "map-take-me-btn";
    goBtn.addEventListener("click", () => onTriggerTakeMeThere?.(startSel.value));
    controls.append(goBtn);

    const lblStart = el("label", "Starting point (entrance, QR scan, or building)");
    lblStart.append(startSel);
    navSec.append(lblStart, controls);

    if (activeRoute) {
        if (activeRoute.incompleteReason) {
            const warn = el("div", undefined, "intel-banner intel-banner-warn");
            warn.append(el("strong", "Incomplete / Unverified Route Notice"), el("p", activeRoute.incompleteReason));
            navSec.append(warn);
        }
        const stepsList = el("ol", undefined, "intel-list");
        for (const step of activeRoute.steps ?? []) {
            stepsList.append(el("li", step));
        }
        navSec.append(stepsList);
    } else if (activeDestination) {
        navSec.append(el("p", "Choose a starting point and click Take Me There to view configured campus steps.", "row-meta"));
    }

    if (isStaff && editMode && onAddPathway) {
        const pathForm = el("form", undefined, "map-facility-form");
        const fromSel = el("select"); fromSel.name = "from";
        const toSel = el("select"); toSel.name = "to";
        const bNames = Object.fromEntries((buildings ?? []).map(b => [b.building, b.building]));
        options(fromSel, { "Campus Main Entrance": "Campus Main Entrance", "Academic Quad": "Academic Quad", "Hostel Zone": "Hostel Zone", "Admin Plaza": "Admin Plaza", ...bNames });
        options(toSel, { "Campus Main Entrance": "Campus Main Entrance", ...bNames });
        const noteIn = el("input"); noteIn.name = "note"; noteIn.placeholder = "Pathway description (no guessed times/distances)";
        const err = el("p", "", "error"); err.setAttribute("role", "alert");
        const addBtn = el("button", "Configure campus pathway"); addBtn.type = "submit";
        pathForm.append(fromSel, toSel, noteIn, err, addBtn);
        pathForm.addEventListener("submit", ev => {
            ev.preventDefault();
            err.textContent = "";
            try {
                onAddPathway({ from: fromSel.value, to: toSel.value, note: noteIn.value });
            } catch (error) {
                err.textContent = error?.message || "Could not add pathway.";
            }
        });
        navSec.append(pathForm);
    }

    panel.append(navSec);
}

function renderLocationDetails(panel, loc, model, {
    isStaff, editMode, activeProblemTicket, activeDestination, activeFloor, floorSchema,
    startingPoint, startingPoints, activeRoute, groupedComplaints = [],
    onReportFromMap, onSaveCoords, onSaveFacilityStatus, onJumpToTicket, onOpenIntelligence, onOpenNotices, onDraftNoticeForLocation,
    onSelectFloor, onAddFloorNode, onAddPathway, onChangeStart, onTriggerTakeMeThere, onReturnToTicket, onLocateComplaintItem,
}) {
    panel.replaceChildren();

    if (activeProblemTicket) {
        const pBanner = el("section", undefined, "intel-banner intel-banner-warn");
        pBanner.dataset.section = "map-active-problem";
        const destStateText = activeDestination?.verifiedLocation
            ? (activeDestination.roomPinned ? "Matched building & floor slot" : "Matched registered building (room geometry unverified)")
            : "Unverified / manual location (closest building or unmapped)";
        pBanner.append(
            el("strong", `Locating ${activeProblemTicket.id} · ${activeProblemTicket.review?.category || "General"}`),
            el("p", `${activeDestination?.displayText || "No location specified"} — ${destStateText}`),
            el("p", activeProblemTicket.subject, "row-meta"),
        );
        const pBtns = el("div", undefined, "badges");
        if (onReturnToTicket) {
            const retBtn = el("button", `Return to ${activeProblemTicket.id}`);
            retBtn.type = "button";
            retBtn.id = "map-return-ticket";
            retBtn.addEventListener("click", () => onReturnToTicket(activeProblemTicket.id));
            pBtns.append(retBtn);
        }
        pBanner.append(pBtns);
        panel.append(pBanner);
    }

    if (!loc && !activeDestination?.building) {
        const empty = el("div", undefined, "intel-empty");
        empty.append(
            el("strong", "Select a campus location marker"),
            el("p", "Click any building, hostel, lab, library, or facility marker on the schematic map (or list below) to inspect facility status, floor plan, notices, or file a report there.", "muted"),
        );
        panel.append(empty);
        if (activeProblemTicket) {
            renderTakeMeThereSection(panel, {
                activeDestination, startingPoint, startingPoints, activeRoute, buildings: BUILDING_REGISTRY,
                isStaff, editMode, onChangeStart, onTriggerTakeMeThere, onAddPathway,
            });
        }
        return;
    }

    const head = el("header", undefined, "map-detail-head");
    const badges = el("div", undefined, "badges");
    if (loc) {
        badges.append(
            el("span", loc.groupLabel, "pill pill-assigned"),
            el("span", loc.code, "pill"),
            el("span", loc.building, "pill"),
        );
        if (isStaff && loc.counts?.recurring) {
            badges.append(el("span", "Recurring complaint hotspot", "pill priority-high"));
        }
        head.append(
            badges,
            el("h2", loc.label),
            el("p", `Schematic coordinate: (${loc.coords.x}, ${loc.coords.y})${loc.coords.edited ? " · Custom staff position" : " · Default schematic"}`, "row-meta"),
        );
    } else {
        badges.append(el("span", activeDestination.areaLabel || "Campus Building", "pill pill-assigned"));
        head.append(badges, el("h2", activeDestination.building));
    }
    panel.append(head);

    if (loc) {
        const ctaRow = el("div", undefined, "badges");
        const reportBtn = el("button", `Report complaint at ${loc.label}`, "primary");
        reportBtn.type = "button";
        reportBtn.id = "map-report-btn";
        reportBtn.addEventListener("click", () => onReportFromMap?.(loc));
        ctaRow.append(reportBtn);
        panel.append(ctaRow);
    }

    // Take Me There Navigation (Staff + QR-initiated navigation)
    renderTakeMeThereSection(panel, {
        activeDestination: activeDestination || (loc ? { building: loc.building, room: loc.label, locationCode: loc.code, displayText: loc.label } : null),
        startingPoint, startingPoints, activeRoute, buildings: BUILDING_REGISTRY,
        isStaff, editMode, onChangeStart, onTriggerTakeMeThere, onAddPathway,
    });

    // Indoor Floor Schematic & Navigator
    const bldgName = loc?.building || activeDestination?.building;
    if (bldgName) {
        renderIndoorFloorSection(panel, bldgName, floorSchema, activeFloor, activeDestination, {
            isStaff, editMode, onSelectFloor, onAddFloorNode,
        });
    }

    // Staff-only Grouped Complaints at Location (privacy-safe: never exposes student names/IDs/internal notes)
    if (isStaff && groupedComplaints.length) {
        const grpSec = el("section", undefined, "map-subcard");
        grpSec.dataset.section = "map-grouped-complaints";
        grpSec.append(el("h3", `Complaints mapped here (${groupedComplaints.length})`));
        for (const item of groupedComplaints) {
            const card = el("div", undefined, "update");
            const metaBadges = el("div", undefined, "badges");
            metaBadges.append(
                el("span", item.id, "pill"),
                el("span", item.status, `pill pill-${item.status}`),
                ...(item.priority ? [el("span", item.priority, `priority priority-${item.priority}`)] : []),
            );
            const locDesc = [item.floor, item.room, item.landmark].filter(Boolean).join(" · ");
            card.append(metaBadges, el("strong", item.subject), ...(locDesc ? [el("p", locDesc, "row-meta")] : []));
            const act = el("div", undefined, "badges");
            const navBtn = el("button", "Locate Problem", "locate-btn");
            navBtn.type = "button";
            navBtn.addEventListener("click", () => onLocateComplaintItem?.(item.id));
            const openBtn = el("button", "Open ticket", "pill");
            openBtn.type = "button";
            openBtn.addEventListener("click", () => onJumpToTicket?.(item.id));
            act.append(navBtn, openBtn);
            card.append(act);
            grpSec.append(card);
        }
        panel.append(grpSec);
    }

    if (!loc) return;

    // Staff-only Editable Schematic Layout controls
    if (isStaff && editMode) {
        const posBox = el("section", undefined, "map-edit-box");
        posBox.append(el("h3", "Adjust schematic marker position (Staff only)"));
        const form = el("form", undefined, "map-coord-form");
        const xInput = el("input"); xInput.type = "number"; xInput.name = "x"; xInput.min = 40; xInput.max = 920; xInput.value = String(loc.coords.x);
        const yInput = el("input"); yInput.type = "number"; yInput.name = "y"; yInput.min = 45; yInput.max = 520; yInput.value = String(loc.coords.y);
        const lx = el("label", "X (40–920)"); lx.append(xInput);
        const ly = el("label", "Y (45–520)"); ly.append(yInput);
        const err = el("p", "", "error"); err.setAttribute("role", "alert");
        const savePosBtn = el("button", "Save position", "primary"); savePosBtn.type = "submit";
        form.append(lx, ly, savePosBtn, err);
        form.addEventListener("submit", ev => {
            ev.preventDefault();
            err.textContent = "";
            try {
                onSaveCoords?.(loc.code, { x: Number(xInput.value), y: Number(yInput.value) });
            } catch (error) {
                err.textContent = error?.message || "Could not save position.";
            }
        });
        posBox.append(form);
        panel.append(posBox);
    }

    // Complaint Heatmap Aggregation Block
    const heatSec = el("section", undefined, "map-subcard");
    heatSec.dataset.section = "map-heatmap";
    heatSec.append(el("h3", isStaff ? "Complaint activity heatmap (Local queue)" : "Public location overview"));
    if (!loc.dataAvailable || !loc.counts) {
        heatSec.append(el("p", "Complaint activity data is currently unavailable in this browser session (missing or unloaded data is never shown as zero).", "muted"));
    } else if (isStaff) {
        const kpiGrid = el("div", undefined, "map-heat-counts");
        for (const [lbl, val, cls] of [
            ["Pending", loc.counts.pending, loc.counts.pending > 0 ? "pill-waiting" : ""],
            ["Active", loc.counts.active, loc.counts.active > 0 ? "pill-assigned" : ""],
            ["Critical", loc.counts.critical, loc.counts.critical > 0 ? "priority-high" : ""],
            ["Resolved", loc.counts.resolved, "pill-resolved"],
        ]) {
            kpiGrid.append(el("span", `${lbl}: ${val}`, cls ? `pill ${cls}` : "pill"));
        }
        heatSec.append(
            kpiGrid,
            el("p", `Aggregated from local browser complaints only (${loc.counts.total} mapped here). Zero student names or confidential notes exposed.`, "row-meta"),
        );
    } else {
        const publicOpen = loc.counts.pending + loc.counts.active;
        heatSec.append(
            el("p", publicOpen > 0
                ? `${publicOpen} non-confidential local report(s) currently open in this browser queue.`
                : "No public non-confidential complaints logged at this location in this browser."),
            el("p", "Personal, medical, and account complaints are withheld from public location summaries for student privacy.", "row-meta"),
        );
    }
    panel.append(heatSec);

    // Facility Statuses (Staff-confirmed ONLY + last-updated timestamps)
    const facSec = el("section", undefined, "map-subcard");
    facSec.dataset.section = "map-facility-status";
    facSec.append(el("h3", "Staff-confirmed facility status"));
    const facList = el("div", undefined, "map-facility-list");
    for (const [domainKey, domainLabel] of Object.entries(FACILITY_DOMAINS)) {
        const entry = loc.facilityStatuses[domainKey];
        const row = el("div", undefined, "map-facility-row");
        const label = el("strong", domainLabel);
        if (entry) {
            const stPill = el("span", `${FACILITY_STATUS_STATES[entry.status]} (Verified)`, `pill ${statusPillTone(entry.status)}`);
            const metaText = `Confirmed by helpdesk staff · Updated ${formatWhen(entry.updatedAt)}` + (entry.note ? ` · ${entry.note}` : "");
            row.append(label, stPill, el("span", metaText, "row-meta"));
        } else {
            row.append(label, el("span", "Unconfirmed — no staff status recorded", "row-meta"));
        }
        facList.append(row);
    }
    facSec.append(facList);

    if (isStaff) {
        const facForm = el("form", undefined, "map-facility-form");
        const domSel = el("select"); domSel.name = "domain";
        options(domSel, FACILITY_DOMAINS);
        const stSel = el("select"); stSel.name = "status";
        options(stSel, FACILITY_STATUS_STATES);
        const noteIn = el("input"); noteIn.name = "note"; noteIn.maxLength = 180; noteIn.placeholder = "Optional verified note (e.g. AP-2F checked)";
        const err = el("p", "", "error"); err.setAttribute("role", "alert");
        const saveBtn = el("button", "Confirm facility status"); saveBtn.type = "submit";
        facForm.append(domSel, stSel, noteIn, err, saveBtn);
        facForm.addEventListener("submit", ev => {
            ev.preventDefault();
            err.textContent = "";
            try {
                onSaveFacilityStatus?.(loc.code, domSel.value, { status: stSel.value, note: noteIn.value });
            } catch (error) {
                err.textContent = error?.message || "Could not save facility status.";
            }
        });
        facSec.append(facForm);
    }
    panel.append(facSec);

    // Staff-only Intelligence Findings (Unverified patterns clearly separated from verified status)
    if (isStaff) {
        const intelSec = el("section", undefined, "map-subcard");
        intelSec.dataset.section = "map-intelligence";
        const iHead = el("div", undefined, "badges");
        iHead.append(el("h3", "Detected intelligence patterns"), el("span", "Unverified · Advisory only", "pill pill-advisory"));
        intelSec.append(iHead);

        if (!loc.intelligenceSignals.length) {
            intelSec.append(el("p", "No Ripple, Campus Pulse, Silent Crisis, Smart Resolution, or Incident Correlation patterns currently flag this location.", "muted"));
        } else {
            for (const sig of loc.intelligenceSignals) {
                const sigCard = el("article", undefined, "intel-card intel-card-compact");
                const sigBadges = el("div", undefined, "badges");
                sigBadges.append(
                    el("span", sig.module, "pill"),
                    el("span", "Unverified pattern", "pill pill-advisory"),
                );
                if (sig.ticketId && onJumpToTicket) {
                    const tBtn = el("button", sig.ticketId, "pill intel-ticket-link");
                    tBtn.type = "button";
                    tBtn.addEventListener("click", () => onJumpToTicket(sig.ticketId));
                    sigBadges.append(tBtn);
                }
                sigCard.append(sigBadges, el("strong", sig.title), el("p", sig.detail));
                intelSec.append(sigCard);
            }
            if (onOpenIntelligence) {
                const openIntelBtn = el("button", "Open full Campus Intelligence dashboard");
                openIntelBtn.type = "button";
                openIntelBtn.addEventListener("click", () => onOpenIntelligence());
                intelSec.append(openIntelBtn);
            }
        }
        panel.append(intelSec);
    }

    // Active Campus Notice Radar Announcements for this location
    const noticeSec = el("section", undefined, "map-subcard");
    noticeSec.dataset.section = "map-notices";
    noticeSec.append(el("h3", `Relevant campus notices (${loc.notices.length})`));
    if (!loc.notices.length) {
        noticeSec.append(el("p", "No active campus announcements currently target this location or building.", "muted"));
    } else {
        for (const n of loc.notices) {
            const card = el("article", undefined, "update");
            card.append(
                el("strong", `${n.title} (${n.targetLabel})`),
                el("p", n.message),
                el("p", `Published ${formatWhen(n.publishedAt)}`, "row-meta"),
            );
            noticeSec.append(card);
        }
    }
    const nActions = el("div", undefined, "badges");
    if (onOpenNotices) {
        const viewBtn = el("button", "View in Notices");
        viewBtn.type = "button";
        viewBtn.addEventListener("click", () => onOpenNotices(loc));
        nActions.append(viewBtn);
    }
    if (isStaff && onDraftNoticeForLocation) {
        const postBtn = el("button", "Create notice for location");
        postBtn.type = "button";
        postBtn.addEventListener("click", () => onDraftNoticeForLocation(loc));
        nActions.append(postBtn);
    }
    if (nActions.children.length) noticeSec.append(nActions);
    panel.append(noticeSec);
}

/**
 * Render the responsive Interactive Campus Map Intelligence workspace.
 */
export function renderCampusMapView(container, model, {
    isStaff = false,
    filterState = { query: "", group: "all", layer: "all" },
    selectedCode = null,
    editMode = false,
    activeProblemTicket = null,
    activeDestination = null,
    activeFloor = "",
    floorsByBuilding = {},
    startingPoint = "Campus Main Entrance",
    startingPoints = [],
    activeRoute = null,
    groupedComplaintsByLoc = [],
    onFilterChange,
    onSelectLocation,
    onToggleEditMode,
    onResetLayout,
    onSaveCoords,
    onSaveFacilityStatus,
    onReportFromMap,
    onJumpToTicket,
    onOpenIntelligence,
    onOpenNotices,
    onDraftNoticeForLocation,
    onSelectFloor,
    onAddFloorNode,
    onAddPathway,
    onChangeStart,
    onTriggerTakeMeThere,
    onReturnToTicket,
    onLocateComplaintItem,
} = {}) {
    if (!container) return;
    container.replaceChildren();

    // Local demo & schematic disclosures
    const banner = el("div", undefined, "intel-banner intel-banner-advisory");
    banner.append(
        el("strong", "Editable Schematic Campus Map · Local Browser Demo"),
        el("p", `${model.schematic.disclaimer} ${model.schematic.storageNotice}`),
    );
    container.append(banner);

    if (model.layoutState?.error || model.statusState?.error) {
        const err = el("div", undefined, "intel-banner intel-banner-error");
        err.setAttribute("role", "alert");
        err.append(el("strong", "Map storage notice"), el("p", [model.layoutState.error, model.statusState.error].filter(Boolean).join(" ")));
        container.append(err);
    }

    // Controls Toolbar
    const controls = el("div", undefined, "notice-filters map-controls");
    const searchInput = el("input");
    searchInput.type = "search";
    searchInput.id = "map-search";
    searchInput.placeholder = "Search building, hostel, lab or code";
    searchInput.value = filterState.query ?? "";

    const groupSelect = el("select");
    groupSelect.id = "map-group-filter";
    options(groupSelect, { all: "All campus areas", ...MAP_GROUP_LABELS });
    groupSelect.value = filterState.group || "all";

    const layerSelect = el("select");
    layerSelect.id = "map-layer-filter";
    const layerOpts = {
        all: "All locations",
        issues: "With active reports",
        outages: "Confirmed outages / maintenance",
        ...(isStaff ? { intelligence: "Intelligence patterns detected" } : {}),
    };
    options(layerSelect, layerOpts);
    layerSelect.value = Object.hasOwn(layerOpts, filterState.layer) ? filterState.layer : "all";

    const emitFilter = () => onFilterChange?.({
        query: searchInput.value,
        group: groupSelect.value,
        layer: layerSelect.value,
    });
    searchInput.addEventListener("input", emitFilter);
    groupSelect.addEventListener("change", emitFilter);
    layerSelect.addEventListener("change", emitFilter);

    const lblQ = el("label", "Search locations"); lblQ.append(searchInput);
    const lblG = el("label", "Category"); lblG.append(groupSelect);
    const lblL = el("label", "Highlight layer"); lblL.append(layerSelect);
    controls.append(lblQ, lblG, lblL);

    if (isStaff) {
        const staffBar = el("div", undefined, "badges");
        const editBtn = el("button", editMode ? "Done editing layout" : "Edit schematic positions");
        editBtn.type = "button";
        editBtn.id = "map-edit-layout-toggle";
        editBtn.addEventListener("click", () => onToggleEditMode?.());
        const resetBtn = el("button", "Reset layout");
        resetBtn.type = "button";
        resetBtn.id = "map-reset-layout";
        resetBtn.addEventListener("click", () => onResetLayout?.());
        staffBar.append(editBtn, resetBtn);
        controls.append(staffBar);
    }
    container.append(controls);

    // Legend Strip
    const legend = el("div", undefined, "map-legend badges");
    legend.append(
        el("span", "Staff-verified facility dot: Green=OK · Amber=Maint · Red=Outage", "pill"),
        el("span", "Marker color: Dark red=Critical · Amber=Active · Slate=No open reports", "pill"),
    );
    if (isStaff) {
        legend.append(el("span", "Dashed coral ring = Detected intelligence pattern (Unverified)", "pill pill-advisory"));
    }
    container.append(legend);

    const visibleLocations = filterMapLocations(model.locations, { ...filterState, isStaff });
    const activeLoc = model.locations.find(l => l.code === selectedCode)
        ?? (visibleLocations.length === 1 ? visibleLocations[0] : null);
    const activeBldg = activeLoc?.building || activeDestination?.building || "";
    const floorSchema = activeBldg ? floorsByBuilding[activeBldg] : null;
    const grpEntry = isStaff
        ? groupedComplaintsByLoc.find(g => (activeLoc && g.locationCode === activeLoc.code) || (activeBldg && g.building === activeBldg))
        : null;

    // Responsive Map + Inspector Grid
    const grid = el("div", undefined, "map-grid");

    const mapColumn = el("div", undefined, "map-canvas-col");
    const canvasFrame = el("div", undefined, "map-canvas-frame");
    canvasFrame.append(renderSvgMap(model, visibleLocations, activeLoc?.code ?? null, { isStaff, activeRoute, activeDestination, onSelectLocation }));
    mapColumn.append(canvasFrame);

    // Accessible clickable location directory below SVG for mobile touch & screen readers
    const markerChips = el("div", undefined, "map-chips");
    markerChips.setAttribute("aria-label", "Filtered campus locations");
    if (!visibleLocations.length) {
        markerChips.append(el("p", "No registered campus locations match the active search or filter.", "muted"));
    } else {
        for (const loc of visibleLocations) {
            const chip = el("button", `${loc.code} · ${loc.label}`, `pill map-chip${loc.code === activeLoc?.code ? " map-chip-selected" : ""}`);
            chip.type = "button";
            chip.dataset.locationCode = loc.code;
            chip.addEventListener("click", () => onSelectLocation?.(loc.code));
            markerChips.append(chip);
        }
    }
    mapColumn.append(markerChips);

    if (isStaff && typeof model.unmappedCount === "number" && model.unmappedCount > 0) {
        mapColumn.append(el("p", `${model.unmappedCount} ticket(s) in queue have no matchable registered campus location and are excluded from building pins.`, "row-meta"));
    }

    const detailPanel = el("aside", undefined, "ticket map-detail");
    detailPanel.id = "map-detail";
    renderLocationDetails(detailPanel, activeLoc, model, {
        isStaff,
        editMode,
        activeProblemTicket,
        activeDestination,
        activeFloor,
        floorSchema,
        startingPoint,
        startingPoints,
        activeRoute,
        groupedComplaints: grpEntry?.complaints ?? [],
        onReportFromMap,
        onSaveCoords,
        onSaveFacilityStatus,
        onJumpToTicket,
        onOpenIntelligence,
        onOpenNotices,
        onDraftNoticeForLocation,
        onSelectFloor,
        onAddFloorNode,
        onAddPathway,
        onChangeStart,
        onTriggerTakeMeThere,
        onReturnToTicket,
        onLocateComplaintItem,
    });

    grid.append(mapColumn, detailPanel);
    container.append(grid);
}

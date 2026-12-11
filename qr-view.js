import { LOCATION_TYPES, REGISTERED_LOCATIONS, encodeLocationQrPayload } from "./campus-locations.js";
import { buildQrSvg, drawQrToCanvas } from "./qr.js";
import { el, options } from "./view.js";

/**
 * Render the Staff-only Campus QR Connect management directory for generating,
 * previewing, and downloading printable location QR codes (PNG and SVG).
 */
export function renderQrDirectoryView(container, {
    isStaff = false,
    filterType = "all",
    searchQuery = "",
    onFilterChange,
    onPrefillIntakeLocation,
    onViewOnMap,
} = {}) {
    if (!container) return;
    container.replaceChildren();
    if (!isStaff) return;

    const intro = el("div", undefined, "intel-banner intel-banner-advisory");
    intro.append(
        el("strong", "Staff Location QR Generator"),
        el("p", "Generate and download verified QR posters for classrooms, hostels, labs, libraries, and facilities. Scanning any valid Campus QR inside New request validates against this directory and auto-fills the exact location."),
    );
    container.append(intro);

    const filterBar = el("div", undefined, "notice-filters");
    const typeSelect = el("select");
    typeSelect.id = "qr-type-filter";
    options(typeSelect, { all: "All campus facilities", ...LOCATION_TYPES });
    typeSelect.value = filterType || "all";

    const queryInput = el("input");
    queryInput.type = "search";
    queryInput.id = "qr-search";
    queryInput.placeholder = "Search room, building or code (e.g. HST-NK217)";
    queryInput.value = searchQuery ?? "";

    const notify = () => onFilterChange?.({ filterType: typeSelect.value, searchQuery: queryInput.value });
    typeSelect.addEventListener("change", notify);
    queryInput.addEventListener("input", notify);

    const lblType = el("label", "Facility type");
    lblType.append(typeSelect);
    const lblQuery = el("label", "Search location");
    lblQuery.append(queryInput);
    filterBar.append(lblQuery, lblType);
    container.append(filterBar);

    const q = String(searchQuery ?? "").trim().toLowerCase();
    const matches = REGISTERED_LOCATIONS.filter(loc => {
        if (filterType && filterType !== "all" && loc.type !== filterType) return false;
        if (!q) return true;
        return [loc.code, loc.label, loc.building, LOCATION_TYPES[loc.type]].join(" ").toLowerCase().includes(q);
    });

    if (!matches.length) {
        const empty = el("div", undefined, "intel-empty");
        empty.append(el("strong", "No registered locations match"), el("p", "Adjust facility type or search terms.", "muted"));
        container.append(empty);
        return;
    }

    const grid = el("div", undefined, "qr-grid");
    for (const loc of matches) {
        const payload = encodeLocationQrPayload(loc.code);
        const card = el("article", undefined, "intel-card qr-card");
        card.dataset.locationCode = loc.code;

        const badges = el("div", undefined, "badges");
        badges.append(
            el("span", LOCATION_TYPES[loc.type] ?? loc.type, "pill pill-assigned"),
            el("span", loc.code, "pill"),
        );

        const canvasWrap = el("div", undefined, "qr-preview");
        const canvas = document.createElement("canvas");
        canvas.setAttribute("aria-label", `QR code for ${loc.label}`);
        drawQrToCanvas(canvas, payload, 5);
        canvasWrap.append(canvas);

        const downloadRow = el("div", undefined, "badges");

        const pngBtn = el("button", "Download PNG", "primary");
        pngBtn.type = "button";
        pngBtn.addEventListener("click", () => {
            if (typeof canvas.toDataURL !== "function") return;
            const link = document.createElement("a");
            link.href = canvas.toDataURL("image/png");
            link.download = `campus-qr-${loc.code}.png`;
            link.click?.();
        });

        const svgBtn = el("button", "Download SVG");
        svgBtn.type = "button";
        svgBtn.addEventListener("click", () => {
            const svgMarkup = buildQrSvg(payload, {
                title: loc.label,
                subtitle: `${loc.building} · Campus Helpdesk`,
                code: payload,
            });
            const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `campus-qr-${loc.code}.svg`;
            link.click?.();
            setTimeout(() => URL.revokeObjectURL?.(url), 1000);
        });

        const useBtn = el("button", "Log complaint here");
        useBtn.type = "button";
        useBtn.addEventListener("click", () => onPrefillIntakeLocation?.(loc));

        downloadRow.append(pngBtn, svgBtn, useBtn);
        if (onViewOnMap) {
            const mapBtn = el("button", "View on Map");
            mapBtn.type = "button";
            mapBtn.addEventListener("click", () => onViewOnMap(loc));
            downloadRow.append(mapBtn);
        }

        card.append(
            badges,
            el("h3", loc.label),
            el("p", loc.building, "row-meta"),
            canvasWrap,
            el("p", payload, "qr-payload row-meta"),
            downloadRow,
        );
        grid.append(card);
    }

    container.append(grid);
}

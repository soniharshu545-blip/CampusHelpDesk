import { APPOINTMENT_STATUSES } from "./staff-queue.js";
import { formatDateShort, formatWhen } from "./storage-utils.js";
import { el, options } from "./view.js";

function labeled(labelText, control) {
    const lbl = el("label", labelText);
    lbl.append(control);
    return lbl;
}

/**
 * Render Smart Staff Queue workspace for Staff (slot config, call next, status control)
 * and Students (slot booking, live queue position without fabricated wait minutes, cancel).
 */
export function renderQueueSection(container, {
    isStaff = false,
    data = { storageState: {}, date: "", desks: [], appointments: [] },
    selectedDeskId = "helpdesk",
    onDateChange,
    onSelectDesk,
    onConfigureDesk,
    onBookSlot,
    onCancelBooking,
    onCallNext,
    onUpdateStatus,
    onOpenMapLocation,
} = {}) {
    if (!container) return;
    container.replaceChildren();

    const notice = el("div", undefined, "intel-banner intel-banner-advisory");
    notice.append(
        el("strong", "Smart Staff Queue · Campus Service Appointments"),
        el("p", "Queue numbers and positions are calculated strictly from actual active bookings in this browser. No synthetic waiting times are estimated."),
    );
    container.append(notice);

    if (data.storageState?.error) {
        const errBanner = el("div", undefined, "intel-banner intel-banner-error");
        errBanner.setAttribute("role", "alert");
        errBanner.append(el("strong", "Queue storage warning"), el("p", data.storageState.error));
        container.append(errBanner);
    }

    const desks = data.desks ?? [];
    const activeDesk = desks.find(d => d.id === selectedDeskId) ?? desks[0] ?? null;

    // Date & Service Desk picker
    const controls = el("section", undefined, "notice-filters");
    const dateIn = el("input");
    dateIn.type = "date";
    dateIn.id = "queue-date-picker";
    dateIn.value = data.date || "";
    dateIn.addEventListener("change", () => onDateChange?.(dateIn.value));

    const deskSel = el("select");
    deskSel.id = "queue-desk-select";
    const deskMap = {};
    for (const d of desks) {
        deskMap[d.id] = `${d.name}${d.available ? "" : " (Paused)"} · ${d.waitingCount} waiting`;
    }
    options(deskSel, deskMap);
    if (activeDesk) deskSel.value = activeDesk.id;
    deskSel.addEventListener("change", () => onSelectDesk?.(deskSel.value));

    controls.append(labeled("Appointment date", dateIn), labeled("Campus service desk", deskSel));
    container.append(controls);

    if (activeDesk) {
        const deskSec = el("section", undefined, "intel-section");
        deskSec.dataset.section = "queue-desk";
        const badges = el("div", undefined, "badges");
        badges.append(
            el("span", activeDesk.available ? "Accepting appointments" : "Queue paused", `pill ${activeDesk.available ? "pill-active" : "pill-waiting"}`),
            el("span", `Hours: ${activeDesk.startTime}–${activeDesk.endTime} (${activeDesk.slotMinutes} min slots)`, "pill"),
            el("span", `Capacity: ${activeDesk.activeCount}/${activeDesk.maxCapacity}`, "pill"),
            ...(activeDesk.currentlyServingToken ? [el("span", `Currently serving: ${activeDesk.currentlyServingToken}`, "pill pill-assigned")] : []),
        );
        deskSec.append(badges, el("h2", activeDesk.name), el("p", `Location: ${activeDesk.locationLabel}`, "row-meta"));

        if (activeDesk.locationCode && onOpenMapLocation) {
            const locBtn = el("button", "Open desk on Campus Map", "locate-btn");
            locBtn.type = "button";
            locBtn.addEventListener("click", () => onOpenMapLocation(activeDesk.locationCode));
            deskSec.append(locBtn);
        }

        // Student Booking Form & Available Slots
        const slotSec = el("div", undefined, "map-subcard");
        slotSec.append(el("h3", `Available slots for ${formatDateShort(data.date)}`));
        const availSlots = activeDesk.slots.filter(s => s.available);

        if (!activeDesk.available) {
            slotSec.append(el("p", "This service desk is currently paused by staff.", "muted"));
        } else if (!availSlots.length) {
            slotSec.append(el("p", "No open appointment slots remain for this date.", "muted"));
        } else if (!isStaff) {
            const bookForm = el("form", undefined, "notice-form");
            const slotSel = el("select"); slotSel.name = "slotTime"; slotSel.required = true;
            options(slotSel, Object.fromEntries(availSlots.map(s => [s.slotTime, `${s.slotTime} (Available)`])));
            const topicIn = el("input"); topicIn.name = "topic"; topicIn.maxLength = 180;
            topicIn.placeholder = "Brief purpose (e.g. Bonafide certificate signature, no personal contact details)";
            const err = el("p", "", "error"); err.setAttribute("role", "alert");
            const bookBtn = el("button", "Book appointment & get queue token", "primary");
            bookBtn.type = "submit";
            bookForm.append(labeled("Select time slot", slotSel), labeled("Reason / query", topicIn), err, bookBtn);
            bookForm.addEventListener("submit", ev => {
                ev.preventDefault();
                err.textContent = "";
                try {
                    onBookSlot?.({ deskId: activeDesk.id, date: data.date, slotTime: slotSel.value, topic: topicIn.value });
                } catch (error) {
                    err.textContent = error?.message || "Could not book appointment.";
                }
            });
            slotSec.append(bookForm);
        } else {
            slotSec.append(el("p", `${availSlots.length} open slot(s) of ${activeDesk.slots.length} total.`, "row-meta"));
        }
        deskSec.append(slotSec);

        // Staff Desk Configuration + Call Next Controls
        if (isStaff) {
            const staffControls = el("div", undefined, "map-subcard");
            staffControls.dataset.section = "queue-staff-config";
            staffControls.append(el("h3", "Staff queue management"));

            const callErr = el("p", "", "error"); callErr.setAttribute("role", "alert");
            const callRow = el("div", undefined, "badges");
            const callBtn = el("button", `Call next waiting student (${activeDesk.waitingCount} waiting)`, "primary");
            callBtn.type = "button";
            callBtn.addEventListener("click", () => {
                callErr.textContent = "";
                try { onCallNext?.(activeDesk.id, data.date); } catch (e) { callErr.textContent = e?.message || ""; }
            });
            callRow.append(callBtn);
            staffControls.append(callRow, callErr);

            const cfgForm = el("form", undefined, "map-facility-form");
            const grid = el("div", undefined, "review-fields");
            const startIn = el("input"); startIn.type = "time"; startIn.name = "startTime"; startIn.value = activeDesk.startTime;
            const endIn = el("input"); endIn.type = "time"; endIn.name = "endTime"; endIn.value = activeDesk.endTime;
            const durIn = el("input"); durIn.type = "number"; durIn.name = "slotMinutes"; durIn.min = 5; durIn.max = 120; durIn.value = String(activeDesk.slotMinutes);
            const capIn = el("input"); capIn.type = "number"; capIn.name = "maxCapacity"; capIn.min = 1; capIn.max = 200; capIn.value = String(activeDesk.maxCapacity);
            grid.append(labeled("Open time", startIn), labeled("Close time", endIn), labeled("Slot duration (min)", durIn), labeled("Max queue capacity", capIn));

            const availWrap = el("label", undefined, "notice-checkbox-label");
            const availBox = el("input"); availBox.type = "checkbox"; availBox.checked = Boolean(activeDesk.available);
            availWrap.append(availBox, el("span", "Desk open for appointments"));
            const cfgErr = el("p", "", "error"); cfgErr.setAttribute("role", "alert");
            const saveCfgBtn = el("button", "Save desk configuration"); saveCfgBtn.type = "submit";
            cfgForm.append(grid, availWrap, cfgErr, saveCfgBtn);
            cfgForm.addEventListener("submit", ev => {
                ev.preventDefault();
                cfgErr.textContent = "";
                try {
                    onConfigureDesk?.(activeDesk.id, {
                        available: availBox.checked,
                        startTime: startIn.value,
                        endTime: endIn.value,
                        slotMinutes: Number(durIn.value),
                        maxCapacity: Number(capIn.value),
                    });
                } catch (e) {
                    cfgErr.textContent = e?.message || "Could not save desk settings.";
                }
            });
            staffControls.append(cfgForm);
            deskSec.append(staffControls);
        }

        container.append(deskSec);
    }

    // Active Appointments / Queue List
    const listSec = el("section", undefined, "intel-section");
    listSec.dataset.section = "queue-appointments";
    listSec.append(el("h2", isStaff ? `Queue roster (${data.appointments.length})` : `My appointments (${data.appointments.length})`));

    if (!data.appointments.length) {
        const empty = el("div", undefined, "intel-empty");
        empty.append(el("strong", "No appointments scheduled for this view"), el("p", isStaff ? "Booked student slots appear here in queue number order." : "Book a time slot above to receive a queue token.", "muted"));
        listSec.append(empty);
        container.append(listSec);
        return;
    }

    const cards = el("div", undefined, "intel-cards");
    for (const apt of data.appointments) {
        const card = el("article", undefined, "intel-card intel-card-compact");
        const meta = el("div", undefined, "badges");
        const stTone = apt.status === "called" || apt.status === "in_service"
            ? "pill-active"
            : (apt.status === "waiting" ? "pill-waiting" : (apt.status === "completed" ? "pill-resolved" : "pill"));
        meta.append(
            el("span", apt.token, "pill pill-assigned"),
            el("span", apt.deskName, "pill"),
            el("span", `${apt.date} at ${apt.slotTime}`, "pill"),
            el("span", apt.statusLabel, `pill ${stTone}`),
        );
        if (apt.queuePosition) meta.append(el("span", apt.queuePosition.label, "pill"));
        card.append(meta);

        if (isStaff && apt.studentName) {
            card.append(el("strong", `${apt.studentName} · ${apt.topic || "General desk query"}`));
        } else if (apt.topic) {
            card.append(el("strong", apt.topic));
        }
        card.append(el("p", `Booked ${formatWhen(apt.createdAt)} · ${apt.locationLabel}`, "row-meta"));

        const rowErr = el("p", "", "error"); rowErr.setAttribute("role", "alert");

        if (!isStaff && apt.isMine && ["waiting", "called", "in_service"].includes(apt.status)) {
            const cBtn = el("button", "Cancel appointment");
            cBtn.type = "button";
            cBtn.addEventListener("click", () => {
                try { onCancelBooking?.(apt.id); } catch (e) { rowErr.textContent = e?.message || ""; }
            });
            card.append(cBtn);
        }

        if (isStaff) {
            const stRow = el("form", undefined, "qr-manual-row");
            const stSel = el("select");
            options(stSel, APPOINTMENT_STATUSES);
            stSel.value = apt.status;
            const stBtn = el("button", "Update queue status"); stBtn.type = "submit";
            stRow.append(stSel, stBtn);
            stRow.addEventListener("submit", ev => {
                ev.preventDefault();
                try { onUpdateStatus?.(apt.id, stSel.value); } catch (e) { rowErr.textContent = e?.message || ""; }
            });
            card.append(stRow);
        }

        card.append(rowErr);
        cards.append(card);
    }
    listSec.append(cards);
    container.append(listSec);
}

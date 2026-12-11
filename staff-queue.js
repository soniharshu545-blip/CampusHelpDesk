import {
    cleanText, isPlainObject, makeId, requireSignedIn, requireStaff, safeReadStorage, safeWriteStorage, scrubContactPII,
} from "./storage-utils.js";

export const QUEUE_STORAGE_KEY = "campus-helpdesk-queues-v1";

export const APPOINTMENT_STATUSES = {
    waiting: "Waiting",
    called: "Called",
    in_service: "In Service",
    completed: "Completed",
    cancelled: "Cancelled",
    no_show: "No Show",
};

const ACTIVE_QUEUE_STATUSES = new Set(["waiting", "called", "in_service"]);

export const DEFAULT_SERVICE_DESKS = [
    {
        id: "administration",
        name: "Administration Office",
        locationCode: "FAC-CENT",
        locationLabel: "Central Office · Admin Block",
        available: true,
        startTime: "09:00",
        endTime: "13:00",
        slotMinutes: 20,
        maxCapacity: 25,
    },
    {
        id: "it",
        name: "IT Support",
        locationCode: "LAB-COMP",
        locationLabel: "Computer Lab · Academic Block A",
        available: true,
        startTime: "10:00",
        endTime: "16:00",
        slotMinutes: 15,
        maxCapacity: 30,
    },
    {
        id: "maintenance",
        name: "Maintenance Office",
        locationCode: "FAC-STU",
        locationLabel: "Student Office · Admin Block",
        available: true,
        startTime: "09:30",
        endTime: "15:30",
        slotMinutes: 30,
        maxCapacity: 20,
    },
    {
        id: "helpdesk",
        name: "Student Helpdesk",
        locationCode: "FAC-COMM",
        locationLabel: "Common Room · Student Center",
        available: true,
        startTime: "09:00",
        endTime: "17:00",
        slotMinutes: 15,
        maxCapacity: 40,
    },
    {
        id: "accounts",
        name: "Accounts Office",
        locationCode: "FAC-ACC",
        locationLabel: "Accounts Office · Admin Block",
        available: true,
        startTime: "10:00",
        endTime: "14:00",
        slotMinutes: 20,
        maxCapacity: 25,
    },
];

function parseHHMM(str) {
    const m = /^(\d{2}):(\d{2})$/.exec(String(str ?? "").trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
}

function formatHHMM(totalMins) {
    const h = String(Math.floor(totalMins / 60)).padStart(2, "0");
    const m = String(totalMins % 60).padStart(2, "0");
    return `${h}:${m}`;
}

export function defaultQueueDate(nowMs = Date.now()) {
    const d = new Date(nowMs);
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function mergeDesks(savedDesks) {
    const overrides = isPlainObject(savedDesks) ? savedDesks : {};
    return DEFAULT_SERVICE_DESKS.map(def => {
        const ov = isPlainObject(overrides[def.id]) ? overrides[def.id] : null;
        if (!ov) return { ...def };
        const startMin = parseHHMM(ov.startTime);
        const endMin = parseHHMM(ov.endTime);
        const slotDur = Number(ov.slotMinutes);
        const cap = Number(ov.maxCapacity);
        return {
            ...def,
            available: typeof ov.available === "boolean" ? ov.available : def.available,
            startTime: startMin !== null && endMin !== null && startMin < endMin ? ov.startTime : def.startTime,
            endTime: startMin !== null && endMin !== null && startMin < endMin ? ov.endTime : def.endTime,
            slotMinutes: Number.isInteger(slotDur) && slotDur >= 5 && slotDur <= 120 ? slotDur : def.slotMinutes,
            maxCapacity: Number.isInteger(cap) && cap >= 1 && cap <= 200 ? cap : def.maxCapacity,
        };
    });
}

function validAppointment(entry) {
    return isPlainObject(entry)
        && typeof entry.id === "string" && entry.id.trim().length > 0
        && typeof entry.deskId === "string" && DEFAULT_SERVICE_DESKS.some(d => d.id === entry.deskId)
        && typeof entry.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
        && parseHHMM(entry.slotTime) !== null
        && typeof entry.queueNumber === "number" && Number.isInteger(entry.queueNumber) && entry.queueNumber >= 1
        && Object.hasOwn(APPOINTMENT_STATUSES, entry.status)
        && typeof entry.createdAt === "string" && !Number.isNaN(Date.parse(entry.createdAt));
}

function sanitizeAppointment(entry) {
    return {
        id: cleanText(entry.id, 40),
        deskId: entry.deskId,
        date: entry.date,
        slotTime: entry.slotTime,
        queueNumber: entry.queueNumber,
        token: cleanText(entry.token, 20) || `Q-${String(entry.queueNumber).padStart(3, "0")}`,
        topic: scrubContactPII(cleanText(entry.topic, 180)),
        studentId: cleanText(entry.studentId, 40),
        studentName: cleanText(entry.studentName, 80),
        status: entry.status,
        createdAt: entry.createdAt,
        updatedAt: typeof entry.updatedAt === "string" && !Number.isNaN(Date.parse(entry.updatedAt)) ? entry.updatedAt : entry.createdAt,
    };
}

const emptyQueueData = () => ({ desks: {}, appointments: [] });

function sanitizeQueuePayload(parsed) {
    const hasDesks = Object.hasOwn(parsed, "desks");
    const hasAppts = Object.hasOwn(parsed, "appointments");
    if ((hasDesks && !isPlainObject(parsed.desks)) || (hasAppts && !Array.isArray(parsed.appointments)) || (!hasDesks && !hasAppts)) {
        return {
            status: "corrupted",
            writable: false,
            data: emptyQueueData(),
            skippedCount: 0,
            error: "Saved Staff Queue data has an unexpected structure. Existing storage was left untouched.",
        };
    }

    let skippedCount = 0;
    const appointments = [];
    for (const row of parsed.appointments ?? []) {
        if (validAppointment(row)) appointments.push(sanitizeAppointment(row));
        else skippedCount++;
    }

    return {
        status: skippedCount > 0 ? "partial" : "ok",
        writable: true,
        data: { desks: isPlainObject(parsed.desks) ? parsed.desks : {}, appointments },
        skippedCount,
        error: skippedCount > 0 ? "Some malformed queue bookings were skipped safely." : "",
    };
}

export function readQueueStorageState() {
    return safeReadStorage(QUEUE_STORAGE_KEY, emptyQueueData, sanitizeQueuePayload, "staff queue data");
}

function saveQueueData(data) {
    safeWriteStorage(
        QUEUE_STORAGE_KEY,
        data,
        "Storage is full. Queue configuration or booking was not saved, and existing data remains untouched.",
    );
}

/**
 * Generate available time slots strictly from configured desk hours and slot duration.
 */
export function generateDeskSlots(desk, date, appointments = []) {
    const startMin = parseHHMM(desk.startTime);
    const endMin = parseHHMM(desk.endTime);
    if (startMin === null || endMin === null || startMin >= endMin || desk.slotMinutes <= 0) return [];

    const activeOnDate = appointments.filter(a => a.deskId === desk.id && a.date === date && ACTIVE_QUEUE_STATUSES.has(a.status));
    const takenSlots = new Set(activeOnDate.map(a => a.slotTime));
    const full = activeOnDate.length >= desk.maxCapacity;

    const slots = [];
    for (let t = startMin; t + desk.slotMinutes <= endMin; t += desk.slotMinutes) {
        const hhmm = formatHHMM(t);
        slots.push({
            slotTime: hhmm,
            booked: takenSlots.has(hhmm),
            available: Boolean(desk.available && !full && !takenSlots.has(hhmm)),
        });
    }
    return slots;
}

/**
 * Compute real queue position purely from existing active records (no fabricated wait duration estimates).
 */
export function computeQueuePosition(booking, allAppointments) {
    if (!booking || !["waiting", "called", "in_service"].includes(booking.status)) return null;
    if (booking.status === "in_service") return { position: 1, aheadCount: 0, label: "Currently in service" };
    if (booking.status === "called") return { position: 1, aheadCount: 0, label: "Called to counter now" };

    const activeOrdered = (allAppointments ?? [])
        .filter(a => a.deskId === booking.deskId && a.date === booking.date && ACTIVE_QUEUE_STATUSES.has(a.status))
        .sort((a, b) => a.queueNumber - b.queueNumber);

    const idx = activeOrdered.findIndex(a => a.id === booking.id);
    if (idx < 0) return null;
    return {
        position: idx + 1,
        aheadCount: idx,
        label: idx === 0 ? "Next in line (#1)" : `Position #${idx + 1} (${idx} ahead)`,
    };
}

export function listQueueWorkspace(actor, { deskId = "", date = defaultQueueDate() } = {}) {
    const state = readQueueStorageState();
    const isStaff = actor?.role === "Staff";
    const desks = mergeDesks(state.data.desks);
    const chosenDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : defaultQueueDate();

    const deskViews = desks.map(desk => {
        const dayBookings = state.data.appointments
            .filter(a => a.deskId === desk.id && a.date === chosenDate)
            .sort((a, b) => a.queueNumber - b.queueNumber);
        const activeList = dayBookings.filter(a => ACTIVE_QUEUE_STATUSES.has(a.status));
        const called = activeList.find(a => a.status === "called" || a.status === "in_service") ?? null;
        const waitingCount = dayBookings.filter(a => a.status === "waiting").length;
        const slots = generateDeskSlots(desk, chosenDate, dayBookings);

        return {
            ...desk,
            activeCount: activeList.length,
            waitingCount,
            remainingCapacity: Math.max(0, desk.maxCapacity - activeList.length),
            currentlyServingToken: called?.token ?? "",
            slots,
        };
    });

    const filteredAppts = state.data.appointments
        .filter(a => (!deskId || a.deskId === deskId) && a.date === chosenDate)
        .filter(a => isStaff || (actor?.id && a.studentId === actor.id))
        .sort((a, b) => a.queueNumber - b.queueNumber)
        .map(a => {
            const deskObj = desks.find(d => d.id === a.deskId);
            const pos = computeQueuePosition(a, state.data.appointments);
            return {
                id: a.id,
                deskId: a.deskId,
                deskName: deskObj?.name ?? a.deskId,
                locationLabel: deskObj?.locationLabel ?? "",
                date: a.date,
                slotTime: a.slotTime,
                queueNumber: a.queueNumber,
                token: a.token,
                topic: a.topic,
                studentName: isStaff ? a.studentName : "",
                isMine: Boolean(actor?.id && a.studentId === actor.id),
                status: a.status,
                statusLabel: APPOINTMENT_STATUSES[a.status],
                queuePosition: pos,
                createdAt: a.createdAt,
                updatedAt: a.updatedAt,
            };
        });

    return {
        storageState: { status: state.status, writable: state.writable, skippedCount: state.skippedCount, error: state.error },
        date: chosenDate,
        desks: deskViews,
        appointments: filteredAppts,
    };
}

export function configureServiceDesk(deskId, { available, startTime, endTime, slotMinutes, maxCapacity }, actor) {
    requireStaff(actor, "Only helpdesk staff can configure service desk availability and queue capacity.");
    if (!DEFAULT_SERVICE_DESKS.some(d => d.id === deskId)) throw new Error("Choose a valid service desk.");

    const startMin = parseHHMM(startTime);
    const endMin = parseHHMM(endTime);
    if (startMin === null || endMin === null || startMin >= endMin) {
        throw new Error("Working hours end time must be later than start time.");
    }
    const dur = Number(slotMinutes);
    if (!Number.isInteger(dur) || dur < 5 || dur > 120) {
        throw new Error("Slot duration must be between 5 and 120 minutes.");
    }
    const cap = Number(maxCapacity);
    if (!Number.isInteger(cap) || cap < 1 || cap > 200) {
        throw new Error("Maximum queue capacity must be between 1 and 200.");
    }

    const state = readQueueStorageState();
    if (!state.writable) throw new Error(state.error);

    const nextDesks = {
        ...state.data.desks,
        [deskId]: { available: Boolean(available), startTime, endTime, slotMinutes: dur, maxCapacity: cap },
    };
    saveQueueData({ desks: nextDesks, appointments: state.data.appointments });
    return mergeDesks(nextDesks).find(d => d.id === deskId);
}

export function bookQueueAppointment({ deskId, date = defaultQueueDate(), slotTime, topic = "" }, actor, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in before booking a desk appointment.");
    const state = readQueueStorageState();
    if (!state.writable) throw new Error(state.error);

    const desks = mergeDesks(state.data.desks);
    const desk = desks.find(d => d.id === deskId);
    if (!desk) throw new Error("Choose a valid campus service desk.");
    if (!desk.available) throw new Error(`${desk.name} is currently paused and not accepting new bookings.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Choose a valid appointment date.");

    const dayBookings = state.data.appointments.filter(a => a.deskId === desk.id && a.date === date);
    const activeDayBookings = dayBookings.filter(a => ACTIVE_QUEUE_STATUSES.has(a.status));

    if (activeDayBookings.length >= desk.maxCapacity) {
        throw new Error(`${desk.name} has reached its maximum queue capacity (${desk.maxCapacity}) for ${date}.`);
    }

    const validSlots = generateDeskSlots(desk, date, dayBookings);
    const slotMatch = validSlots.find(s => s.slotTime === slotTime);
    if (!slotMatch) throw new Error("Selected time slot is outside configured service hours.");
    if (slotMatch.booked) throw new Error(`Time slot ${slotTime} is already booked. Choose another available slot.`);

    if (activeDayBookings.some(a => a.studentId === actor.id)) {
        throw new Error(`You already hold an active appointment at ${desk.name} on ${date}. Cancel it first to rebook.`);
    }

    const maxNum = dayBookings.reduce((m, a) => Math.max(m, a.queueNumber), 0);
    const queueNumber = maxNum + 1;
    const nowIso = new Date(nowMs).toISOString();
    const record = {
        id: makeId("APT"),
        deskId: desk.id,
        date,
        slotTime,
        queueNumber,
        token: `Q-${String(queueNumber).padStart(3, "0")}`,
        topic: scrubContactPII(cleanText(topic, 180)),
        studentId: actor.id,
        studentName: cleanText(actor.name, 80),
        status: "waiting",
        createdAt: nowIso,
        updatedAt: nowIso,
    };

    const nextAppts = [...state.data.appointments, record];
    saveQueueData({ desks: state.data.desks, appointments: nextAppts });
    return {
        ...record,
        deskName: desk.name,
        locationLabel: desk.locationLabel,
        queuePosition: computeQueuePosition(record, nextAppts),
    };
}

export function cancelOwnAppointment(bookingId, actor, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in before cancelling an appointment.");
    const state = readQueueStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.appointments.findIndex(a => a.id === bookingId);
    if (idx < 0) throw new Error("Appointment not found.");
    const item = state.data.appointments[idx];
    if (actor.role !== "Staff" && item.studentId !== actor.id) {
        throw new Error("You can only cancel your own appointments.");
    }
    if (!ACTIVE_QUEUE_STATUSES.has(item.status)) {
        throw new Error("Only active waiting/called appointments can be cancelled.");
    }

    const updated = { ...item, status: "cancelled", updatedAt: new Date(nowMs).toISOString() };
    const nextAppts = [...state.data.appointments];
    nextAppts[idx] = updated;
    saveQueueData({ desks: state.data.desks, appointments: nextAppts });
    return updated;
}

export function updateAppointmentStatus(bookingId, nextStatus, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can update service queue status.");
    if (!Object.hasOwn(APPOINTMENT_STATUSES, nextStatus)) throw new Error("Invalid appointment queue status.");
    const state = readQueueStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.appointments.findIndex(a => a.id === bookingId);
    if (idx < 0) throw new Error("Appointment not found.");

    const updated = { ...state.data.appointments[idx], status: nextStatus, updatedAt: new Date(nowMs).toISOString() };
    const nextAppts = [...state.data.appointments];
    nextAppts[idx] = updated;
    saveQueueData({ desks: state.data.desks, appointments: nextAppts });
    return updated;
}

export function callNextInQueue(deskId, date = defaultQueueDate(), actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can call the next student in the queue.");
    const state = readQueueStorageState();
    if (!state.writable) throw new Error(state.error);

    const waiting = state.data.appointments
        .filter(a => a.deskId === deskId && a.date === date && a.status === "waiting")
        .sort((a, b) => a.queueNumber - b.queueNumber);

    if (!waiting.length) throw new Error("No waiting students in this desk queue right now.");
    return updateAppointmentStatus(waiting[0].id, "called", actor, nowMs);
}

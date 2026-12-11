import {
    HARD_MAX_DATA_URL_BYTES,
    compressPhotoFile,
    formatPhotoSizeKb,
    isSafePhotoDataUrl,
    sanitizePhotoRecord,
    validatePhotoFile,
} from "./photo.js";
import { cleanText, formatWhen, makeId, requireSignedIn, requireStaff, scrubContactPII } from "./storage-utils.js";
import { persistWorkOrderData, readWorkOrderStorageState } from "./work-orders.js";
import { el } from "./view.js";

export const PROOF_STORAGE_FULL_ERROR = "Storage is full. Repair proof was not saved. Your description and previews are kept intact and prior storage was not overwritten.";

export async function prepareProofPhoto(file, env = globalThis) {
    const check = await validatePhotoFile(file);
    if (!check.ok) throw new Error(check.message);
    return await compressPhotoFile(file, env);
}

/**
 * Staff-only: save before/after repair proof onto a work order and/or directly linked complaint.
 */
export function saveRepairProof({ workOrderId = "", complaintId = "", beforePhoto = null, afterPhoto = null, workSummary = "" }, actor, nowMs = Date.now()) {
    requireStaff(actor, "Only helpdesk staff can upload repair proof.");
    const cleanSummary = cleanText(workSummary, 800);
    const cleanBefore = beforePhoto ? sanitizePhotoRecord(beforePhoto) : null;
    const cleanAfter = afterPhoto ? sanitizePhotoRecord(afterPhoto) : null;

    if (!cleanBefore && !cleanAfter) {
        throw new Error("Attach at least a before-repair or after-repair photo (both recommended).");
    }
    if (!cleanSummary) {
        throw new Error("Add a short description of the completed repair work.");
    }
    if ((cleanBefore?.dataUrl?.length ?? 0) + (cleanAfter?.dataUrl?.length ?? 0) > HARD_MAX_DATA_URL_BYTES * 2) {
        throw new Error(PROOF_STORAGE_FULL_ERROR);
    }

    const state = readWorkOrderStorageState();
    if (!state.writable) throw new Error(state.error);

    const woIdx = workOrderId ? state.data.workOrders.findIndex(w => w.id === workOrderId) : -1;
    const cid = cleanText(complaintId || (woIdx >= 0 ? state.data.workOrders[woIdx].complaintId : ""), 40);
    if (woIdx < 0 && !cid) throw new Error("Select a valid work order or complaint for repair proof.");

    const existing = woIdx >= 0
        ? state.data.workOrders[woIdx].repairProof
        : state.data.complaintProofs[cid];

    const nowIso = new Date(nowMs).toISOString();
    const record = {
        beforePhoto: cleanBefore ?? existing?.beforePhoto ?? null,
        afterPhoto: cleanAfter ?? existing?.afterPhoto ?? null,
        workSummary: cleanSummary,
        uploadedAt: nowIso,
        uploadedBy: actor.name,
        studentFeedback: existing?.studentFeedback ?? null,
    };

    const nextOrders = [...state.data.workOrders];
    const nextProofs = { ...state.data.complaintProofs };

    if (woIdx >= 0) {
        nextOrders[woIdx] = {
            ...nextOrders[woIdx],
            repairProof: record,
            updatedAt: nowIso,
        };
    }
    if (cid) {
        nextProofs[cid] = record;
    }

    try {
        persistWorkOrderData({ workOrders: nextOrders, complaintProofs: nextProofs });
    } catch (error) {
        if (/storage is full/i.test(String(error?.message ?? ""))) {
            throw new Error(PROOF_STORAGE_FULL_ERROR);
        }
        throw error;
    }
    return record;
}

/**
 * Owning student feedback on whether the reported problem appears resolved after repair evidence.
 * Does NOT modify staff before/after images or auto-close the complaint.
 */
export function submitRepairFeedback({ workOrderId = "", complaintId = "", outcome, comment = "" }, actor, complaint = null, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in before submitting verification feedback.");
    if (!["resolved", "persists"].includes(outcome)) {
        throw new Error("Choose whether the problem is resolved or still persists.");
    }
    const state = readWorkOrderStorageState();
    if (!state.writable) throw new Error(state.error);

    const woIdx = workOrderId ? state.data.workOrders.findIndex(w => w.id === workOrderId) : -1;
    const targetWo = woIdx >= 0 ? state.data.workOrders[woIdx] : null;
    const cid = cleanText(complaintId || targetWo?.complaintId || "", 40);

    const ownerId = targetWo?.complaintStudentId || complaint?.studentId || "";
    if (actor.role !== "Staff" && ownerId !== actor.id) {
        throw new Error("You can only submit repair feedback for your own complaint.");
    }

    const existing = targetWo?.repairProof ?? (cid ? state.data.complaintProofs[cid] : null);
    if (!existing) throw new Error("No staff repair evidence is attached yet.");

    const feedback = {
        outcome,
        comment: scrubContactPII(cleanText(comment, 500)),
        submittedAt: new Date(nowMs).toISOString(),
        id: makeId("FB"),
    };

    const updatedProof = { ...existing, studentFeedback: feedback };
    const nextOrders = state.data.workOrders.map(wo => (
        wo.id === workOrderId || (cid && wo.complaintId === cid && wo.repairProof)
            ? { ...wo, repairProof: updatedProof }
            : wo
    ));
    const nextProofs = { ...state.data.complaintProofs };
    if (cid) nextProofs[cid] = updatedProof;

    persistWorkOrderData({ workOrders: nextOrders, complaintProofs: nextProofs });
    return updatedProof;
}

/**
 * Render side-by-side Before & After evidence viewer + staff upload form or student verification feedback.
 */
export function renderRepairProofBlock(container, {
    proof = null,
    workOrderId = "",
    complaintId = "",
    isStaff = false,
    canStudentFeedback = false,
    draftState = { before: null, after: null, summary: "" },
    onDraftChange,
    onSaveProof,
    onSubmitFeedback,
    onOpenPhoto,
    prepareFileFn = prepareProofPhoto,
} = {}) {
    if (!container) return;
    container.replaceChildren();

    const header = el("div", undefined, "badges");
    header.append(el("h3", "Before & After Repair Proof"));
    if (proof?.uploadedAt) {
        header.append(el("span", `Uploaded ${formatWhen(proof.uploadedAt)}`, "pill"));
    }
    container.append(header);

    // Side-by-side photo comparison
    if (proof && (proof.beforePhoto || proof.afterPhoto)) {
        const pair = el("div", undefined, "proof-pair-grid");
        for (const [labelText, pic] of [["Before repair", proof.beforePhoto], ["After repair", proof.afterPhoto]]) {
            const cell = el("div", undefined, "proof-cell");
            cell.append(el("strong", labelText, "row-meta"));
            if (pic && isSafePhotoDataUrl(pic.dataUrl)) {
                const btn = el("button", undefined, "photo-thumb-btn");
                btn.type = "button";
                btn.setAttribute("aria-label", `View ${labelText.toLowerCase()} image in larger view`);
                const img = el("img", undefined, "ticket-photo-thumb proof-thumb");
                img.src = pic.dataUrl;
                img.alt = `${labelText} evidence photo`;
                const err = el("p", "Image unavailable.", "error");
                err.hidden = true;
                img.addEventListener?.("error", () => { img.hidden = true; err.hidden = false; btn.disabled = true; });
                btn.append(img, el("span", `${pic.fileName} · Enlarge`, "row-meta"));
                btn.addEventListener("click", () => {
                    if (!img.hidden) onOpenPhoto?.(pic, btn);
                });
                cell.append(btn, err);
            } else {
                cell.append(el("p", `No ${labelText.toLowerCase()} photo uploaded.`, "muted"));
            }
            pair.append(cell);
        }
        container.append(pair);
        if (proof.workSummary) {
            container.append(el("p", `Completed work summary: ${proof.workSummary}`));
        }
        if (proof.studentFeedback) {
            const fbLabel = proof.studentFeedback.outcome === "resolved"
                ? "Student confirmed problem is resolved"
                : "Student reported issue still persists";
            const fbBox = el("div", undefined, `intel-banner ${proof.studentFeedback.outcome === "resolved" ? "intel-banner-advisory" : "intel-banner-warn"}`);
            fbBox.append(
                el("strong", fbLabel),
                ...(proof.studentFeedback.comment ? [el("p", proof.studentFeedback.comment)] : []),
                ...(proof.studentFeedback.submittedAt ? [el("p", formatWhen(proof.studentFeedback.submittedAt), "row-meta")] : []),
            );
            container.append(fbBox);
        }
    } else {
        container.append(el("p", "No repair proof uploaded yet.", "muted"));
    }

    // Student read-only verification feedback form (never edits staff photos)
    if (!isStaff && canStudentFeedback && proof) {
        const fbForm = el("form", undefined, "notice-form");
        const outSel = el("select"); outSel.name = "outcome";
        const o1 = el("option", "Yes — problem is resolved"); o1.value = "resolved";
        const o2 = el("option", "No — problem still persists"); o2.value = "persists";
        outSel.append(o1, o2);
        if (proof.studentFeedback?.outcome) outSel.value = proof.studentFeedback.outcome;

        const cmtIn = el("input"); cmtIn.name = "comment"; cmtIn.maxLength = 500;
        cmtIn.placeholder = "Optional verification note (no phone/email)";
        if (proof.studentFeedback?.comment) cmtIn.value = proof.studentFeedback.comment;

        const fbErr = el("p", "", "error"); fbErr.setAttribute("role", "alert");
        const fbBtn = el("button", "Submit repair feedback", "primary"); fbBtn.type = "submit";
        fbForm.append(el("strong", "Verify repair outcome"), outSel, cmtIn, fbErr, fbBtn);
        fbForm.addEventListener("submit", ev => {
            ev.preventDefault();
            fbErr.textContent = "";
            try {
                onSubmitFeedback?.({ workOrderId, complaintId, outcome: outSel.value, comment: cmtIn.value });
            } catch (error) {
                fbErr.textContent = error?.message || "Could not submit feedback.";
            }
        });
        container.append(fbForm);
    }

    // Staff-only Before/After Upload & Preview Form (retains draft on quota failure)
    if (isStaff && onSaveProof) {
        const localDraft = {
            before: draftState?.before ?? null,
            after: draftState?.after ?? null,
            summary: draftState?.summary ?? (proof?.workSummary || ""),
        };

        const form = el("form", undefined, "map-facility-form");
        const pairInputs = el("div", undefined, "proof-pair-grid");

        const makeSlot = (slotKey, slotTitle) => {
            const box = el("div", undefined, "proof-cell");
            const fileIn = el("input");
            fileIn.type = "file";
            fileIn.name = `${slotKey}File`;
            fileIn.accept = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";

            const previewImg = el("img", undefined, "ticket-photo-thumb");
            previewImg.alt = `${slotTitle} preview`;
            const previewLabel = el("span", "", "row-meta");
            const previewBox = el("div", undefined, "badges");
            const rmBtn = el("button", "Clear preview");
            rmBtn.type = "button";
            previewBox.append(previewImg, previewLabel, rmBtn);

            const syncPreview = () => {
                const pic = localDraft[slotKey];
                if (pic && isSafePhotoDataUrl(pic.dataUrl)) {
                    previewImg.src = pic.dataUrl;
                    previewLabel.textContent = `${pic.fileName} (${formatPhotoSizeKb(pic.estimatedBytes ?? pic.dataUrl.length)})`;
                    previewBox.hidden = false;
                } else {
                    previewImg.removeAttribute?.("src");
                    previewBox.hidden = true;
                }
            };
            syncPreview();

            fileIn.addEventListener?.("change", async () => {
                const file = fileIn.files?.[0];
                if (!file) return;
                errEl.textContent = "";
                try {
                    localDraft[slotKey] = await prepareFileFn(file);
                    onDraftChange?.({ ...localDraft });
                    syncPreview();
                } catch (error) {
                    fileIn.value = "";
                    errEl.textContent = error?.message || "Please select a JPG, PNG or WebP image.";
                }
            });
            rmBtn.addEventListener("click", () => {
                localDraft[slotKey] = null;
                fileIn.value = "";
                onDraftChange?.({ ...localDraft });
                syncPreview();
            });

            const lbl = el("label", slotTitle);
            lbl.append(fileIn);
            box.append(lbl, previewBox);
            return box;
        };

        const errEl = el("p", "", "error");
        errEl.setAttribute("role", "alert");
        const beforeSlot = makeSlot("before", "Before-repair photo (optional, max 10 MB)");
        const afterSlot = makeSlot("after", "After-repair photo (optional, max 10 MB)");
        pairInputs.append(beforeSlot, afterSlot);

        const sumIn = el("textarea");
        sumIn.name = "workSummary";
        sumIn.rows = 2;
        sumIn.maxLength = 800;
        sumIn.placeholder = "Describe completed repair work concisely...";
        sumIn.value = localDraft.summary;
        sumIn.addEventListener("input", () => {
            localDraft.summary = sumIn.value;
            onDraftChange?.({ ...localDraft });
        });

        const saveBtn = el("button", "Save repair proof", "primary");
        saveBtn.type = "submit";
        const sumLbl = el("label", "Work completion description");
        sumLbl.append(sumIn);
        form.append(pairInputs, sumLbl, errEl, saveBtn);
        form.addEventListener("submit", ev => {
            ev.preventDefault();
            errEl.textContent = "";
            try {
                onSaveProof({
                    workOrderId,
                    complaintId,
                    beforePhoto: localDraft.before,
                    afterPhoto: localDraft.after,
                    workSummary: sumIn.value,
                });
            } catch (error) {
                errEl.textContent = error?.message || PROOF_STORAGE_FULL_ERROR;
            }
        });
        container.append(form);
    }
}

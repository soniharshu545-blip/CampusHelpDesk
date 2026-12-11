import { REGISTERED_LOCATIONS, findRegisteredLocation } from "./campus-locations.js";
import { HARD_MAX_DATA_URL_BYTES, compressPhotoFile, sanitizePhotoRecord, STORAGE_FULL_PHOTO_ERROR, validatePhotoFile } from "./photo.js";
import {
    cleanText, isPlainObject, makeId, requireSignedIn, requireStaff, safeReadStorage, safeWriteStorage, scrubContactPII,
} from "./storage-utils.js";

export const LOST_FOUND_STORAGE_KEY = "campus-helpdesk-lostfound-v1";

export const LOST_FOUND_CATEGORIES = [
    "Electronics",
    "ID & Cards",
    "Books & Study",
    "Keys & Access",
    "Bags & Clothing",
    "Valuables & Other",
];

export const LOST_FOUND_STATUSES = {
    open: "Open",
    disputed: "Disputed (Staff review required)",
    returned: "Returned",
    closed: "Closed",
};

const SENSITIVE_CATEGORIES = new Set(["ID & Cards", "Valuables & Other"]);
const STOP_WORDS = new Set([
    "the", "and", "for", "with", "near", "from", "this", "that", "lost", "found", "item", "campus",
    "left", "kept", "blue", "black", "white", "very", "around", "inside", "outside", "room", "block",
]);

function maskSensitiveDigits(text) {
    return scrubContactPII(text).replace(/\b\d{6,}\b/g, "[sensitive ID redacted]");
}

function resolveCampusSpot(locationText) {
    const clean = cleanText(locationText, 120);
    if (!clean) return { label: "", building: "", code: "" };
    const exact = findRegisteredLocation(clean);
    if (exact) return { label: exact.label, building: exact.building, code: exact.code };
    const lower = clean.toLowerCase();
    const partial = REGISTERED_LOCATIONS.find(l => lower.includes(l.label.toLowerCase()) || lower.includes(l.code.toLowerCase()));
    if (partial) return { label: clean, building: partial.building, code: partial.code };
    const bldg = REGISTERED_LOCATIONS.find(l => lower.includes(l.building.toLowerCase()));
    return { label: clean, building: bldg?.building ?? "", code: "" };
}

function validClaim(claim) {
    return isPlainObject(claim)
        && typeof claim.id === "string" && claim.id.trim().length > 0
        && typeof claim.claimantId === "string" && claim.claimantId.trim().length > 0
        && ["claim", "possible_match"].includes(claim.claimType)
        && ["pending", "accepted", "rejected"].includes(claim.status)
        && typeof claim.at === "string" && !Number.isNaN(Date.parse(claim.at));
}

function validListing(entry) {
    return isPlainObject(entry)
        && typeof entry.id === "string" && entry.id.trim().length > 0
        && ["lost", "found"].includes(entry.type)
        && typeof entry.itemName === "string" && entry.itemName.trim().length > 0
        && LOST_FOUND_CATEGORIES.includes(entry.category)
        && Object.hasOwn(LOST_FOUND_STATUSES, entry.status)
        && typeof entry.createdAt === "string" && !Number.isNaN(Date.parse(entry.createdAt));
}

function sanitizeListing(entry) {
    const spot = resolveCampusSpot(entry.location);
    return {
        id: cleanText(entry.id, 40),
        type: entry.type,
        itemName: scrubContactPII(cleanText(entry.itemName, 120)),
        category: entry.category,
        description: maskSensitiveDigits(cleanText(entry.description, 1000)),
        location: spot.label || cleanText(entry.location, 120),
        building: cleanText(entry.building || spot.building, 100),
        locationCode: cleanText(entry.locationCode || spot.code, 40),
        date: cleanText(entry.date, 30),
        privateDetails: cleanText(entry.privateDetails, 600),
        photo: sanitizePhotoRecord(entry.photo),
        ownerId: cleanText(entry.ownerId, 40),
        status: entry.status,
        hidden: Boolean(entry.hidden),
        suspicious: Boolean(entry.suspicious),
        moderationNote: cleanText(entry.moderationNote, 300),
        claims: Array.isArray(entry.claims)
            ? entry.claims.filter(validClaim).map(c => ({
                id: cleanText(c.id, 40),
                claimantId: cleanText(c.claimantId, 40),
                claimType: c.claimType,
                note: scrubContactPII(cleanText(c.note, 500)),
                verificationProof: cleanText(c.verificationProof, 500),
                status: c.status,
                at: c.at,
            }))
            : [],
        createdAt: entry.createdAt,
        updatedAt: typeof entry.updatedAt === "string" && !Number.isNaN(Date.parse(entry.updatedAt)) ? entry.updatedAt : entry.createdAt,
    };
}

const emptyLostFound = () => ({ listings: [] });

function sanitizeLostFoundPayload(parsed) {
    if (!Object.hasOwn(parsed, "listings") || !Array.isArray(parsed.listings)) {
        return {
            status: "corrupted",
            writable: false,
            data: emptyLostFound(),
            skippedCount: 0,
            error: "Saved Lost & Found data has an unexpected structure. Existing storage was left untouched.",
        };
    }
    let skippedCount = 0;
    const listings = [];
    for (const row of parsed.listings) {
        if (validListing(row)) listings.push(sanitizeListing(row));
        else skippedCount++;
    }
    return {
        status: skippedCount > 0 ? "partial" : "ok",
        writable: true,
        data: { listings },
        skippedCount,
        error: skippedCount > 0 ? "Some malformed Lost & Found records were skipped safely." : "",
    };
}

export function readLostFoundStorageState() {
    return safeReadStorage(LOST_FOUND_STORAGE_KEY, emptyLostFound, sanitizeLostFoundPayload, "Lost & Found data");
}

function saveLostFoundData(data) {
    safeWriteStorage(
        LOST_FOUND_STORAGE_KEY,
        data,
        "Storage is full. Listing or photo could not be saved, and existing Lost & Found records remain untouched.",
    );
}

export async function prepareLostFoundPhoto(file, env = globalThis) {
    const check = await validatePhotoFile(file);
    if (!check.ok) throw new Error(check.message);
    return await compressPhotoFile(file, env);
}

function tokenizeKeywords(text) {
    return [...new Set(
        String(text ?? "")
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, " ")
            .split(/\s+/)
            .filter(w => w.length >= 3 && !STOP_WORDS.has(w)),
    )];
}

/**
 * Deterministic matching between open Lost and Found items using category, name,
 * description keywords, campus location, and date proximity. Never marks confirmed automatically.
 */
export function findPossibleLostFoundMatches(targetItem, allListings) {
    if (!targetItem || targetItem.hidden || !["open", "disputed"].includes(targetItem.status)) return [];
    const targetTokens = new Set(tokenizeKeywords(`${targetItem.itemName} ${targetItem.description}`));
    const targetDateMs = Date.parse(targetItem.date || "");

    const matches = [];
    for (const cand of allListings ?? []) {
        if (!cand || cand.id === targetItem.id) continue;
        if (cand.type === targetItem.type) continue;
        if (cand.hidden || !["open", "disputed"].includes(cand.status)) continue;

        let score = 0;
        const reasons = [];

        if (cand.category === targetItem.category) {
            score += 30;
            reasons.push(`Same category (${cand.category})`);
        } else {
            continue; // Prevent cross-category false positives (e.g. Keys matching Electronics)
        }

        const candTokens = tokenizeKeywords(`${cand.itemName} ${cand.description}`);
        const shared = candTokens.filter(t => targetTokens.has(t));
        if (shared.length > 0) {
            const kwPts = Math.min(35, shared.length * 14);
            score += kwPts;
            reasons.push(`Matching keywords: ${shared.slice(0, 4).join(", ")}`);
        } else {
            continue;
        }

        if (targetItem.locationCode && cand.locationCode && targetItem.locationCode === cand.locationCode) {
            score += 20;
            reasons.push(`Same campus location (${targetItem.locationCode})`);
        } else if (targetItem.building && cand.building && targetItem.building === cand.building) {
            score += 14;
            reasons.push(`Same building (${targetItem.building})`);
        } else if (targetItem.location && cand.location) {
            const locOverlap = tokenizeKeywords(targetItem.location).some(t => tokenizeKeywords(cand.location).includes(t));
            if (locOverlap) {
                score += 8;
                reasons.push("Overlapping location area");
            }
        }

        const candDateMs = Date.parse(cand.date || "");
        if (!Number.isNaN(targetDateMs) && !Number.isNaN(candDateMs)) {
            const lostMs = targetItem.type === "lost" ? targetDateMs : candDateMs;
            const foundMs = targetItem.type === "found" ? targetDateMs : candDateMs;
            const diffDays = (foundMs - lostMs) / 86_400_000;
            if (diffDays >= -1 && diffDays <= 2) {
                score += 15;
                reasons.push("Dates within 2 days");
            } else if (diffDays > 2 && diffDays <= 7) {
                score += 10;
                reasons.push("Dates within 1 week");
            } else if (diffDays > 7 && diffDays <= 14) {
                score += 5;
                reasons.push("Dates within 2 weeks");
            } else if (diffDays < -2) {
                score -= 10;
            }
        }

        if (score >= 35) {
            const clamped = Math.max(0, Math.min(100, score));
            matches.push({
                id: cand.id,
                type: cand.type,
                itemName: cand.itemName,
                location: cand.location,
                date: cand.date,
                score: clamped,
                confidence: clamped >= 70 ? "High" : (clamped >= 50 ? "Medium" : "Low"),
                reasons,
                confirmed: false,
            });
        }
    }

    return matches.sort((a, b) => b.score - a.score);
}

function presentListingForActor(item, actor, allVisibleListings) {
    const isStaff = actor?.role === "Staff";
    const isOwner = Boolean(actor?.id && item.ownerId === actor.id);
    const activeClaims = item.claims.filter(c => c.status === "pending" || c.status === "accepted");
    const myClaim = actor?.id ? item.claims.find(c => c.claimantId === actor.id) ?? null : null;

    // Never expose privateDetails, student IDs, or other users' verification answers publicly!
    const visibleClaims = item.claims
        .filter(c => isStaff || isOwner || (actor?.id && c.claimantId === actor.id))
        .map(c => ({
            id: c.id,
            claimType: c.claimType,
            note: c.note,
            verificationProof: (isStaff || isOwner || (actor?.id && c.claimantId === actor.id)) ? c.verificationProof : "",
            status: c.status,
            at: c.at,
            isMine: Boolean(actor?.id && c.claimantId === actor.id),
        }));

    return {
        id: item.id,
        type: item.type,
        itemName: item.itemName,
        category: item.category,
        description: item.description,
        location: item.location,
        building: item.building,
        locationCode: item.locationCode,
        date: item.date,
        photo: item.photo,
        sensitiveCategory: SENSITIVE_CATEGORIES.has(item.category),
        hasPrivateDetails: Boolean(item.privateDetails),
        privateDetails: (isStaff || isOwner) ? item.privateDetails : "",
        isOwner,
        status: item.status,
        statusLabel: LOST_FOUND_STATUSES[item.status],
        hidden: item.hidden,
        suspicious: isStaff ? item.suspicious : false,
        moderationNote: isStaff ? item.moderationNote : "",
        activeClaimCount: activeClaims.length,
        hasDispute: item.status === "disputed" || new Set(activeClaims.filter(c => c.claimType === "claim").map(c => c.claimantId)).size >= 2,
        myClaimSubmitted: Boolean(myClaim),
        claims: visibleClaims,
        possibleMatches: findPossibleLostFoundMatches(item, allVisibleListings),
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
    };
}

export function listLostFoundForActor(actor, { query = "", type = "all", category = "all", location = "all", status = "open_active", includeHidden = false } = {}) {
    const state = readLostFoundStorageState();
    const isStaff = actor?.role === "Staff";
    const nonHidden = state.data.listings.filter(item => !item.hidden);
    const q = cleanText(query, 120).toLowerCase();

    const visible = state.data.listings
        .filter(item => !item.hidden || (isStaff && includeHidden))
        .filter(item => type === "all" || item.type === type)
        .filter(item => category === "all" || item.category === category)
        .filter(item => {
            if (!location || location === "all") return true;
            const locLow = location.toLowerCase();
            return item.building.toLowerCase() === locLow || item.location.toLowerCase().includes(locLow) || item.locationCode.toLowerCase() === locLow;
        })
        .filter(item => {
            if (status === "all") return true;
            if (status === "open_active") return item.status === "open" || item.status === "disputed";
            return item.status === status;
        })
        .filter(item => {
            if (!q) return true;
            return [item.id, item.itemName, item.category, item.description, item.location, item.building].join(" ").toLowerCase().includes(q);
        })
        .map(item => presentListingForActor(item, actor, nonHidden))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return {
        storageState: { status: state.status, writable: state.writable, skippedCount: state.skippedCount, error: state.error },
        listings: visible,
    };
}

export function createLostFoundListing({
    type,
    itemName,
    category,
    description = "",
    location,
    date = "",
    privateDetails = "",
    photo = null,
}, actor, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in before posting a Lost & Found listing.");
    const state = readLostFoundStorageState();
    if (!state.writable) throw new Error(state.error);

    if (!["lost", "found"].includes(type)) throw new Error("Choose Lost Item or Found Item.");
    const cleanName = scrubContactPII(cleanText(itemName, 120));
    if (!cleanName) throw new Error("Enter the item name.");
    if (!LOST_FOUND_CATEGORIES.includes(category)) throw new Error("Select an item category.");
    const cleanLoc = cleanText(location, 120);
    if (!cleanLoc) throw new Error("Enter the campus location where the item was lost or found.");
    const cleanDesc = maskSensitiveDigits(cleanText(description, 1000));
    if (!cleanDesc) throw new Error("Enter a short item description (without exposing sensitive numbers or phone/email).");

    const cleanDate = cleanText(date, 30);
    if (cleanDate && Number.isNaN(Date.parse(cleanDate))) throw new Error("Enter a valid date.");

    let cleanPhoto = null;
    if (photo !== null && photo !== undefined) {
        if (typeof photo?.dataUrl === "string" && photo.dataUrl.length > HARD_MAX_DATA_URL_BYTES) {
            throw new Error(STORAGE_FULL_PHOTO_ERROR);
        }
        cleanPhoto = sanitizePhotoRecord(photo);
        if (!cleanPhoto) throw new Error("Please select a JPG, PNG or WebP image.");
    }

    const spot = resolveCampusSpot(cleanLoc);
    const nowIso = new Date(nowMs).toISOString();
    const record = {
        id: makeId(type === "lost" ? "LOST" : "FND"),
        type,
        itemName: cleanName,
        category,
        description: cleanDesc,
        location: spot.label || cleanLoc,
        building: spot.building,
        locationCode: spot.code,
        date: cleanDate || nowIso.slice(0, 10),
        privateDetails: cleanText(privateDetails, 600),
        photo: cleanPhoto,
        ownerId: actor.id,
        status: "open",
        hidden: false,
        suspicious: false,
        moderationNote: "",
        claims: [],
        createdAt: nowIso,
        updatedAt: nowIso,
    };

    saveLostFoundData({ listings: [record, ...state.data.listings] });
    return record.id;
}

export function submitLostFoundClaim(listingId, { claimType = "claim", note = "", verificationProof = "" }, actor, nowMs = Date.now()) {
    requireSignedIn(actor, "Sign in before reporting a match or claim.");
    const state = readLostFoundStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.listings.findIndex(l => l.id === listingId);
    if (idx < 0) throw new Error("Listing not found.");
    const item = state.data.listings[idx];
    if (item.hidden || item.status === "closed" || item.status === "returned") {
        throw new Error("This listing is no longer open for new claims.");
    }
    if (item.ownerId === actor.id && actor.role !== "Staff") {
        throw new Error("You cannot submit a claim against your own listing.");
    }
    if (!["claim", "possible_match"].includes(claimType)) {
        throw new Error("Invalid claim type.");
    }
    const cleanNote = scrubContactPII(cleanText(note, 500));
    const cleanProof = cleanText(verificationProof, 500);
    if (!cleanNote && !cleanProof) {
        throw new Error("Provide match details or private ownership verification information.");
    }
    if (item.claims.some(c => c.claimantId === actor.id && c.status === "pending")) {
        throw new Error("You already have a pending claim or match report on this listing.");
    }

    const nowIso = new Date(nowMs).toISOString();
    const nextClaims = [
        ...item.claims,
        {
            id: makeId("CLM"),
            claimantId: actor.id,
            claimType,
            note: cleanNote,
            verificationProof: cleanProof,
            status: "pending",
            at: nowIso,
        },
    ];
    const distinctClaimants = new Set(nextClaims.filter(c => c.claimType === "claim" && c.status === "pending").map(c => c.claimantId));
    const nextStatus = distinctClaimants.size >= 2 ? "disputed" : item.status;

    const updated = {
        ...item,
        status: nextStatus,
        claims: nextClaims,
        updatedAt: nowIso,
    };
    const nextListings = [...state.data.listings];
    nextListings[idx] = updated;
    saveLostFoundData({ listings: nextListings });
    return presentListingForActor(updated, actor, state.data.listings);
}

export function moderateLostFoundListing(listingId, { action, note = "" }, actor, nowMs = Date.now()) {
    requireSignedIn(actor);
    const state = readLostFoundStorageState();
    if (!state.writable) throw new Error(state.error);

    const idx = state.data.listings.findIndex(l => l.id === listingId);
    if (idx < 0) throw new Error("Listing not found.");
    const item = state.data.listings[idx];

    const isOwnerAction = ["close_own", "mark_returned_own"].includes(action) && item.ownerId === actor.id;
    if (!isOwnerAction) {
        requireStaff(actor, "Only helpdesk staff can moderate or resolve disputed Lost & Found listings.");
    }

    if (item.status === "disputed" && actor.role !== "Staff") {
        throw new Error("Disputed ownership claims require staff review.");
    }

    const nowIso = new Date(nowMs).toISOString();
    const cleanNote = cleanText(note, 300);
    let updated = { ...item, updatedAt: nowIso };

    if (action === "hide") updated = { ...updated, hidden: true, moderationNote: cleanNote || "Hidden by staff" };
    else if (action === "unhide") updated = { ...updated, hidden: false, moderationNote: cleanNote };
    else if (action === "flag_suspicious") updated = { ...updated, suspicious: true, moderationNote: cleanNote || "Flagged for staff inspection" };
    else if (action === "mark_returned" || action === "mark_returned_own") updated = { ...updated, status: "returned", moderationNote: cleanNote || updated.moderationNote };
    else if (action === "close" || action === "close_own") updated = { ...updated, status: "closed", moderationNote: cleanNote || updated.moderationNote };
    else if (action === "resolve_dispute") updated = { ...updated, status: "returned", moderationNote: cleanNote || "Disputed ownership reviewed by staff" };
    else throw new Error("Unsupported moderation action.");

    const nextListings = [...state.data.listings];
    nextListings[idx] = updated;
    saveLostFoundData({ listings: nextListings });
    return presentListingForActor(updated, actor, nextListings.filter(x => !x.hidden));
}

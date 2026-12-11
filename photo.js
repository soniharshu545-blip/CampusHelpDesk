export const MAX_ORIGINAL_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_PHOTO_DIMENSION = 1000;
export const TARGET_DATA_URL_BYTES = 450 * 1024;
export const HARD_MAX_DATA_URL_BYTES = 1_200_000;
export const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
export const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/webp"]);
const SAFE_DATA_URL_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export const PHOTO_TYPE_ERROR = "Please select a JPG, PNG or WebP image.";
export const PHOTO_SIZE_ERROR = "Photo size must be 10 MB or less.";
export const STORAGE_FULL_PHOTO_ERROR = "Storage is full. Your complaint and photo have not been saved. Please remove the photo or try a smaller image.";

/**
 * Inspect the leading magic bytes of an uploaded image buffer to verify it is genuinely
 * JPEG, PNG, or WebP rather than trusting file extension or MIME type alone.
 */
export function detectImageSignature(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return "jpeg";
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
        && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
        return "png";
    }
    // WebP: RIFF....WEBP
    if (
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
        return "webp";
    }
    return null;
}

function getFileExtension(name) {
    const clean = String(name ?? "").trim();
    const dot = clean.lastIndexOf(".");
    if (dot < 0 || dot === clean.length - 1) return "";
    return clean.slice(dot + 1).toLowerCase();
}

function extensionMatchesSignature(ext, sig) {
    if (sig === "jpeg") return ext === "jpg" || ext === "jpeg";
    if (sig === "png") return ext === "png";
    if (sig === "webp") return ext === "webp";
    return false;
}

/**
 * Check extension, MIME type, binary magic header, and size (< 10 MB) BEFORE full image decode.
 */
export async function validatePhotoFile(file) {
    if (!file || typeof file !== "object") {
        return { ok: false, message: PHOTO_TYPE_ERROR };
    }
    const ext = getFileExtension(file.name);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
        return { ok: false, message: PHOTO_TYPE_ERROR };
    }
    const mime = String(file.type ?? "").trim().toLowerCase();
    if (mime && !ALLOWED_MIME_TYPES.has(mime)) {
        return { ok: false, message: PHOTO_TYPE_ERROR };
    }
    if (typeof file.size !== "number" || file.size <= 0) {
        return { ok: false, message: PHOTO_TYPE_ERROR };
    }
    if (file.size > MAX_ORIGINAL_PHOTO_BYTES) {
        return { ok: false, message: PHOTO_SIZE_ERROR };
    }

    if (typeof file.slice === "function") {
        let headerBytes;
        try {
            const headerSlice = file.slice(0, 16);
            const buf = await headerSlice.arrayBuffer();
            headerBytes = new Uint8Array(buf);
        } catch {
            return { ok: false, message: PHOTO_TYPE_ERROR };
        }
        const signature = detectImageSignature(headerBytes);
        if (!signature || !extensionMatchesSignature(ext, signature)) {
            return { ok: false, message: PHOTO_TYPE_ERROR };
        }
    }

    return { ok: true };
}

/**
 * Compute resized image dimensions preserving original aspect ratio and capping longest side at 1000px.
 */
export function computeTargetDimensions(width, height, maxSide = MAX_PHOTO_DIMENSION) {
    const w = Number(width);
    const h = Number(height);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
        throw new Error("Image has invalid dimensions.");
    }
    if (w <= maxSide && h <= maxSide) {
        return { width: Math.round(w), height: Math.round(h) };
    }
    const scale = maxSide / Math.max(w, h);
    return {
        width: Math.max(1, Math.round(w * scale)),
        height: Math.max(1, Math.round(h * scale)),
    };
}

export function sanitizePhotoFileName(name) {
    const raw = String(name ?? "").trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
    return (raw || "complaint-photo.jpg").slice(0, 120);
}

export function isSafePhotoDataUrl(value) {
    return typeof value === "string"
        && value.length > 0
        && value.length <= HARD_MAX_DATA_URL_BYTES
        && SAFE_DATA_URL_RE.test(value);
}

/**
 * Sanitize persisted photo metadata so corrupted, truncated, or unsafe entries never crash views.
 */
export function sanitizePhotoRecord(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (!isSafePhotoDataUrl(raw.dataUrl)) return null;
    const width = Number.isInteger(raw.width) && raw.width > 0 && raw.width <= MAX_PHOTO_DIMENSION ? raw.width : null;
    const height = Number.isInteger(raw.height) && raw.height > 0 && raw.height <= MAX_PHOTO_DIMENSION ? raw.height : null;
    return {
        dataUrl: raw.dataUrl,
        mimeType: "image/jpeg",
        fileName: sanitizePhotoFileName(raw.fileName),
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
    };
}

async function blobToDataUrl(blob) {
    if (typeof FileReader === "function") {
        return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result ?? ""));
            reader.onerror = () => reject(new Error("Could not read compressed image."));
            reader.readAsDataURL(blob);
        });
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const mime = blob.type || "image/jpeg";
    return `data:${mime};base64,${btoa(bin)}`;
}

async function decodeImageFromFile(file, env = globalThis) {
    if (typeof env.URL?.createObjectURL === "function" && typeof env.Image === "function") {
        const url = env.URL.createObjectURL(file);
        try {
            const img = new env.Image();
            await new Promise((resolve, reject) => {
                img.onload = resolve;
                img.onerror = () => reject(new Error("Could not decode image."));
                img.src = url;
            });
            const width = img.naturalWidth || img.width;
            const height = img.naturalHeight || img.height;
            if (!width || !height) throw new Error("Decoded image has zero dimensions.");
            return { drawable: img, width, height, cleanup() {} };
        } finally {
            env.URL.revokeObjectURL?.(url);
        }
    }
    if (typeof env.createImageBitmap === "function") {
        const bitmap = await env.createImageBitmap(file);
        if (!bitmap?.width || !bitmap?.height) {
            bitmap?.close?.();
            throw new Error("Decoded image has zero dimensions.");
        }
        return { drawable: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close?.() };
    }
    throw new Error("Browser image decoding is unavailable.");
}

async function encodeCanvasJpeg(canvas, quality) {
    if (typeof canvas.toBlob === "function") {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size > 0) {
            return await blobToDataUrl(blob);
        }
    }
    if (typeof canvas.toDataURL === "function") {
        return canvas.toDataURL("image/jpeg", quality);
    }
    throw new Error("Canvas JPEG encoding is unavailable.");
}

/**
 * Resize maintaining aspect ratio (max side 1000px) and compress to JPEG in-browser before localStorage save.
 */
export async function compressPhotoFile(file, env = globalThis) {
    const check = await validatePhotoFile(file);
    if (!check.ok) throw new Error(check.message);

    const decoded = await decodeImageFromFile(file, env);
    try {
        const { width, height } = computeTargetDimensions(decoded.width, decoded.height, MAX_PHOTO_DIMENSION);
        const doc = env.document ?? globalThis.document;
        const canvas = typeof env.createCanvas === "function"
            ? env.createCanvas(width, height)
            : doc?.createElement("canvas");
        if (!canvas) throw new Error("Canvas element could not be created.");

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("2D canvas context is unavailable.");

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(decoded.drawable, 0, 0, width, height);

        const qualities = [0.78, 0.66, 0.52, 0.38];
        let bestDataUrl = "";
        for (const q of qualities) {
            const candidate = await encodeCanvasJpeg(canvas, q);
            if (!SAFE_DATA_URL_RE.test(candidate)) continue;
            bestDataUrl = candidate;
            if (candidate.length <= TARGET_DATA_URL_BYTES) break;
        }

        if (!bestDataUrl || !isSafePhotoDataUrl(bestDataUrl)) {
            throw new Error(STORAGE_FULL_PHOTO_ERROR);
        }

        return {
            dataUrl: bestDataUrl,
            mimeType: "image/jpeg",
            fileName: sanitizePhotoFileName(file.name),
            width,
            height,
            originalWidth: decoded.width,
            originalHeight: decoded.height,
            originalBytes: file.size,
            estimatedBytes: Math.round((bestDataUrl.length * 3) / 4),
        };
    } finally {
        decoded.cleanup?.();
    }
}

export function formatPhotoSizeKb(bytesOrDataUrlLen) {
    const kb = Math.max(1, Math.round(Number(bytesOrDataUrlLen || 0) / 1024));
    return `${kb} KB`;
}

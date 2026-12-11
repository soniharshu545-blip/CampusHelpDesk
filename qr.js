/**
 * Pure offline ISO/IEC 18004 QR Code Encoder (Versions 1-5, Byte mode, EC Level M)
 * plus SVG/Canvas rendering and an upright raster QR ImageData decoder fallback.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
    let x = 1;
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = GF_EXP[i];
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
    }
    return poly;
}

function rsComputeEc(dataBytes, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const work = new Uint8Array(dataBytes.length + ecLen);
    work.set(dataBytes, 0);
    for (let i = 0; i < dataBytes.length; i++) {
        const coef = work[i];
        if (coef === 0) continue;
        for (let j = 0; j < gen.length; j++) {
            work[i + j] ^= gfMul(gen[j], coef);
        }
    }
    return work.slice(dataBytes.length);
}

// Version specs for EC Level M (00) up to Version 5 (84 UTF-8 bytes capacity).
const VERSION_SPECS = [
    null,
    { version: 1, size: 21, blocks: 1, dataPerBlock: 16, ecPerBlock: 10, align: [] },
    { version: 2, size: 25, blocks: 1, dataPerBlock: 28, ecPerBlock: 16, align: [6, 18] },
    { version: 3, size: 29, blocks: 1, dataPerBlock: 44, ecPerBlock: 26, align: [6, 22] },
    { version: 4, size: 33, blocks: 2, dataPerBlock: 32, ecPerBlock: 18, align: [6, 26] },
    { version: 5, size: 37, blocks: 2, dataPerBlock: 43, ecPerBlock: 24, align: [6, 30] },
];

function computeFormatBits(mask) {
    const data = mask & 7; // EC-M = 0b00
    let rem = data << 10;
    for (let bit = 14; bit >= 10; bit--) {
        if ((rem >> bit) & 1) rem ^= 0x537 << (bit - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
}

function bitPopCountError(a, b) {
    let x = a ^ b;
    let c = 0;
    while (x) { c += x & 1; x >>= 1; }
    return c;
}

function createEmptyGrid(size) {
    return {
        size,
        modules: Array.from({ length: size }, () => new Uint8Array(size)),
        reserved: Array.from({ length: size }, () => new Uint8Array(size)),
    };
}

function setReserved(grid, r, c, dark) {
    if (r < 0 || c < 0 || r >= grid.size || c >= grid.size) return;
    grid.modules[r][c] = dark ? 1 : 0;
    grid.reserved[r][c] = 1;
}

function placeFinder(grid, top, left) {
    for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
            const r = top + dr;
            const c = left + dc;
            if (r < 0 || c < 0 || r >= grid.size || c >= grid.size) continue;
            const dark = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 && (
                dr === 0 || dr === 6 || dc === 0 || dc === 6
                || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
            );
            setReserved(grid, r, c, dark);
        }
    }
}

function placeAlignment(grid, centerR, centerC) {
    for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setReserved(grid, centerR + dr, centerC + dc, dark);
        }
    }
}

function placeFunctionPatterns(grid, spec) {
    const s = grid.size;
    placeFinder(grid, 0, 0);
    placeFinder(grid, 0, s - 7);
    placeFinder(grid, s - 7, 0);

    for (let i = 8; i < s - 8; i++) {
        setReserved(grid, 6, i, i % 2 === 0);
        setReserved(grid, i, 6, i % 2 === 0);
    }

    // Dark module always at (4 * version + 9, 8)
    setReserved(grid, s - 8, 8, true);

    for (const r of spec.align) {
        for (const c of spec.align) {
            if (!grid.reserved[r][c]) placeAlignment(grid, r, c);
        }
    }

    // Reserve format areas around finders
    for (let i = 0; i <= 8; i++) {
        if (i !== 6) {
            grid.reserved[8][i] = 1;
            grid.reserved[i][8] = 1;
        }
    }
    for (let i = 0; i < 8; i++) grid.reserved[8][s - 1 - i] = 1;
    for (let i = 0; i < 7; i++) grid.reserved[s - 1 - i][8] = 1;
}

function writeFormatInfo(grid, mask) {
    const bits = computeFormatBits(mask);
    const s = grid.size;
    for (let i = 0; i < 15; i++) {
        const dark = Boolean((bits >> i) & 1);
        // Copy 1 (vertical top-left then horizontal right-to-left)
        if (i < 6) grid.modules[i][8] = dark ? 1 : 0;
        else if (i < 8) grid.modules[i + 1][8] = dark ? 1 : 0;
        else grid.modules[s - 15 + i][8] = dark ? 1 : 0;

        // Copy 2 (horizontal right-to-left top-left & top-right)
        if (i < 8) grid.modules[8][s - i - 1] = dark ? 1 : 0;
        else if (i < 9) grid.modules[8][15 - i] = dark ? 1 : 0;
        else grid.modules[8][14 - i] = dark ? 1 : 0;
    }
}

function maskBit(mask, r, c) {
    switch (mask) {
        case 0: return (r + c) % 2 === 0;
        case 1: return r % 2 === 0;
        case 2: return c % 3 === 0;
        case 3: return (r + c) % 3 === 0;
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
        case 6: return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
        case 7: return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
        default: return false;
    }
}

function buildCodewords(bytes, spec) {
    const totalData = spec.blocks * spec.dataPerBlock;
    const bitBuf = [];
    const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--) bitBuf.push((val >> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode indicator
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);

    const maxBits = totalData * 8;
    const terminator = Math.min(4, maxBits - bitBuf.length);
    pushBits(0, terminator);
    while (bitBuf.length % 8 !== 0) bitBuf.push(0);

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (bitBuf.length < maxBits) {
        pushBits(padBytes[padIdx % 2], 8);
        padIdx++;
    }

    const dataBytes = new Uint8Array(totalData);
    for (let i = 0; i < totalData; i++) {
        let v = 0;
        for (let b = 0; b < 8; b++) v = (v << 1) | bitBuf[i * 8 + b];
        dataBytes[i] = v;
    }

    const dataBlocks = [];
    const ecBlocks = [];
    for (let blk = 0; blk < spec.blocks; blk++) {
        const slice = dataBytes.slice(blk * spec.dataPerBlock, (blk + 1) * spec.dataPerBlock);
        dataBlocks.push(slice);
        ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    }

    const out = [];
    for (let i = 0; i < spec.dataPerBlock; i++) {
        for (let blk = 0; blk < spec.blocks; blk++) out.push(dataBlocks[blk][i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
        for (let blk = 0; blk < spec.blocks; blk++) out.push(ecBlocks[blk][i]);
    }
    return new Uint8Array(out);
}

function mapCodewords(grid, codewords) {
    const s = grid.size;
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    let dir = -1;
    let col = s - 1;

    while (col > 0) {
        if (col === 6) col--;
        for (let step = 0; step < s; step++) {
            const row = dir === -1 ? s - 1 - step : step;
            for (let dc = 0; dc < 2; dc++) {
                const c = col - dc;
                if (!grid.reserved[row][c]) {
                    const dark = bitIndex < totalBits
                        ? Boolean((codewords[bitIndex >> 3] >> (7 - (bitIndex & 7))) & 1)
                        : false;
                    grid.modules[row][c] = dark ? 1 : 0;
                    bitIndex++;
                }
            }
        }
        dir *= -1;
        col -= 2;
    }
}

function penaltyScore(modules) {
    const s = modules.length;
    let score = 0;
    for (let r = 0; r < s; r++) {
        let run = 1;
        for (let c = 1; c < s; c++) {
            if (modules[r][c] === modules[r][c - 1]) run++;
            else { if (run >= 5) score += 3 + (run - 5); run = 1; }
        }
        if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < s; c++) {
        let run = 1;
        for (let r = 1; r < s; r++) {
            if (modules[r][c] === modules[r - 1][c]) run++;
            else { if (run >= 5) score += 3 + (run - 5); run = 1; }
        }
        if (run >= 5) score += 3 + (run - 5);
    }
    for (let r = 0; r < s - 1; r++) {
        for (let c = 0; c < s - 1; c++) {
            const v = modules[r][c];
            if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) score += 3;
        }
    }
    return score;
}

/**
 * Encode UTF-8 text into a standard QR matrix (Versions 1-5, EC-M).
 */
export function encodeQrMatrix(text) {
    const bytes = new TextEncoder().encode(String(text ?? ""));
    const spec = VERSION_SPECS.slice(1).find(s => bytes.length <= s.blocks * s.dataPerBlock - 2);
    if (!spec) throw new Error("QR payload exceeds Version 5 EC-M capacity (84 bytes).");

    const codewords = buildCodewords(bytes, spec);
    let bestMask = 0;
    let bestModules = null;
    let bestScore = Infinity;

    for (let mask = 0; mask < 8; mask++) {
        const grid = createEmptyGrid(spec.size);
        placeFunctionPatterns(grid, spec);
        mapCodewords(grid, codewords);
        for (let r = 0; r < spec.size; r++) {
            for (let c = 0; c < spec.size; c++) {
                if (!grid.reserved[r][c] && maskBit(mask, r, c)) {
                    grid.modules[r][c] ^= 1;
                }
            }
        }
        writeFormatInfo(grid, mask);
        const score = penaltyScore(grid.modules);
        if (score < bestScore) {
            bestScore = score;
            bestMask = mask;
            bestModules = grid.modules;
        }
    }

    return {
        version: spec.version,
        size: spec.size,
        mask: bestMask,
        modules: bestModules,
    };
}

/**
 * Render an encoded QR matrix onto an HTML5 Canvas with standard 4-module quiet zone.
 */
export function drawQrToCanvas(canvas, payload, modulePx = 7) {
    const qr = encodeQrMatrix(payload);
    const quiet = 4;
    const total = (qr.size + quiet * 2) * modulePx;
    canvas.width = total;
    canvas.height = total;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return qr;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, total, total);
    ctx.fillStyle = "#16261d";
    for (let r = 0; r < qr.size; r++) {
        for (let c = 0; c < qr.size; c++) {
            if (qr.modules[r][c]) {
                ctx.fillRect((c + quiet) * modulePx, (r + quiet) * modulePx, modulePx, modulePx);
            }
        }
    }
    return qr;
}

function escapeXml(str) {
    return String(str ?? "").replace(/[&<>'"]/g, ch => (
        { "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&apos;", '"': "&quot;" }[ch]
    ));
}

/**
 * Generate a printable Campus Helpdesk SVG QR poster string.
 */
export function buildQrSvg(payload, { title = "", subtitle = "", code = "" } = {}) {
    const qr = encodeQrMatrix(payload);
    const quiet = 4;
    const px = 6;
    const qrPx = (qr.size + quiet * 2) * px;
    const headerH = title ? 48 : 0;
    const footerH = code ? 34 : 0;
    const w = Math.max(qrPx + 24, 240);
    const h = qrPx + headerH + footerH + 20;
    const ox = Math.round((w - qrPx) / 2);
    const oy = headerH + 8;

    const rects = [];
    for (let r = 0; r < qr.size; r++) {
        for (let c = 0; c < qr.size; c++) {
            if (qr.modules[r][c]) {
                rects.push(`<rect x="${ox + (c + quiet) * px}" y="${oy + (r + quiet) * px}" width="${px}" height="${px}" fill="#16261d"/>`);
            }
        }
    }

    const lines = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
        `<rect width="${w}" height="${h}" fill="#fffef9" stroke="#d9dbce" stroke-width="2"/>`,
    ];
    if (title) {
        lines.push(`<text x="${w / 2}" y="22" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="13" font-weight="700" fill="#263f34">${escapeXml(title)}</text>`);
        if (subtitle) lines.push(`<text x="${w / 2}" y="39" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="11" fill="#515b50">${escapeXml(subtitle)}</text>`);
    }
    lines.push(`<rect x="${ox}" y="${oy}" width="${qrPx}" height="${qrPx}" fill="#ffffff"/>`);
    lines.push(...rects);
    if (code) {
        lines.push(`<text x="${w / 2}" y="${oy + qrPx + 22}" text-anchor="middle" font-family="monospace" font-size="12" font-weight="700" fill="#212820">${escapeXml(code)}</text>`);
    }
    lines.push("</svg>");
    return lines.join("");
}

/**
 * Pure-JS upright raster QR ImageData decoder fallback (supports Versions 1-5 Byte EC-M)
 * so downloaded Campus QR PNG/canvas files also decode reliably without BarcodeDetector.
 */
export function decodeQrFromImageData(imageData) {
    if (!imageData || !imageData.width || !imageData.height || !imageData.data) return null;
    const { width: w, height: h, data } = imageData;
    const dark = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
        const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
        dark[i] = lum < 140 ? 1 : 0;
    }

    // Find bounding box of dark pixels cleanly (works directly on clean QR exports/screenshots)
    let minX = w, maxX = -1, minY = h, maxY = -1;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (dark[y * w + x]) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX <= minX || maxY <= minY) return null;

    // Estimate module pitch from top-left horizontal finder 7-module black border along top edge y = minY
    let finderLeftWidth = 0;
    for (let x = minX; x <= maxX && dark[minY * w + x]; x++) finderLeftWidth++;
    if (finderLeftWidth < 7) return null;

    const modPx = finderLeftWidth / 7;
    const spanPx = maxX - minX + 1;
    const approxSize = Math.round(spanPx / modPx);
    const spec = VERSION_SPECS.slice(1).find(s => Math.abs(s.size - approxSize) <= 1);
    if (!spec) return null;

    const size = spec.size;
    const cellW = spanPx / size;
    const cellH = (maxY - minY + 1) / size;
    const modules = Array.from({ length: size }, (_, r) => {
        const row = new Uint8Array(size);
        const py = Math.min(h - 1, Math.floor(minY + (r + 0.5) * cellH));
        for (let c = 0; c < size; c++) {
            const px = Math.min(w - 1, Math.floor(minX + (c + 0.5) * cellW));
            row[c] = dark[py * w + px];
        }
        return row;
    });

    // Verify 3 finder corners
    const isCornerOk = (r0, c0) => modules[r0][c0] === 1 && modules[r0 + 3][c0 + 3] === 1 && modules[r0 + 1][c0 + 1] === 0;
    if (!isCornerOk(0, 0) || !isCornerOk(0, size - 7) || !isCornerOk(size - 7, 0)) return null;

    // Read format bits (copy 1 around top-left finder)
    let fmtBits = 0;
    for (let i = 0; i < 15; i++) {
        let bit;
        if (i < 6) bit = modules[i][8];
        else if (i < 8) bit = modules[i + 1][8];
        else bit = modules[size - 15 + i][8];
        fmtBits |= (bit << i);
    }
    let bestMask = -1;
    let bestDist = 4;
    for (let mask = 0; mask < 8; mask++) {
        const d = bitPopCountError(fmtBits, computeFormatBits(mask));
        if (d < bestDist) { bestDist = d; bestMask = mask; }
    }
    if (bestMask < 0) return null;

    const grid = createEmptyGrid(size);
    placeFunctionPatterns(grid, spec);

    const bits = [];
    let dir = -1;
    let col = size - 1;
    while (col > 0) {
        if (col === 6) col--;
        for (let step = 0; step < size; step++) {
            const r = dir === -1 ? size - 1 - step : step;
            for (let dc = 0; dc < 2; dc++) {
                const c = col - dc;
                if (!grid.reserved[r][c]) {
                    bits.push(modules[r][c] ^ (maskBit(bestMask, r, c) ? 1 : 0));
                }
            }
        }
        dir *= -1;
        col -= 2;
    }

    const totalCw = spec.blocks * (spec.dataPerBlock + spec.ecPerBlock);
    if (bits.length < totalCw * 8) return null;
    const rawCw = new Uint8Array(totalCw);
    for (let i = 0; i < totalCw; i++) {
        let v = 0;
        for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
        rawCw[i] = v;
    }

    // De-interleave data bytes across EC blocks
    const dataCw = [];
    for (let blk = 0; blk < spec.blocks; blk++) {
        for (let i = 0; i < spec.dataPerBlock; i++) {
            dataCw.push(rawCw[i * spec.blocks + blk]);
        }
    }

    const dataBits = [];
    for (const byteVal of dataCw) {
        for (let b = 7; b >= 0; b--) dataBits.push((byteVal >> b) & 1);
    }
    const readBits = (pos, len) => {
        let v = 0;
        for (let i = 0; i < len; i++) v = (v << 1) | dataBits[pos + i];
        return v;
    };

    const mode = readBits(0, 4);
    if (mode !== 0b0100) return null;
    const count = readBits(4, 8);
    if (count <= 0 || 12 + count * 8 > dataBits.length) return null;
    const payloadBytes = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
        payloadBytes[i] = readBits(12 + i * 8, 8);
    }
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes);
    } catch {
        return null;
    }
}

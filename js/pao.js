// Pure PAO parsing, formatting, validation, chunk geometry, and Anki export parsing

export function parsePaoList(text) {
    const map = {};
    if (!text) return map;
    text.split(/[\n;]/).forEach((rawLine) => {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) return;
        const m = line.match(/^(\d+)\s*[-:,\t ]\s*(.+)$/);
        if (m) {
            const k = m[1];
            const v = m[2].trim();
            if (v) map[k] = v;
        } else {
            const parts = line.split(/-(.+)/);
            if (parts.length >= 2) {
                const k = parts[0].trim();
                const v = parts[1].trim();
                if (/^\d+$/.test(k) && v) map[k] = v;
            }
        }
    });
    return map;
}

export function formatPaoList(map) {
    const entries = Object.entries(map || {});
    const twos = entries
        .filter(([k]) => k.length === 2)
        .sort(([a], [b]) => Number(a) - Number(b));
    const threes = entries
        .filter(([k]) => k.length === 3)
        .sort(([a], [b]) => Number(a) - Number(b));
    return [...twos, ...threes].map(([k, v]) => `${k} - ${v}`).join("\n");
}

export function getGroupSizeForMode(mode) {
    return mode === "323" ? 8 : 6;
}

export function getPAOLengthsForMode(mode) {
    return mode === "323" ? { p: 3, a: 2, o: 3 } : { p: 2, a: 2, o: 2 };
}

export function getModeForPos(oneBasedPos, paoRangeMode, rangeCrossover) {
    if (paoRangeMode === "222") return "222";
    if (paoRangeMode === "323") return "323";
    return oneBasedPos - 1 < rangeCrossover ? "222" : "323";
}

export function validatePaoLists(p, a, o) {
    const allKeys = (m) => Object.keys(m || {});
    const keysByLen = (m, len) => allKeys(m).filter((k) => k.length === len);

    const pHas2 = keysByLen(p, 2).length > 0;
    const pHas3 = keysByLen(p, 3).length > 0;
    const oHas2 = keysByLen(o, 2).length > 0;
    const oHas3 = keysByLen(o, 3).length > 0;
    const aHas2 = keysByLen(a, 2).length > 0;

    const req2 = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, "0"));
    const req3 = Array.from({ length: 1000 }, (_, i) => String(i).padStart(3, "0"));
    const req2Set = new Set(req2);
    const req3Set = new Set(req3);

    const validate = (map, required, reqSet, keyLen) => {
        const present = allKeys(map).filter((k) => k.length === keyLen);
        const presentSet = new Set(present);
        const missing = required.filter((k) => !presentSet.has(k));
        const extra = present.filter((k) => !reqSet.has(k));
        const blankTerms = present.filter((k) => !String(map[k] || "").trim());
        return {
            ok: missing.length === 0 && extra.length === 0 && blankTerms.length === 0,
            missing,
            extra,
            blankTerms,
        };
    };

    const ok = (cond, map, req, reqSet, keyLen) =>
        cond ? validate(map, req, reqSet, keyLen) : null;

    return {
        person2: ok(pHas2, p, req2, req2Set, 2),
        person3: ok(pHas3, p, req3, req3Set, 3),
        action: aHas2 ? validate(a, req2, req2Set, 2) : null,
        object2: ok(oHas2, o, req2, req2Set, 2),
        object3: ok(oHas3, o, req3, req3Set, 3),
        has2: pHas2 || oHas2 || aHas2,
        has3: pHas3 || oHas3,
    };
}

export function paoIssuesFor(result, label, required) {
    if (!result || result.ok) return [];
    const bits = [];
    if (result.missing && result.missing.length) {
        const sample = result.missing
            .slice(0, 8)
            .map((k) => `\`${k}\``)
            .join(", ");
        const more =
            result.missing.length > 8 ? ` (+${result.missing.length - 8} more)` : "";
        bits.push(
            `${label} textarea doesn't have terms ${required} — missing ${result.missing.length} key${
                result.missing.length === 1 ? "" : "s"
            }: ${sample}${more}`,
        );
    }
    if (result.extra && result.extra.length) {
        const sample = result.extra
            .slice(0, 8)
            .map((k) => `\`${k}\``)
            .join(", ");
        bits.push(
            `${label} textarea has ${result.extra.length} unexpected key${
                result.extra.length === 1 ? "" : "s"
            }: ${sample}`,
        );
    }
    if (result.blankTerms && result.blankTerms.length) {
        bits.push(
            `${label} textarea has ${result.blankTerms.length} blank term${
                result.blankTerms.length === 1 ? "" : "s"
            }`,
        );
    }
    return bits;
}

export function extractImgFilename(htmlStr) {
    if (!htmlStr) return null;
    let s = htmlStr.trim();
    if (s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1);
    s = s.replace(/""/g, '"');
    const idx = s.indexOf('src="');
    if (idx === -1) return null;
    const start = idx + 5;
    const end = s.indexOf('"', start);
    if (end === -1) return null;
    const src = s.substring(start, end);
    if (!src || src.trim() === "") return null;
    return src.trim();
}

export function parseAnkiTxt(text) {
    const result = {};
    if (!text) return result;
    const lines = text.split("\n");
    for (const line of lines) {
        if (line.startsWith("#") || !line.trim()) continue;
        const cols = line.split("\t");
        if (cols.length < 3) continue;
        const numRaw = cols[0].trim();
        if (!numRaw || numRaw === "-") continue;

        const hasAction = cols.length >= 6;
        const personImgHtml = hasAction ? cols[4] || "" : cols[3] || "";
        const objectImgHtml = hasAction ? cols[5] || "" : cols[4] || "";

        const personSrc = extractImgFilename(personImgHtml);
        const objectSrc = extractImgFilename(objectImgHtml);
        const personName = (cols[1] || "").trim();
        const objectName = (hasAction ? cols[3] : cols[2] || "").trim();

        const num2 = numRaw.padStart(2, "0");
        const num3 = numRaw.padStart(3, "0");
        const entry = { personSrc, objectSrc, personName, objectName };
        result[numRaw] = entry;
        result[num2] = entry;
        result[num3] = entry;
    }
    return result;
}

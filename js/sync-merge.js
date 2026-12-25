// Smart merge for Cloud Sync pulls — combines local and remote progress without losing reviews or daily digits.

export function mergeRemoteSettings(local = {}, remote = {}) {
    const cleanRemote = { ...remote };
    delete cleanRemote._syncedAt;
    const merged = { ...local, ...cleanRemote };

    // srsData: for each card position take the one with more reviews;
    // on a tie keep the one with the later dueDate (more progressed).
    const localSrs = local.srsData || {};
    const remoteSrs = cleanRemote.srsData || {};
    const mergedSrs = { ...localSrs };
    for (const [pos, rc] of Object.entries(remoteSrs)) {
        const lc = localSrs[pos];
        if (!lc) {
            mergedSrs[pos] = rc;
        } else if (
            rc.reviews > lc.reviews ||
            (rc.reviews === lc.reviews && rc.dueDate > lc.dueDate)
        ) {
            mergedSrs[pos] = rc;
        }
    }
    merged.srsData = mergedSrs;

    // dailyStats: take max per day so no digits get lost
    const localDStats = local.dailyStats || {};
    const remoteDStats = cleanRemote.dailyStats || {};
    const mergedDStats = { ...localDStats };
    for (const [date, cnt] of Object.entries(remoteDStats)) {
        mergedDStats[date] = Math.max(mergedDStats[date] || 0, cnt);
    }
    merged.dailyStats = mergedDStats;

    // posTypedDates: keep the most recent date for each position
    const localPTD = local.posTypedDates || {};
    const remotePTD = cleanRemote.posTypedDates || {};
    const mergedPTD = { ...localPTD };
    for (const [pos, date] of Object.entries(remotePTD)) {
        if (!mergedPTD[pos] || date > mergedPTD[pos]) {
            mergedPTD[pos] = date;
        }
    }
    merged.posTypedDates = mergedPTD;

    // studyBlockData: keep whichever side has more reviews recorded;
    // on a tie, keep the later dueDate.
    const localSBD = local.studyBlockData || {};
    const remoteSBD = cleanRemote.studyBlockData || {};
    const mergedSBD = { ...localSBD };
    for (const [bn, rb] of Object.entries(remoteSBD)) {
        const lb = localSBD[bn];
        if (!lb) {
            mergedSBD[bn] = rb;
        } else if (
            (rb.reviews || 0) > (lb.reviews || 0) ||
            ((rb.reviews || 0) === (lb.reviews || 0) && rb.dueDate > lb.dueDate)
        ) {
            mergedSBD[bn] = rb;
        }
    }
    merged.studyBlockData = mergedSBD;

    // Preserve maxTypedChunkPos high-water mark across devices
    if (
        typeof local.maxTypedChunkPos === "number" ||
        typeof cleanRemote.maxTypedChunkPos === "number"
    ) {
        merged.maxTypedChunkPos = Math.max(
            typeof local.maxTypedChunkPos === "number" ? local.maxTypedChunkPos : -1,
            typeof cleanRemote.maxTypedChunkPos === "number" ? cleanRemote.maxTypedChunkPos : -1,
        );
    }

    // If remote has ankiImages use those; otherwise keep local
    if (!merged.ankiImages || !Object.keys(merged.ankiImages).length) {
        merged.ankiImages = local.ankiImages || {};
    }
    if (!merged.ankiImages2 || !Object.keys(merged.ankiImages2).length) {
        merged.ankiImages2 = local.ankiImages2 || {};
    }

    return merged;
}

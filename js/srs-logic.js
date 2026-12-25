// Pure SRS, Study Block severity scheduling, date boundary, and stats calculations

export const SEV_W_AGAIN = 2;
export const SEV_W_HARD = 1;
export const SEV_W_GOOD = 0;
export const SEV_W_EASY = 0;
export const SEV_THRESH_EASY = 0;
export const SEV_THRESH_GOOD = 0.08;
export const SEV_THRESH_HARD = 0.25;

export function formatLocalDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function srsToday(dayOffsetHours = 4, now = new Date()) {
    const shifted = new Date(now.getTime() - dayOffsetHours * 3600000);
    return formatLocalDate(shifted);
}

export function srsDaysFromNow(n, dayOffsetHours = 4, now = new Date()) {
    const shifted = new Date(now.getTime() - dayOffsetHours * 3600000);
    shifted.setDate(shifted.getDate() + n);
    return formatLocalDate(shifted);
}

export function statsAddDays(dateKey, n) {
    const d = new Date(dateKey + "T00:00:00");
    d.setDate(d.getDate() + n);
    return formatLocalDate(d);
}

/**
 * Pure block severity rescheduling.
 * Returns { nextBlock, ratingLabel, severity }.
 */
export function computeBlockSeverityReschedule(
    bd,
    ratings = {},
    chunkCount = 25,
    todayStr,
    daysFromNowFn,
) {
    let totalPoints = 0;
    let againCount = 0;
    for (const posStr in ratings) {
        const r = ratings[posStr];
        if (r === 1) {
            totalPoints += SEV_W_AGAIN;
            againCount++;
        } else if (r === 2) {
            totalPoints += SEV_W_HARD;
        }
    }
    const safeChunkCount = Math.max(1, chunkCount);
    const severity = Math.min(1, totalPoints / (2 * safeChunkCount));
    const isFirst = (bd.reviews || 0) === 0;
    const isAgain = severity >= SEV_THRESH_HARD;

    let interval = bd.interval || 1;
    let easeFactor = bd.easeFactor || 2.5;
    let ratingLabel;

    if (isAgain) {
        interval = 1;
        easeFactor = Math.max(1.3, easeFactor - 0.2);
        ratingLabel = "Again";
    } else if (againCount > 0 || severity >= SEV_THRESH_GOOD) {
        // Any single Again blackout prevents a Good/Easy rating so a broken
        // locus can't hide inside an otherwise-clean block and get pushed out weeks.
        interval = isFirst ? 1 : Math.max(1, Math.round(interval * 1.2));
        easeFactor = Math.max(1.3, easeFactor - 0.15);
        ratingLabel = "Hard";
    } else if (severity > SEV_THRESH_EASY) {
        interval = isFirst ? 1 : Math.max(1, Math.round(interval * easeFactor));
        ratingLabel = "Good";
    } else {
        interval = isFirst ? 1 : Math.max(1, Math.round(interval * easeFactor * 1.3));
        easeFactor = Math.min(4.0, easeFactor + 0.15);
        ratingLabel = "Easy";
    }

    const dueDate = isAgain ? todayStr : daysFromNowFn(interval);
    return {
        nextBlock: {
            ...bd,
            interval,
            easeFactor,
            dueDate,
            reviews: (bd.reviews || 0) + 1,
        },
        ratingLabel,
        severity,
        againCount,
    };
}

/**
 * Returns chunk positions with recorded lapses (> 0), sorted by most lapses first.
 */
export function getWeakSpotPositions(srsData = {}) {
    return Object.entries(srsData)
        .filter(([, card]) => card && (card.lapses || 0) > 0)
        .map(([posStr, card]) => ({ pos: Number(posStr), lapses: card.lapses }))
        .sort((a, b) => b.lapses - a.lapses || a.pos - b.pos);
}

function diffDays(earlierIso, laterIso) {
    const a = new Date(earlierIso + "T00:00:00");
    const b = new Date(laterIso + "T00:00:00");
    return Math.max(0, Math.round((b - a) / 86400000));
}

/**
 * Sort due study blocks for the checklist.
 * Modes:
 *   "order"    — ascending block number (1, 2, 3…)
 *   "overdue"  — most days overdue first, grouping neighbouring blocks due within 2 days of each other
 *   "relative" — highest relative overdueness ((daysOverdue + 1) / interval) first,
 *                grouping neighbouring blocks in a similar urgency band
 */
export function sortDueBlocks(studyBlockData = {}, todayStr, mode = "relative") {
    const due = [];
    for (const bnStr in studyBlockData) {
        const bn = parseInt(bnStr, 10);
        const bd = studyBlockData[bnStr];
        if (bd && bd.dueDate <= todayStr) due.push(bn);
    }
    due.sort((a, b) => a - b);
    if (mode === "order" || due.length <= 1) return due;

    const metrics = new Map();
    for (const bn of due) {
        const bd = studyBlockData[bn];
        const daysOverdue = diffDays(bd.dueDate, todayStr);
        const interval = Math.max(1, bd.interval || 1);
        const rel = (daysOverdue + 1) / interval;
        metrics.set(bn, { daysOverdue, rel, dueDate: bd.dueDate });
    }

    // Partition into contiguous runs of similarly urgent neighbours so a giant
    // backlog doesn't collapse into one [1..N] run, while genuine adjacent
    // blocks still stay together for continuous palace walkthroughs.
    const runs = [];
    let currentRun = [due[0]];
    for (let i = 1; i < due.length; i++) {
        const prev = due[i - 1];
        const curr = due[i];
        const mPrev = metrics.get(prev);
        const mCurr = metrics.get(curr);
        const isNeighbour = curr === prev + 1;
        const closeInDays = Math.abs(mCurr.daysOverdue - mPrev.daysOverdue) <= 2;
        const closeInRel =
            mode !== "relative" ||
            Math.max(mCurr.rel, mPrev.rel) / Math.max(0.0001, Math.min(mCurr.rel, mPrev.rel)) <= 2.5;

        if (isNeighbour && closeInDays && closeInRel) {
            currentRun.push(curr);
        } else {
            runs.push(currentRun);
            currentRun = [curr];
        }
    }
    runs.push(currentRun);

    const scoreRun = (run) => {
        let bestPrimary = -1;
        let maxOverdue = -1;
        for (const bn of run) {
            const m = metrics.get(bn);
            const p = mode === "relative" ? m.rel : m.daysOverdue;
            if (p > bestPrimary) bestPrimary = p;
            if (m.daysOverdue > maxOverdue) maxOverdue = m.daysOverdue;
        }
        return { bestPrimary, maxOverdue, startBn: run[0] };
    };

    runs.sort((a, b) => {
        const sa = scoreRun(a);
        const sb = scoreRun(b);
        if (sb.bestPrimary !== sa.bestPrimary) return sb.bestPrimary - sa.bestPrimary;
        if (sb.maxOverdue !== sa.maxOverdue) return sb.maxOverdue - sa.maxOverdue;
        return sa.startBn - sb.startBn;
    });

    return runs.flat();
}

/**
 * Pick the next due block to auto-load after completing `fromBn`, following the
 * active checklist sort order (and keeping neighbouring runs intact).
 */
export function pickNextDueBlock(studyBlockData = {}, todayStr, fromBn, mode = "relative") {
    const sorted = sortDueBlocks(studyBlockData, todayStr, mode);
    if (!sorted.length) return null;

    const idx = sorted.indexOf(fromBn);
    if (idx !== -1) {
        if (sorted.length === 1) return null;
        return sorted[(idx + 1) % sorted.length];
    }

    // `fromBn` was just finished (no longer due). If its immediate neighbour
    // `fromBn + 1` is still due and in the checklist, continue straight into it
    // only in "order" mode or if it's already at the top; otherwise follow the
    // top of the sorted checklist.
    if (mode === "order") {
        const nextAfter = sorted.find((bn) => bn > fromBn);
        return nextAfter !== undefined ? nextAfter : null;
    }
    return sorted[0];
}

/**
 * Pure SM-2 update for a standalone SRS card (not delegated to a studyBlock).
 * Mutates a cloned card and returns it.
 */
export function computeSm2CardUpdate(card, rating, todayStr, daysFromNowFn) {
    const next = { ...card };
    const inReviewState =
        next.interval > 0 && (next.step === undefined || next.step < 0);
    const originalDueDate = next.dueDate;
    next.reviews = (next.reviews || 0) + 1;

    if (inReviewState) {
        if (rating === 1) {
            next.lapses = (next.lapses || 0) + 1;
            next.easeFactor = Math.max(1.3, next.easeFactor - 0.2);
            next.interval = 0;
            next.step = 0;
            next.dueDate = todayStr;
        } else if (rating === 2) {
            next.interval = Math.max(1, Math.round(next.interval * 1.2));
            next.easeFactor = Math.max(1.3, next.easeFactor - 0.15);
            next.dueDate = daysFromNowFn(next.interval);
        } else if (rating === 3) {
            next.interval = Math.max(1, Math.round(next.interval * next.easeFactor));
            next.dueDate = daysFromNowFn(next.interval);
        } else {
            next.interval = Math.round(next.interval * next.easeFactor * 1.3);
            next.easeFactor = Math.min(4.0, next.easeFactor + 0.15);
            next.dueDate = daysFromNowFn(Math.max(1, next.interval));
        }
    } else {
        if (rating === 1) {
            next.lapses = (next.lapses || 0) + 1;
            next.easeFactor = Math.max(1.3, next.easeFactor - 0.2);
        }
        next.step = 0;
        next.interval = 0;
        next.dueDate = todayStr;
    }

    // Cap "review ahead": never push a not-yet-due review card further out
    if (
        next.interval > 0 &&
        (next.step === undefined || next.step < 0) &&
        next.dueDate > originalDueDate &&
        originalDueDate > todayStr
    ) {
        next.dueDate = originalDueDate;
    }

    return next;
}

export function computeCurrentStreak(dailyStats, dailyGoalByDate, defaultGoal, todayStr) {
    let streak = 0;
    let dateKey = todayStr;
    let first = true;
    let safety = 0;
    while (safety++ < 3650) {
        const count = dailyStats[dateKey] || 0;
        const goalKey = dailyGoalByDate[dateKey] || defaultGoal;
        if (count >= goalKey) {
            streak++;
        } else if (!first) {
            break;
        }
        first = false;
        dateKey = statsAddDays(dateKey, -1);
    }
    return streak;
}

export function computeLongestStreak(dailyStats, dailyGoalByDate, defaultGoal) {
    const dates = Object.keys(dailyStats || {})
        .filter((k) => dailyStats[k] >= (dailyGoalByDate[k] || defaultGoal))
        .sort();
    let longest = 0;
    let current = 0;
    let prevKey = null;
    for (const key of dates) {
        if (prevKey && statsAddDays(prevKey, 1) === key) current++;
        else current = 1;
        longest = Math.max(longest, current);
        prevKey = key;
    }
    return longest;
}

export function computeBestDay(dailyStats) {
    let best = 0;
    let bestDate = "";
    for (const [k, v] of Object.entries(dailyStats || {})) {
        if (v > best) {
            best = v;
            bestDate = k;
        }
    }
    return { best, bestDate };
}

export function computeDailyAverage(dailyStats) {
    const counts = Object.values(dailyStats || {}).filter((v) => v > 0);
    if (!counts.length) return 0;
    const total = counts.reduce((a, b) => a + b, 0);
    return Math.round(total / counts.length);
}

export function computeDaysLearnedPct(dailyStats, todayStr) {
    const keys = Object.keys(dailyStats || {})
        .filter((k) => dailyStats[k] > 0)
        .sort();
    if (!keys.length) return 0;
    const first = new Date(keys[0] + "T00:00:00");
    const today = new Date(todayStr + "T00:00:00");
    const totalDays = Math.max(1, Math.round((today - first) / 86400000) + 1);
    return Math.round((keys.length / totalDays) * 100);
}

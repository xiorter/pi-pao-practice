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

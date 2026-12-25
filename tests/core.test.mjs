import test from "node:test";
import assert from "node:assert/strict";

import { PI_DIGITS } from "../js/pi-digits.js";
import { safeJsonParse } from "../js/storage.js";
import { escapeHtml, pcLerpColor, mixHex, isLocalDev } from "../js/dom-utils.js";
import {
    parsePaoList,
    formatPaoList,
    validatePaoLists,
    paoIssuesFor,
    getGroupSizeForMode,
    getPAOLengthsForMode,
    getModeForPos,
    extractImgFilename,
    parseAnkiTxt,
} from "../js/pao.js";
import {
    srsToday,
    srsDaysFromNow,
    statsAddDays,
    computeBlockSeverityReschedule,
    getWeakSpotPositions,
    sortDueBlocks,
    pickNextDueBlock,
    computeSm2CardUpdate,
    computeCurrentStreak,
    computeLongestStreak,
    computeBestDay,
    computeDailyAverage,
    computeDaysLearnedPct,
} from "../js/srs-logic.js";
import { mergeRemoteSettings } from "../js/sync-merge.js";

test("PI_DIGITS has 100,000 exact unrounded digits", () => {
    assert.equal(PI_DIGITS.length, 100000);
    assert.equal(PI_DIGITS.slice(0, 20), "14159265358979323846");
    assert.equal(PI_DIGITS.slice(761, 767), "999999"); // Feynman point
    assert.equal(PI_DIGITS.slice(9996, 10000), "5678"); // 10,000th digit is 8 (unrounded)
    assert.equal(PI_DIGITS.slice(99990, 100000), "5493624646"); // 100,000th digit is 6
});

test("safeJsonParse recovers gracefully from invalid JSON", () => {
    assert.deepEqual(safeJsonParse('{"a":1}', {}), { a: 1 });
    assert.deepEqual(safeJsonParse("{bad json", { fallback: true }), { fallback: true });
    assert.deepEqual(safeJsonParse("", []), []);
    assert.equal(safeJsonParse(null, null), null);
});

test("dom-utils: escapeHtml, color math, and isLocalDev", () => {
    assert.equal(escapeHtml('<img src="x" onerror=\'alert(1)\'>&'), "&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt;&amp;");
    assert.equal(pcLerpColor("#000000", "#ffffff", 0.5), "rgb(128,128,128)");
    assert.equal(mixHex("#ffffff", "#000000", 0.5), "#808080");
    assert.equal(isLocalDev("localhost"), true);
    assert.equal(isLocalDev("192.168.1.42"), true);
    assert.equal(isLocalDev("xiorter.github.io"), false);
});

test("PAO parsing, formatting, validation, and mode boundaries", () => {
    const parsed = parsePaoList("# comment\n00 - Zeus\n01:Hera; 002\tPoseidon\n03 Apollo");
    assert.deepEqual(parsed, { "00": "Zeus", "01": "Hera", "002": "Poseidon", "03": "Apollo" });

    const formatted = formatPaoList({ "002": "Poseidon", "01": "Hera", "00": "Zeus" });
    assert.equal(formatted, "00 - Zeus\n01 - Hera\n002 - Poseidon");

    // Complete 00-99 set validates cleanly
    const full2 = {};
    for (let i = 0; i < 100; i++) full2[String(i).padStart(2, "0")] = `Item ${i}`;
    const validRes = validatePaoLists(full2, full2, full2);
    assert.equal(validRes.person2.ok, true);
    assert.equal(validRes.person3, null);
    assert.equal(validRes.action.ok, true);
    assert.equal(validRes.object2.ok, true);

    // Missing key detected
    const incomplete = { ...full2 };
    delete incomplete["42"];
    const badRes = validatePaoLists(incomplete, full2, full2);
    assert.equal(badRes.person2.ok, false);
    assert.deepEqual(badRes.person2.missing, ["42"]);
    assert.ok(paoIssuesFor(badRes.person2, "Person (2-digit)", "00-99")[0].includes("`42`"));

    // Mode crossover
    assert.equal(getGroupSizeForMode("222"), 6);
    assert.equal(getGroupSizeForMode("323"), 8);
    assert.deepEqual(getPAOLengthsForMode("323"), { p: 3, a: 2, o: 3 });
    assert.equal(getModeForPos(1000, "both", 1000), "222");
    assert.equal(getModeForPos(1001, "both", 1000), "323");
    assert.equal(getModeForPos(1500, "222", 1000), "222");
    assert.equal(getModeForPos(1, "323", 1000), "323");
});

test("Anki image filename extraction and txt parsing", () => {
    assert.equal(extractImgFilename('"<img src=""o\'reilly.jpg"">"'), "o'reilly.jpg");
    assert.equal(extractImgFilename('<img src="zeus.png">'), "zeus.png");
    assert.equal(extractImgFilename(""), null);

    const txt = [
        "#separator:tab",
        '07\tBond\tWalther\t"<img src=""bond.jpg"">"\t"<img src=""ppk.png"">"',
        '042\tDouglas\tWriting\tTowel\t"<img src=""douglas.jpg"">"\t"<img src=""towel.jpg"">"',
    ].join("\n");
    const map = parseAnkiTxt(txt);
    assert.equal(map["07"].personSrc, "bond.jpg");
    assert.equal(map["07"].objectSrc, "ppk.png");
    assert.equal(map["042"].personName, "Douglas");
    assert.equal(map["042"].objectName, "Towel");
    assert.equal(map["042"].objectSrc, "towel.jpg");
});

test("SRS day boundary offset rolls late-night hours to previous day", () => {
    const twoAm = new Date(2026, 5, 10, 2, 30, 0); // June 10, 02:30 local
    assert.equal(srsToday(4, twoAm), "2026-06-09");
    assert.equal(srsToday(0, twoAm), "2026-06-10");
    assert.equal(srsDaysFromNow(2, 4, twoAm), "2026-06-11");
    assert.equal(statsAddDays("2026-06-30", 1), "2026-07-01");
});

test("Study block severity rescheduling keeps Again due today even on later reviews", () => {
    const today = "2026-06-10";
    const daysFromNow = (n) => statsAddDays(today, n);

    // 7 Again ratings out of 25 chunks -> totalPoints=14, severity=14/50=0.28 >= 0.25 (Again)
    const ratings = { 0: 1, 6: 1, 12: 1, 18: 1, 24: 1, 30: 1, 36: 1 };
    const { nextBlock, ratingLabel } = computeBlockSeverityReschedule(
        { interval: 10, easeFactor: 2.5, reviews: 3, dueDate: today },
        ratings,
        25,
        today,
        daysFromNow,
    );
    assert.equal(ratingLabel, "Again");
    assert.equal(nextBlock.dueDate, today);
    assert.equal(nextBlock.interval, 1);
    assert.equal(nextBlock.easeFactor, 2.3);
    assert.equal(nextBlock.reviews, 4);

    // Single Again blackout in a 25-chunk block must NOT be rated Good/Easy -> Hard
    const singleAgain = computeBlockSeverityReschedule(
        { interval: 10, easeFactor: 2.5, reviews: 2, dueDate: today },
        { 48: 1 },
        25,
        today,
        daysFromNow,
    );
    assert.equal(singleAgain.ratingLabel, "Hard");
    assert.equal(singleAgain.againCount, 1);
    assert.equal(singleAgain.nextBlock.interval, 12); // round(10 * 1.2)
    assert.equal(singleAgain.nextBlock.easeFactor, 2.35);

    // Zero mistakes on mature block -> Easy
    const easy = computeBlockSeverityReschedule(
        { interval: 10, easeFactor: 2.5, reviews: 2, dueDate: today },
        {},
        25,
        today,
        daysFromNow,
    );
    assert.equal(easy.ratingLabel, "Easy");
    assert.equal(easy.nextBlock.interval, 33); // round(10 * 2.5 * 1.3)
    assert.equal(easy.nextBlock.dueDate, statsAddDays(today, 33));
    assert.equal(easy.nextBlock.easeFactor, 2.65);
});

test("getWeakSpotPositions returns lapsed chunks sorted by most lapses", () => {
    const weak = getWeakSpotPositions({
        0: { lapses: 0 },
        6: { lapses: 2 },
        12: { lapses: 5 },
        18: { lapses: 2 },
    });
    assert.deepEqual(weak, [
        { pos: 12, lapses: 5 },
        { pos: 6, lapses: 2 },
        { pos: 18, lapses: 2 },
    ]);
});

test("sortDueBlocks supports order, overdue (grouped), and relative (grouped)", () => {
    const today = "2026-06-20";
    const blocks = {
        // Mature early blocks, 6 days overdue (rel = 7/60 = 0.117)
        0: { dueDate: "2026-06-14", interval: 60 },
        1: { dueDate: "2026-06-14", interval: 60 },
        // Mid block, 15 days overdue (rel = 16/30 = 0.533)
        10: { dueDate: "2026-06-05", interval: 30 },
        // Adjacent newer blocks, 4 days overdue with short interval (rel = 5/2 = 2.5 & 5/3 = 1.67)
        20: { dueDate: "2026-06-16", interval: 2 },
        21: { dueDate: "2026-06-16", interval: 3 },
        // Immediate neighbour of 21, but mature & barely due -> should NOT get dragged into [20, 21]
        22: { dueDate: "2026-06-20", interval: 40 },
        // Future block (not due)
        30: { dueDate: "2026-06-25", interval: 10 },
    };

    assert.deepEqual(sortDueBlocks(blocks, today, "order"), [0, 1, 10, 20, 21, 22]);
    assert.deepEqual(sortDueBlocks(blocks, today, "overdue"), [10, 0, 1, 20, 21, 22]);
    assert.deepEqual(sortDueBlocks(blocks, today, "relative"), [20, 21, 10, 0, 1, 22]);

    // Completing block 20 (now rescheduled to future) should auto-load neighbour 21 next
    const after20 = { ...blocks, 20: { dueDate: "2026-06-22", interval: 2 } };
    assert.equal(pickNextDueBlock(after20, today, 20, "relative"), 21);
    // Completing block 21 should move to next most urgent block (10)
    const after21 = { ...after20, 21: { dueDate: "2026-06-24", interval: 4 } };
    assert.equal(pickNextDueBlock(after21, today, 21, "relative"), 10);
});

test("SM-2 card rating respects review-ahead cap", () => {
    const today = "2026-06-10";
    const daysFromNow = (n) => statsAddDays(today, n);

    // Card not due until 2026-06-20, rated Easy early -> dueDate stays capped at 2026-06-20
    const futureCard = { interval: 10, easeFactor: 2.5, dueDate: "2026-06-20", reviews: 3, lapses: 0, step: -1 };
    const ratedEarly = computeSm2CardUpdate(futureCard, 4, today, daysFromNow);
    assert.equal(ratedEarly.dueDate, "2026-06-20");

    // Overdue card rated Good -> moves forward normally
    const overdueCard = { interval: 10, easeFactor: 2.5, dueDate: "2026-06-05", reviews: 3, lapses: 0, step: -1 };
    const ratedOverdue = computeSm2CardUpdate(overdueCard, 3, today, daysFromNow);
    assert.equal(ratedOverdue.dueDate, statsAddDays(today, 25));
});

test("Stats streak, best day, daily average, and days learned", () => {
    const dailyStats = {
        "2026-06-07": 400,
        "2026-06-08": 450,
        "2026-06-09": 500,
        "2026-06-10": 100, // today still in progress
    };
    const goals = { "2026-06-07": 400, "2026-06-08": 400, "2026-06-09": 400, "2026-06-10": 400 };
    assert.equal(computeCurrentStreak(dailyStats, goals, 400, "2026-06-10"), 3);
    assert.equal(computeLongestStreak(dailyStats, goals, 400), 3);
    assert.deepEqual(computeBestDay(dailyStats), { best: 500, bestDate: "2026-06-09" });
    assert.equal(computeDailyAverage(dailyStats), 363);
    assert.equal(computeDaysLearnedPct(dailyStats, "2026-06-10"), 100);
});

test("Cloud Sync merge preserves local progress when remote is stale", () => {
    const local = {
        srsData: {
            0: { reviews: 4, dueDate: "2026-06-20" },
            6: { reviews: 1, dueDate: "2026-06-11" },
        },
        studyBlockData: {
            0: { reviews: 3, dueDate: "2026-06-20", interval: 10 },
        },
        dailyStats: { "2026-06-10": 320 },
        posTypedDates: { 0: "2026-06-10" },
        maxTypedChunkPos: 240,
        ankiImages: { "00": { personSrc: "a.jpg" } },
    };
    const remote = {
        _syncedAt: 123456,
        srsData: {
            0: { reviews: 2, dueDate: "2026-06-12" }, // older than local
            6: { reviews: 1, dueDate: "2026-06-15" }, // tie on reviews, later dueDate -> remote wins
        },
        studyBlockData: {
            0: { reviews: 2, dueDate: "2026-06-12", interval: 4 }, // stale snapshot
        },
        dailyStats: { "2026-06-10": 200, "2026-06-09": 400 },
        posTypedDates: { 0: "2026-06-08", 6: "2026-06-09" },
        maxTypedChunkPos: 180,
        ankiImages: {},
    };

    const merged = mergeRemoteSettings(local, remote);
    assert.equal(merged._syncedAt, undefined);
    assert.equal(merged.srsData[0].reviews, 4);
    assert.equal(merged.srsData[6].dueDate, "2026-06-15");
    assert.equal(merged.studyBlockData[0].reviews, 3);
    assert.equal(merged.studyBlockData[0].dueDate, "2026-06-20");
    assert.equal(merged.dailyStats["2026-06-10"], 320);
    assert.equal(merged.dailyStats["2026-06-09"], 400);
    assert.equal(merged.posTypedDates[0], "2026-06-10");
    assert.equal(merged.posTypedDates[6], "2026-06-09");
    assert.equal(merged.maxTypedChunkPos, 240);
    assert.equal(merged.ankiImages["00"].personSrc, "a.jpg");
});

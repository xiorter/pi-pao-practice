// Incremental DOM renderer for #output digit groups.
// Avoids rebuilding the entire #output innerHTML on every keystroke.

import { PI_DIGITS } from "./pi-digits.js";

function buildGroupInnerHtml(chunk, absPos, testMode) {
    let inner = "";
    for (let j = 0; j < chunk.length; j++) {
        const d = chunk[j];
        if (testMode) {
            inner += `<span>${d}</span>`;
        } else {
            const cls = d === PI_DIGITS[absPos + j] ? "correct" : "incorrect";
            inner += `<span class="${cls}">${d}</span>`;
        }
    }
    return inner;
}

export function createOutputRenderer() {
    let lastSeqStart = -1;
    let lastTestMode = null;
    let lastGroups = [];

    function reset(outputDiv) {
        lastSeqStart = -1;
        lastTestMode = null;
        lastGroups = [];
        if (outputDiv) outputDiv.textContent = "";
    }

    function render({
        outputDiv,
        val,
        sequenceStartIndex,
        testMode,
        getModeForPos,
        getGroupSizeForMode,
    }) {
        if (!outputDiv) return;
        if (!val || val.length === 0) {
            reset(outputDiv);
            return;
        }

        // Partition val into digit groups
        const nextGroups = [];
        let valPos = 0;
        while (valPos < val.length) {
            const absPos = sequenceStartIndex + valPos;
            const gMode = getModeForPos(absPos + 1);
            const gSize = getGroupSizeForMode(gMode);
            const chunk = val.substr(valPos, gSize);
            nextGroups.push({ chunk, absPos });
            valPos += gSize;
        }

        const fullRebuild =
            lastSeqStart !== sequenceStartIndex ||
            lastTestMode !== testMode ||
            outputDiv.children.length !== lastGroups.length;

        if (fullRebuild) {
            const frag = document.createDocumentFragment();
            const newCache = [];
            for (let i = 0; i < nextGroups.length; i++) {
                const { chunk, absPos } = nextGroups[i];
                const span = document.createElement("span");
                span.className = "digit-group";
                span.innerHTML = buildGroupInnerHtml(chunk, absPos, testMode);
                frag.appendChild(span);
                newCache.push(chunk);
            }
            outputDiv.textContent = "";
            outputDiv.appendChild(frag);
            lastGroups = newCache;
            lastSeqStart = sequenceStartIndex;
            lastTestMode = testMode;
            return;
        }

        // Incremental patch: find first differing group
        let firstDiff = 0;
        const minLen = Math.min(lastGroups.length, nextGroups.length);
        while (firstDiff < minLen && lastGroups[firstDiff] === nextGroups[firstDiff].chunk) {
            firstDiff++;
        }

        // Remove surplus trailing group nodes (e.g. after backspace)
        while (outputDiv.children.length > nextGroups.length) {
            outputDiv.removeChild(outputDiv.lastElementChild);
        }

        // Patch existing nodes from firstDiff onward, append new ones
        const frag = document.createDocumentFragment();
        for (let i = firstDiff; i < nextGroups.length; i++) {
            const { chunk, absPos } = nextGroups[i];
            const inner = buildGroupInnerHtml(chunk, absPos, testMode);
            if (i < outputDiv.children.length) {
                outputDiv.children[i].innerHTML = inner;
            } else {
                const span = document.createElement("span");
                span.className = "digit-group";
                span.innerHTML = inner;
                frag.appendChild(span);
            }
        }
        if (frag.childNodes.length > 0) {
            outputDiv.appendChild(frag);
        }

        lastGroups = nextGroups.map((g) => g.chunk);
    }

    return { render, reset };
}

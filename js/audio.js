// Web Audio feedback synthesizer for typing digits

export const SCALES = {
    major: [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25],
    pentatonic: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25],
    harmonic: [261.63, 293.66, 311.13, 349.23, 392.0, 415.3, 493.88, 523.25],
};

let audioContext = null;

export function initAudioContext() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        audioContext = new AudioCtx();
        if (audioContext.state === "suspended") {
            const resume = () => {
                if (audioContext && audioContext.state === "suspended") {
                    audioContext.resume().catch(() => {});
                }
            };
            document.body.addEventListener("click", resume, { once: true });
            document.body.addEventListener("keydown", resume, { once: true });
        }
    } catch (e) {
        console.error("Web Audio API not supported", e);
    }
}

export function playNote({ inputLength, volume, currentScale, currentWaveform, currentPAOMode }) {
    if (!audioContext || volume === 0 || !SCALES[currentScale]) return;
    if (audioContext.state === "suspended") {
        audioContext.resume().catch(() => {});
    }
    const scaleNotes = SCALES[currentScale];
    const groupSize = currentPAOMode === "323" ? 8 : 6;
    let noteIndex = (inputLength - 1) % groupSize;
    if (noteIndex >= scaleNotes.length) noteIndex %= scaleNotes.length;

    const osc = audioContext.createOscillator();
    osc.type = currentWaveform || "sine";
    osc.frequency.setValueAtTime(scaleNotes[noteIndex], audioContext.currentTime);

    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(0.4 * volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001 * volume, audioContext.currentTime + 0.4);

    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.start();
    osc.stop(audioContext.currentTime + 0.4);
}

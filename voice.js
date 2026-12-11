import { categories, categoryFor, priorities, priorityFor } from "./rules.js";
import { suggestTriage } from "./ai.js";
import { REGISTERED_LOCATIONS } from "./campus-locations.js";

const DEVANAGARI_DIGITS = "०१२३४५६७८९";

const HINDI_KEYWORD_BRIDGE = [
    [/वाई[\s-]?फाई/g, " wifi "],
    [/इंटरनेट/g, " internet "],
    [/नेटवर्क/g, " network "],
    [/पानी/g, " paani water "],
    [/हॉस्टल/g, " hostel "],
    [/कमरा|रूम/g, " room "],
    [/मंजिल/g, " floor "],
    [/मेस/g, " mess "],
    [/खाना/g, " khana food "],
    [/उल्टी/g, " vomiting "],
    [/बीमार|तबीयत\s*खराब/g, " fell sick food "],
    [/बेहोश/g, " unconscious "],
    [/आग/g, " on fire "],
    [/धुआं|धुआँ/g, " smoke is coming from "],
    [/चिंगारी/g, " sparking "],
    [/बिजली/g, " bijli electricity "],
    [/स्विचबोर्ड/g, " switchboard "],
    [/लिफ्ट/g, " lift "],
    [/फंसा|फंस|फँस/g, " trapped in lift "],
    [/पंखा/g, " fan pankha "],
    [/प्रोजेक्टर/g, " projector "],
    [/प्रयोगशाला|लैब/g, " lab laboratory "],
    [/कंप्यूटर/g, " computer "],
    [/पुस्तकालय|लाइब्रेरी/g, " library "],
    [/परीक्षा/g, " exam "],
    [/एडमिट\s*कार्ड|हॉल\s*टिकट/g, " admit card "],
    [/फीस|शुल्क/g, " fees "],
    [/छात्रवृत्ति/g, " scholarship "],
    [/पोर्टल/g, " college portal "],
    [/आईडी\s*कार्ड/g, " id card "],
    [/बस\s*पास/g, " bus pass "],
    [/नल|टैप/g, " tap leaking "],
    [/नहीं\s*चल\s*रहा|काम\s*नहीं\s*कर\s*रहा|बंद\s*है/g, " stopped not working "],
    [/अर्जेंट\s*नहीं|जल्दी\s*नहीं/g, " not urgent "],
    [/तुरंत|अर्जेंट|आपात/g, " urgent "],
];

export const VOICE_LANGUAGES = [
    { code: "en-IN", label: "English (India)" },
    { code: "hi-IN", label: "Hindi (हिन्दी)" },
];

/**
 * Check whether browser Web Speech API (SpeechRecognition) is available.
 */
export function isSpeechRecognitionSupported() {
    if (typeof window === "undefined") return false;
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/**
 * Bridge Devanagari Hindi complaint terms into normalized ASCII equivalents for
 * rule evaluation without modifying what appears in the user's editable text field.
 */
export function normalizeVoiceForRules(rawText) {
    let text = String(rawText ?? "").replace(/[०-९]/g, ch => String(DEVANAGARI_DIGITS.indexOf(ch)));
    if (/[\u0900-\u097F]/.test(text)) {
        for (const [pattern, replacement] of HINDI_KEYWORD_BRIDGE) {
            text = text.replace(pattern, replacement);
        }
    }
    return text.replace(/\s+/g, " ").trim();
}

export function appendVoiceTranscript(existingText, spokenChunk) {
    const cleanChunk = String(spokenChunk ?? "").trim();
    if (!cleanChunk) return String(existingText ?? "");
    const base = String(existingText ?? "").trimEnd();
    if (!base) return cleanChunk;
    const needsSpace = !/[\s\n]$/.test(base);
    return base + (needsSpace ? " " : "") + cleanChunk;
}

function detectRegisteredLocationFromText(combinedNormalized, explicitLocation) {
    const cleanExplicit = String(explicitLocation ?? "").trim();
    if (cleanExplicit) {
        const matched = REGISTERED_LOCATIONS.find(l => l.label.toLowerCase() === cleanExplicit.toLowerCase() || l.code.toLowerCase() === cleanExplicit.toLowerCase());
        return matched
            ? { label: matched.label, code: matched.code }
            : { label: cleanExplicit, code: "" };
    }

    const lower = combinedNormalized.toLowerCase();
    // Exact room/lab code or registered facility match first (longest match wins)
    const sorted = [...REGISTERED_LOCATIONS].sort((a, b) => b.label.length - a.label.length);
    for (const loc of sorted) {
        if (lower.includes(loc.label.toLowerCase())) {
            return { label: loc.label, code: loc.code };
        }
    }
    const roomMatch = lower.match(/\b(?:room|lab(?:oratory)?)\s*([a-z]?\d{2,4}[a-z]?)\b/i);
    if (roomMatch) {
        const roomToken = roomMatch[1].toLowerCase();
        const byRoom = REGISTERED_LOCATIONS.find(l => l.label.toLowerCase().includes(roomToken));
        if (byRoom) return { label: byRoom.label, code: byRoom.code };
        return { label: `Room ${roomMatch[1].toUpperCase()}`, code: "" };
    }
    return { label: "", code: "" };
}

/**
 * Compute live advisory suggestions (category, priority, location, team) using
 * existing Campus Helpdesk rules & AI triage without submitting or modifying records.
 */
export async function suggestVoiceIntake({ subject = "", location = "", text = "" } = {}) {
    const bridged = normalizeVoiceForRules([subject, location, text].filter(Boolean).join(" "));
    if (!bridged) {
        return {
            hasContent: false,
            category: "",
            categoryLabel: "",
            priority: "",
            priorityLabel: "",
            suggestedTeam: "",
            suggestedLocation: String(location ?? "").trim(),
            suggestedLocationCode: "",
            handoffPreview: "",
        };
    }

    const category = categoryFor(bridged);
    const priority = priorityFor(bridged);
    const detectedLoc = detectRegisteredLocationFromText(bridged, location);
    const draft = await suggestTriage({
        subject: normalizeVoiceForRules(subject),
        location: detectedLoc.label || normalizeVoiceForRules(location),
        text: bridged,
    });

    return {
        hasContent: true,
        category,
        categoryLabel: categories[category]?.label ?? "Other",
        priority,
        priorityLabel: priorities[priority] ?? "Low",
        suggestedTeam: draft?.team ?? "",
        suggestedLocation: detectedLoc.label,
        suggestedLocationCode: detectedLoc.code,
        handoffPreview: draft?.handoff ?? "",
    };
}

/**
 * Create a lightweight Web Speech controller wrapper that safely falls back when
 * Web Speech is unavailable or fails, never auto-submitting forms.
 */
export function createSpeechController({ lang = "en-IN", onResult, onInterim, onStatus, onError, onEnd } = {}) {
    let recognition = null;
    let listening = false;
    let currentLang = lang;

    function isSupported() {
        return isSpeechRecognitionSupported();
    }

    function stop() {
        if (recognition && listening) {
            try { recognition.stop(); } catch { /* noop */ }
        }
        listening = false;
    }

    function start(nextLang) {
        if (nextLang) currentLang = nextLang;
        if (!isSpeechRecognitionSupported()) {
            onError?.("Voice input is not supported in this browser. Type your text directly instead.");
            return false;
        }
        if (listening) {
            stop();
            return false;
        }

        const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
        recognition = new Ctor();
        recognition.lang = currentLang;
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;

        listening = true;
        onStatus?.(`Listening (${currentLang})… Speak clearly.`);

        recognition.onresult = event => {
            let interim = "";
            let finalText = "";
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const transcript = event.results[i]?.[0]?.transcript ?? "";
                if (event.results[i].isFinal) finalText += transcript;
                else interim += transcript;
            }
            if (interim.trim()) onInterim?.(interim.trim());
            if (finalText.trim()) onResult?.(finalText.trim());
        };

        recognition.onerror = event => {
            listening = false;
            const code = event?.error || "unknown";
            const msg = code === "not-allowed" || code === "service-not-allowed"
                ? "Microphone permission was denied. You can continue typing normally."
                : code === "no-speech"
                    ? "No speech was heard. Try speaking again or type directly."
                    : "Voice recognition unavailable (" + code + "). Type directly as fallback.";
            onError?.(msg);
            onEnd?.();
        };

        recognition.onend = () => {
            listening = false;
            onEnd?.();
        };

        try {
            recognition.start();
            return true;
        } catch {
            listening = false;
            onError?.("Could not start microphone capture. Type directly instead.");
            onEnd?.();
            return false;
        }
    }

    return {
        isSupported,
        isListening: () => listening,
        setLang: nextLang => { currentLang = nextLang; },
        start,
        stop,
    };
}

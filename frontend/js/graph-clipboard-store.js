const CLIPBOARD_KEY = "qa-graph-clipboard-v1";
const MAX_AGE_MS = 1000 * 60 * 60 * 24;

export function saveGraphClipboard(payload) {
    if (!payload) {
        sessionStorage.removeItem(CLIPBOARD_KEY);
        return;
    }
    try {
        sessionStorage.setItem(CLIPBOARD_KEY, JSON.stringify({
            savedAt: Date.now(),
            payload,
        }));
    } catch {
        // Storage full or private mode — in-memory clipboard still works this session.
    }
}

export function loadGraphClipboard() {
    try {
        const raw = sessionStorage.getItem(CLIPBOARD_KEY);
        if (!raw) {
            return null;
        }
        const data = JSON.parse(raw);
        if (!data?.payload) {
            return null;
        }
        if (data.savedAt && Date.now() - data.savedAt > MAX_AGE_MS) {
            sessionStorage.removeItem(CLIPBOARD_KEY);
            return null;
        }
        return data.payload;
    } catch {
        return null;
    }
}

export function clearGraphClipboard() {
    sessionStorage.removeItem(CLIPBOARD_KEY);
}

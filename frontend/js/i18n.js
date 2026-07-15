/**
 * Internationalization for SYNTHETIX (vanilla ES modules).
 * Locales: JSON files in /locales/{code}.json
 * Usage: t('sidebar.newScope'), t('toast.scopeRenamed', { name: 'foo' })
 */

const LOCALE_META = {
    en: { label: "English", native: "English" },
    fr: { label: "French", native: "Français" },
};

const STORAGE_KEY = "qa-user-settings";

let currentLocale = "en";
/** @type {Record<string, unknown>} */
let messages = {};
/** @type {Record<string, unknown>} */
let fallbackMessages = {};

function readStoredLocale() {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
        return typeof raw.locale === "string" ? raw.locale : null;
    } catch {
        return null;
    }
}

function detectBrowserLocale() {
    const lang = (navigator.language || "en").slice(0, 2).toLowerCase();
    return LOCALE_META[lang] ? lang : "en";
}

async function fetchLocale(code) {
    if (!Object.prototype.hasOwnProperty.call(LOCALE_META, code)) {
        throw new Error(`Unsupported locale: ${code}`);
    }
    const safeCode = encodeURIComponent(code);
    const response = await fetch(`/locales/${safeCode}.json`, { cache: "no-cache" });
    if (!response.ok) {
        throw new Error(`Locale not found: ${code}`);
    }
    return response.json();
}

const UNSAFE_MERGE_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function deepMerge(base, override) {
    const out = { ...base };
    Object.entries(override || {}).forEach(([key, value]) => {
        if (UNSAFE_MERGE_KEYS.has(key)) {
            return;
        }
        if (
            value
            && typeof value === "object"
            && !Array.isArray(value)
            && base[key]
            && typeof base[key] === "object"
            && !Array.isArray(base[key])
        ) {
            out[key] = deepMerge(base[key], value);
        } else {
            out[key] = value;
        }
    });
    return out;
}

function resolvePath(dict, key) {
    const parts = key.split(".");
    let value = dict;
    for (const part of parts) {
        if (value == null || typeof value !== "object") {
            return undefined;
        }
        value = value[part];
    }
    return value;
}

function interpolate(template, params = {}) {
    return String(template).replace(/\{(\w+)\}/g, (_, token) => {
        if (Object.prototype.hasOwnProperty.call(params, token)) {
            return String(params[token]);
        }
        return `{${token}}`;
    });
}

export function getSupportedLocales() {
    return Object.entries(LOCALE_META).map(([code, meta]) => ({ code, ...meta }));
}

export function getLocale() {
    return currentLocale;
}

/**
 * Translate a dot-path key. Falls back to English, then fallback arg, then key.
 */
export function t(key, params = {}, fallback = "") {
    let value = resolvePath(messages, key);
    if (typeof value !== "string") {
        value = resolvePath(fallbackMessages, key);
    }
    if (typeof value !== "string") {
        return fallback || key;
    }
    return interpolate(value, params);
}

/**
 * Plural helper: keys like toast.items.one / toast.items.other
 */
export function tp(baseKey, count, params = {}) {
    const suffix = count === 1 ? "one" : "other";
    const key = `${baseKey}.${suffix}`;
    return t(key, { ...params, count }, t(baseKey, { ...params, count }, String(count)));
}

export function formatDate(value, options = {}) {
    const date = value instanceof Date ? value : new Date(value);
    return new Intl.DateTimeFormat(currentLocale, options).format(date);
}

export function formatNumber(value, options = {}) {
    return new Intl.NumberFormat(currentLocale, options).format(value);
}

export function applyI18nToDocument(root = document) {
    root.querySelectorAll("[data-i18n]").forEach((el) => {
        const key = el.getAttribute("data-i18n");
        if (key) {
            el.textContent = t(key);
        }
    });

    root.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
        const key = el.getAttribute("data-i18n-placeholder");
        if (key) {
            el.setAttribute("placeholder", t(key));
        }
    });

    root.querySelectorAll("[data-i18n-title]").forEach((el) => {
        const key = el.getAttribute("data-i18n-title");
        if (key) {
            el.setAttribute("title", t(key));
        }
    });

    root.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
        const key = el.getAttribute("data-i18n-aria-label");
        if (key) {
            el.setAttribute("aria-label", t(key));
        }
    });

    root.querySelectorAll("[data-i18n-html]").forEach((el) => {
        const key = el.getAttribute("data-i18n-html");
        if (key) {
            el.innerHTML = t(key);
        }
    });

    root.querySelectorAll("[data-i18n-tooltip]").forEach((el) => {
        const key = el.getAttribute("data-i18n-tooltip");
        if (key) {
            const text = t(key);
            el.setAttribute("data-tooltip", text);
            if (!el.hasAttribute("data-i18n-title")) {
                el.setAttribute("title", text);
            }
        }
    });
}

export async function setLocale(code, { persist = true, silent = false } = {}) {
    const next = LOCALE_META[code] ? code : "en";
    if (!fallbackMessages || !Object.keys(fallbackMessages).length) {
        fallbackMessages = await fetchLocale("en");
    }
    if (next === "en") {
        messages = fallbackMessages;
    } else {
        const localized = await fetchLocale(next);
        messages = deepMerge(fallbackMessages, localized);
    }
    currentLocale = next;
    document.documentElement.lang = next;
    if (persist) {
        try {
            const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
            raw.locale = next;
            localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
        } catch {
            /* ignore */
        }
    }
    applyI18nToDocument();
    if (!silent) {
        window.dispatchEvent(new CustomEvent("localechange", { detail: { locale: next } }));
    }
}

export async function initI18n(preferredLocale) {
    fallbackMessages = await fetchLocale("en");
    const code = preferredLocale || readStoredLocale() || detectBrowserLocale();
    await setLocale(code, { persist: false, silent: true });
}

/** Map API error payloads to translated messages. */
export function mapApiError(data, fallbackMessage = "") {
    if (data?.code) {
        const translated = t(`errors.${data.code}`, {}, "");
        if (translated && translated !== `errors.${data.code}`) {
            return translated;
        }
    }
    const message = data?.message || fallbackMessage;
    if (message && typeof message === "string") {
        const known = [
            ["Scope not found", "errors.scopeNotFound"],
            ["verified", "errors.scopeVerifiedLocked"],
            ["Invalid profile", "errors.invalidProfile"],
        ];
        for (const [needle, key] of known) {
            if (message.toLowerCase().includes(needle.toLowerCase())) {
                const translated = t(key, {}, "");
                if (translated) {
                    return translated;
                }
            }
        }
    }
    return message || t("errors.generic");
}

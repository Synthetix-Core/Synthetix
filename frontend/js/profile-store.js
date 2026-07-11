const PROFILE_KEY = "qa-graph-workspace-profile";
const UNLOCK_KEY = "qa-graph-verified-unlocks";

export function getActiveWorkspaceProfile() {
    const value = (localStorage.getItem(PROFILE_KEY) || "default").trim();
    return value || "default";
}

export function setActiveWorkspaceProfile(name) {
    const normalized = (name || "default").trim() || "default";
    localStorage.setItem(PROFILE_KEY, normalized);
    window.dispatchEvent(new CustomEvent("workspaceprofilechange", { detail: normalized }));
}

export function getWorkspaceProfileHeaders() {
    const profile = getActiveWorkspaceProfile();
    if (!profile || profile === "default") {
        return {};
    }
    return { "X-Data-Game-Profile": profile };
}

function readUnlocks() {
    try {
        const raw = sessionStorage.getItem(UNLOCK_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function writeUnlocks(map) {
    sessionStorage.setItem(UNLOCK_KEY, JSON.stringify(map));
}

export function isVerifiedEditUnlocked(scopeName) {
    if (!scopeName) {
        return false;
    }
    return Boolean(readUnlocks()[scopeName]);
}

export function setVerifiedEditUnlocked(scopeName, unlocked) {
    if (!scopeName) {
        return;
    }
    const all = readUnlocks();
    if (unlocked) {
        all[scopeName] = true;
    } else {
        delete all[scopeName];
    }
    writeUnlocks(all);
    window.dispatchEvent(new CustomEvent("verifiedunlockchange", {
        detail: { scopeName, unlocked: Boolean(unlocked) },
    }));
}

export function formatWorkspaceProfileLabel(profile) {
    if (!profile || profile === "default") {
        return "Default workspace";
    }
    return profile;
}

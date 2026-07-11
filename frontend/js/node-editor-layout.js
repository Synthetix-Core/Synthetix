import { getUserSettings } from "./user-settings.js";

let popupEditorVisible = false;

export function getNodeEditorMode() {
    return getUserSettings().nodeEditorMode === "popup" ? "popup" : "sidebar";
}

export function isNodeEditorPopupMode() {
    return getNodeEditorMode() === "popup";
}

export function syncNodeEditorPopupVisible(visible) {
    popupEditorVisible = visible;
    const overlay = document.getElementById("node-editor-overlay");
    if (!isNodeEditorPopupMode()) {
        overlay?.classList.add("hidden");
        overlay?.setAttribute("aria-hidden", "true");
        return;
    }
    overlay?.classList.toggle("hidden", !visible);
    overlay?.setAttribute("aria-hidden", visible ? "false" : "true");
}

export function applyNodeEditorMode(mode = getNodeEditorMode()) {
    document.body.dataset.nodeEditor = mode;

    const shell = document.getElementById("node-editor-shell");
    const sidebarMount = document.getElementById("node-editor-sidebar-mount");
    const popupMount = document.getElementById("node-editor-popup-mount");
    const closeBtn = document.getElementById("node-editor-close");
    const detailsPanel = document.getElementById("details-panel");

    const targetMount = mode === "popup" ? popupMount : sidebarMount;
    if (shell && targetMount && shell.parentElement !== targetMount) {
        targetMount.appendChild(shell);
    }

    closeBtn?.classList.toggle("hidden", mode !== "popup");
    detailsPanel?.classList.toggle("hidden", mode === "popup");

    if (mode === "sidebar") {
        popupEditorVisible = false;
        document.getElementById("node-editor-overlay")?.classList.add("hidden");
    } else {
        syncNodeEditorPopupVisible(popupEditorVisible);
    }
}

export function bindNodeEditorPopupClose(onClose) {
    document.getElementById("node-editor-close")?.addEventListener("click", onClose);
}

/** Viewer visibility toggles for node fields shown in Read view. */

export const VIEWER_FIELDS = {
    tags: "viewerShowTags",
    notes: "viewerShowNotes",
    description: "viewerShowDescription",
};

export function isViewerFieldVisible(node, field) {
    const key = VIEWER_FIELDS[field];
    if (!key || !node) {
        return true;
    }
    return node[key] !== false;
}

export function readViewerVisibility(node = {}) {
    return {
        viewerShowTags: node.viewerShowTags !== false,
        viewerShowNotes: node.viewerShowNotes !== false,
        viewerShowDescription: node.viewerShowDescription !== false,
    };
}

export function setViewerLockButton(button, visible, label) {
    if (!button) {
        return;
    }
    const icon = button.querySelector("i");
    if (icon) {
        icon.className = visible ? "icon-lock-open" : "icon-lock";
    }
    button.classList.toggle("viewer-lock-hidden", !visible);
    button.title = visible
        ? `${label} visible in Read view — click to hide`
        : `${label} hidden in Read view — click to show`;
    button.setAttribute("aria-pressed", visible ? "true" : "false");
    button.setAttribute("aria-label", button.title);
}

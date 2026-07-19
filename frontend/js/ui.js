import { syncNodeEditorPopupVisible } from "./node-editor-layout.js";
import { t } from "./i18n.js";

let appLoadingSplashTimer = null;
let appLoadingSplashVisible = false;

export function scheduleAppLoadingSplash(delayMs = 350) {
    clearTimeout(appLoadingSplashTimer);
    appLoadingSplashTimer = setTimeout(() => showAppLoadingSplash(), delayMs);
}

export function showAppLoadingSplash() {
    const splash = document.getElementById("app-loading-splash");
    if (!splash || appLoadingSplashVisible || splash.dataset.done === "1") {
        return;
    }
    appLoadingSplashVisible = true;
    splash.classList.add("is-visible");
    splash.setAttribute("aria-busy", "true");
    splash.removeAttribute("aria-hidden");
}

export function hideAppLoadingSplash() {
    clearTimeout(appLoadingSplashTimer);
    appLoadingSplashTimer = null;

    const splash = document.getElementById("app-loading-splash");
    if (!splash) {
        return;
    }

    splash.dataset.done = "1";
    appLoadingSplashVisible = false;
    splash.classList.remove("is-visible");
    splash.classList.add("is-hiding");
    splash.removeAttribute("aria-busy");
    splash.setAttribute("aria-hidden", "true");

    window.setTimeout(() => {
        splash.classList.add("is-hidden");
    }, 280);
}

export function toast(message, type = "info", duration = 3200) {
    const container = document.getElementById("toast-container");
    const icons = {
        info: "icon-info",
        success: "icon-check-circle",
        error: "icon-alert-circle",
        warning: "icon-alert-triangle",
    };

    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.innerHTML = `<i class="${icons[type] || icons.info}"></i><span>${message}</span>`;
    container.appendChild(el);

    requestAnimationFrame(() => el.classList.add("show"));

    setTimeout(() => {
        el.classList.remove("show");
        setTimeout(() => el.remove(), 250);
    }, duration);
}

export function openModal() {
    const overlay = document.getElementById("modal-overlay");
    const input = document.getElementById("project-name-input");
    const desc = document.getElementById("project-desc-input");
    overlay.classList.remove("hidden");
    input.value = "";
    if (desc) {
        desc.value = "";
    }
    setTimeout(() => input.focus(), 50);
}

export function closeModal() {
    document.getElementById("modal-overlay").classList.add("hidden");
}

export function setStatus(message) {
    const el = document.getElementById("status-text");
    if (el) {
        el.textContent = message;
    }
}

export function setToolbarEnabled(enabled) {
    document.getElementById("toolbar")?.classList.toggle("disabled", !enabled);
}

export function setGraphEmptyVisible(visible) {
    const el = document.getElementById("graph-empty");
    if (!el) {
        return;
    }
    el.classList.toggle("hidden", !visible);
    el.setAttribute("aria-hidden", visible ? "false" : "true");
    if (visible) {
        setOverviewEmptyVisible(false);
    }
}

export function setOverviewEmptyVisible(visible) {
    const el = document.getElementById("overview-empty");
    if (!el) {
        return;
    }
    el.classList.toggle("hidden", !visible);
    if (visible) {
        setGraphEmptyVisible(false);
    }
}

export function resetWorkspaceUi() {
    setGraphEmptyVisible(true);
    setOverviewEmptyVisible(false);
    setToolbarEnabled(false);
    setProjectActionsVisible(false);
    document.getElementById("view-breadcrumb")?.classList.add("hidden");

    const panelTitle = document.querySelector(".panel-title h2");
    const panelSub = document.querySelector(".panel-sub");
    if (panelTitle) {
        panelTitle.textContent = t("panel.stepEditor");
    }
    if (panelSub) {
        panelSub.textContent = t("panel.stepEditorSub");
    }

    hideNodePanel();
    setStatus(t("toast.createScopeSelect"));
}

export function setProjectActionsVisible(visible) {
    document.getElementById("btn-delete-project")?.classList.toggle("hidden", !visible);
    document.getElementById("btn-duplicate-scope")?.classList.toggle("hidden", !visible);
}

function emitPanelChange() {
    document.dispatchEvent(new CustomEvent("qagraph:panel-change"));
}

export function hideAllPanels() {
    document.getElementById("node-empty")?.classList.remove("hidden");
    document.getElementById("node-form")?.classList.add("hidden");
    document.getElementById("node-reader-inline")?.classList.add("hidden");
    document.getElementById("panel-tabs")?.classList.add("hidden");
    document.getElementById("edge-form")?.classList.add("hidden");
}

export function showNodePanel() {
    document.getElementById("node-empty")?.classList.add("hidden");
    document.getElementById("edge-form")?.classList.add("hidden");
    document.getElementById("panel-tabs")?.classList.remove("hidden");
    syncNodeEditorPopupVisible(true);
    emitPanelChange();
}

const PANEL_EMPTY_HTML = () => `<i class="icon-pointer"></i><p>${t("panel.selectStepEmpty")}</p>`;

export function resetEmptyPanel() {
    const empty = document.getElementById("node-empty");
    if (empty) {
        empty.innerHTML = PANEL_EMPTY_HTML();
    }
}

export function showMultiSelectPanel(count) {
    document.getElementById("node-form")?.classList.add("hidden");
    document.getElementById("node-reader-inline")?.classList.add("hidden");
    document.getElementById("edge-form")?.classList.add("hidden");
    document.getElementById("panel-tabs")?.classList.add("hidden");

    const empty = document.getElementById("node-empty");
    if (!empty) {
        return;
    }
    empty.classList.remove("hidden");
    empty.innerHTML = `
        <i class="icon-layers"></i>
        <p><strong>${t("panel.multiSelect", { count })}</strong></p>
        <p class="panel-empty-hint">${t("panel.multiSelectHint")}</p>`;
    document.activeElement?.blur?.();
    syncNodeEditorPopupVisible(true);
    emitPanelChange();
}

export function hideNodePanel() {
    resetEmptyPanel();
    hideAllPanels();
    syncNodeEditorPopupVisible(false);
    emitPanelChange();
}

export function showEdgePanel() {
    document.getElementById("node-empty")?.classList.add("hidden");
    document.getElementById("node-form")?.classList.add("hidden");
    document.getElementById("node-reader-inline")?.classList.add("hidden");
    document.getElementById("panel-tabs")?.classList.add("hidden");
    document.getElementById("edge-form")?.classList.remove("hidden");
    syncNodeEditorPopupVisible(true);
    emitPanelChange();
}

export function setPanelTab(tab) {
    const isEdit = tab === "edit";
    document.getElementById("node-form")?.classList.toggle("hidden", !isEdit);
    document.getElementById("node-reader-inline")?.classList.toggle("hidden", isEdit);

    document.querySelectorAll(".panel-tab").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    emitPanelChange();
}

export function setEdgeModeActive(active) {
    document.getElementById("btn-add-edge")?.classList.toggle("active", active);
}

export function setDirtyIndicator(visible, { saving = false } = {}) {
    const saveBtn = document.getElementById("btn-save");
    const indicator = document.getElementById("save-indicator");
    if (saveBtn) {
        saveBtn.classList.toggle("btn-save-dirty", visible);
    }
    if (indicator) {
        indicator.classList.toggle("hidden", !visible);
        indicator.textContent = saving ? t("status.saving") : (visible ? t("status.unsaved") : "");
        indicator.classList.toggle("save-pending", visible && !saving);
        indicator.classList.toggle("save-ok", false);
        indicator.classList.toggle("save-error", false);
    }
}

function bindOverlayClose(overlay, onFinish) {
    overlay.onclick = (event) => {
        if (event.target === overlay) {
            onFinish(null);
        }
    };
}

export function showUnsavedDialog() {
    return new Promise((resolve) => {
        const overlay = document.getElementById("unsaved-overlay");
        if (!overlay) {
            resolve("discard");
            return;
        }

        const finish = (choice) => {
            overlay.classList.add("hidden");
            resolve(choice);
        };

        overlay.classList.remove("hidden");
        overlay.querySelector("[data-unsaved-save]").onclick = () => finish("save");
        overlay.querySelector("[data-unsaved-discard]").onclick = () => finish("discard");
        overlay.querySelector("[data-unsaved-cancel]").onclick = () => finish("cancel");
        bindOverlayClose(overlay, () => finish("cancel"));
    });
}

/** @returns {Promise<"cancel"|"node"|"module">} */
export function showDeleteChoiceDialog({
    title = t("dialog.deleteSelectionTitle"),
    message = "",
    hint = "",
    nodeLabel = t("dialog.deleteModuleOverview"),
    moduleLabel = t("dialog.deleteModulePermanent"),
    cancelLabel = t("common.cancel"),
    icon = "icon-trash-2",
} = {}) {
    return new Promise((resolve) => {
        const overlay = document.getElementById("delete-overlay");
        if (!overlay) {
            resolve("cancel");
            return;
        }

        overlay.querySelector("#delete-dialog-title").innerHTML = `<i class="${icon}"></i> ${title}`;
        overlay.querySelector("#delete-dialog-message").textContent = message;

        const hintEl = overlay.querySelector("#delete-dialog-hint");
        if (hintEl) {
            if (hint) {
                hintEl.textContent = hint;
                hintEl.classList.remove("hidden");
            } else {
                hintEl.textContent = "";
                hintEl.classList.add("hidden");
            }
        }

        overlay.querySelector("[data-delete-cancel]").textContent = cancelLabel;
        overlay.querySelector("[data-delete-node]").textContent = nodeLabel;
        overlay.querySelector("[data-delete-module]").textContent = moduleLabel;

        const finish = (value) => {
            overlay.classList.add("hidden");
            resolve(value);
        };

        overlay.classList.remove("hidden");
        overlay.querySelector("[data-delete-cancel]").onclick = () => finish("cancel");
        overlay.querySelector("[data-delete-node]").onclick = () => finish("node");
        overlay.querySelector("[data-delete-module]").onclick = () => finish("module");
        bindOverlayClose(overlay, () => finish("cancel"));
    });
}

export function showConfirmDialog({
    title = "Confirm",
    message = "",
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    danger = false,
    icon = "icon-help-circle",
} = {}) {
    return new Promise((resolve) => {
        const overlay = document.getElementById("confirm-overlay");
        if (!overlay) {
            resolve(false);
            return;
        }

        overlay.querySelector("#confirm-title").innerHTML = `<i class="${icon}"></i> ${title}`;
        overlay.querySelector("#confirm-message").textContent = message;

        const confirmBtn = overlay.querySelector("[data-confirm-ok]");
        confirmBtn.textContent = confirmLabel;
        confirmBtn.classList.toggle("btn-danger", danger);
        confirmBtn.classList.toggle("btn-primary", !danger);

        overlay.querySelector("[data-confirm-cancel]").textContent = cancelLabel;

        const finish = (value) => {
            overlay.classList.add("hidden");
            resolve(value);
        };

        overlay.classList.remove("hidden");
        confirmBtn.onclick = () => finish(true);
        overlay.querySelector("[data-confirm-cancel]").onclick = () => finish(false);
        bindOverlayClose(overlay, () => finish(false));
    });
}

export function showPromptDialog({
    title = "Input required",
    label = "",
    placeholder = "",
    defaultValue = "",
    hint = "",
    confirmLabel = "OK",
    cancelLabel = "Cancel",
    icon = "icon-edit-3",
} = {}) {
    return new Promise((resolve) => {
        const overlay = document.getElementById("prompt-overlay");
        if (!overlay) {
            resolve(null);
            return;
        }

        overlay.querySelector("#prompt-title").innerHTML = `<i class="${icon}"></i> ${title}`;
        const labelEl = overlay.querySelector("#prompt-label");
        if (labelEl) {
            labelEl.textContent = label;
        }
        const hintEl = overlay.querySelector("#prompt-hint");
        if (hintEl) {
            if (hint) {
                hintEl.textContent = hint;
                hintEl.classList.remove("hidden");
            } else {
                hintEl.textContent = "";
                hintEl.classList.add("hidden");
            }
        }
        const input = overlay.querySelector("#prompt-input");
        const select = overlay.querySelector("#prompt-select");
        input?.classList.remove("hidden");
        select?.classList.add("hidden");
        input.value = defaultValue;
        input.placeholder = placeholder;

        overlay.querySelector("[data-prompt-ok]").textContent = confirmLabel;
        overlay.querySelector("[data-prompt-cancel]").textContent = cancelLabel;

        const finish = (value) => {
            overlay.classList.add("hidden");
            input.onkeydown = null;
            resolve(value);
        };

        overlay.classList.remove("hidden");
        overlay.querySelector("[data-prompt-ok]").onclick = () => finish(input.value);
        overlay.querySelector("[data-prompt-cancel]").onclick = () => finish(null);
        overlay.querySelector("[data-prompt-close]").onclick = () => finish(null);
        bindOverlayClose(overlay, () => finish(null));

        input.onkeydown = (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                finish(input.value);
            }
            if (event.key === "Escape") {
                event.preventDefault();
                finish(null);
            }
        };

        setTimeout(() => {
            input.focus();
            input.select();
        }, 50);
    });
}

export function showSelectDialog({
    title = "Choose an option",
    label = "",
    hint = "",
    options = [],
    defaultValue = "",
    confirmLabel = "OK",
    cancelLabel = "Cancel",
    icon = "icon-list",
} = {}) {
    return new Promise((resolve) => {
        const overlay = document.getElementById("prompt-overlay");
        if (!overlay) {
            resolve(null);
            return;
        }

        const list = Array.isArray(options) ? options : [];
        if (!list.length) {
            resolve(null);
            return;
        }

        overlay.querySelector("#prompt-title").innerHTML = `<i class="${icon}"></i> ${title}`;
        const labelEl = overlay.querySelector("#prompt-label");
        if (labelEl) {
            labelEl.textContent = label || "Option";
            labelEl.setAttribute("for", "prompt-select");
        }
        const hintEl = overlay.querySelector("#prompt-hint");
        if (hintEl) {
            if (hint) {
                hintEl.textContent = hint;
                hintEl.classList.remove("hidden");
            } else {
                hintEl.textContent = "";
                hintEl.classList.add("hidden");
            }
        }

        const input = overlay.querySelector("#prompt-input");
        const select = overlay.querySelector("#prompt-select");
        if (!select) {
            resolve(null);
            return;
        }
        input?.classList.add("hidden");
        select.classList.remove("hidden");
        const preferred = String(defaultValue || list[0]?.value || list[0]?.id || "");
        select.innerHTML = list.map((opt) => {
            const value = String(opt?.value ?? opt?.id ?? "");
            const text = String(opt?.label ?? opt?.name ?? value);
            const selected = value === preferred ? " selected" : "";
            const safeValue = value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
            const safeText = text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
            return `<option value="${safeValue}"${selected}>${safeText}</option>`;
        }).join("");

        overlay.querySelector("[data-prompt-ok]").textContent = confirmLabel;
        overlay.querySelector("[data-prompt-cancel]").textContent = cancelLabel;

        const finish = (value) => {
            overlay.classList.add("hidden");
            select.onkeydown = null;
            input?.classList.remove("hidden");
            select.classList.add("hidden");
            if (labelEl) {
                labelEl.setAttribute("for", "prompt-input");
            }
            resolve(value);
        };

        overlay.classList.remove("hidden");
        overlay.querySelector("[data-prompt-ok]").onclick = () => finish(select.value);
        overlay.querySelector("[data-prompt-cancel]").onclick = () => finish(null);
        overlay.querySelector("[data-prompt-close]").onclick = () => finish(null);
        bindOverlayClose(overlay, () => finish(null));

        select.onkeydown = (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                finish(select.value);
            }
            if (event.key === "Escape") {
                event.preventDefault();
                finish(null);
            }
        };

        setTimeout(() => select.focus(), 50);
    });
}

export function showGroupDialog({
    title = "Create group",
    defaultTitle = "Group",
    defaultColor = "#0d9488",
    colorPresets = [],
    confirmLabel = "Create group",
    cancelLabel = "Cancel",
} = {}) {
    return new Promise((resolve) => {
        const overlay = document.getElementById("group-overlay");
        if (!overlay) {
            resolve(null);
            return;
        }

        overlay.querySelector("#group-dialog-title").innerHTML = `<i class="icon-group"></i> ${title}`;
        const input = overlay.querySelector("#group-title-input");
        input.value = defaultTitle;

        const picker = overlay.querySelector("#group-color-picker");
        const presets = colorPresets.length ? colorPresets : [
            { value: "#0d9488", label: "Teal" },
            { value: "#2563eb", label: "Blue" },
            { value: "#7c3aed", label: "Violet" },
            { value: "#db2777", label: "Rose" },
            { value: "#d97706", label: "Amber" },
            { value: "#16a34a", label: "Green" },
            { value: "#64748b", label: "Slate" },
            { value: "#ea580c", label: "Orange" },
        ];

        let selectedColor = defaultColor;
        picker.innerHTML = presets.map((preset) => `
            <button type="button"
                class="group-color-swatch ${preset.value === defaultColor ? "active" : ""}"
                data-color="${preset.value}"
                title="${preset.label}"
                aria-label="${preset.label}"
                style="--swatch-color: ${preset.value}">
            </button>
        `).join("");

        picker.querySelectorAll(".group-color-swatch").forEach((button) => {
            button.addEventListener("click", () => {
                selectedColor = button.dataset.color;
                picker.querySelectorAll(".group-color-swatch").forEach((el) => {
                    el.classList.toggle("active", el.dataset.color === selectedColor);
                });
            });
        });

        overlay.querySelector("[data-group-ok]").textContent = confirmLabel;
        overlay.querySelector("[data-group-cancel]").textContent = cancelLabel;

        const finish = (value) => {
            overlay.classList.add("hidden");
            input.onkeydown = null;
            resolve(value);
        };

        overlay.classList.remove("hidden");
        overlay.querySelector("[data-group-ok]").onclick = () => finish({
            title: input.value.trim() || defaultTitle,
            color: selectedColor,
        });
        overlay.querySelector("[data-group-cancel]").onclick = () => finish(null);
        overlay.querySelector("[data-group-close]").onclick = () => finish(null);
        bindOverlayClose(overlay, () => finish(null));

        input.onkeydown = (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                finish({ title: input.value.trim() || defaultTitle, color: selectedColor });
            }
            if (event.key === "Escape") {
                event.preventDefault();
                finish(null);
            }
        };

        setTimeout(() => {
            input.focus();
            input.select();
        }, 50);
    });
}

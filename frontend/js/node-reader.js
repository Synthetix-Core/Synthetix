import { FIELD_TYPES } from "./field-editor.js";
import { getFieldTypeColor, getNodeTypeMeta } from "./node-meta.js";
import { parseTableValue, tableToTsv } from "./table-field.js";
import { bindReaderImageLightbox } from "./image-lightbox.js";
import { isViewerFieldVisible } from "./viewer-visibility.js";
import { orderModuleSteps } from "./step-order.js";
import { blobToDataUrl, blobToPngBlob, copyImageToClipboard, fetchImageBlob, isLikelyImageValue, resolveImageUrl } from "./clipboard-image.js";

function formatFieldValue(field) {
    const value = field.value ?? "";

    if (field.type === "yesno") {
        const yes = value === "yes" || value === "true" || value === "oui";
        return { text: yes ? "Yes" : "No", variant: yes ? "yes" : "no" };
    }

    if (field.type === "coordinates") {
        const [x = "0", y = "0"] = String(value).split(",").map((v) => v.trim());
        return { text: `X: ${x}  ·  Y: ${y}`, variant: "coords" };
    }

    if (field.type === "action") {
        return { text: value || "click", variant: "action" };
    }

    if (field.type === "password" && value) {
        return { text: "••••••••", variant: "password" };
    }

    if (field.type === "duration" && value) {
        return { text: `${value} ms`, variant: "duration" };
    }

    if (field.type === "image" && value && isLikelyImageValue(value)) {
        return { text: value, variant: "image", imageUrl: resolveImageUrl(value) };
    }

    if (field.type === "json" && value) {
        return { text: String(value), variant: "json" };
    }

    if (field.type === "table") {
        const tableData = parseTableValue(value);
        const rowCount = tableData.rows.length;
        const colCount = tableData.columns.length;
        return {
            text: `${rowCount} row(s), ${colCount} column(s)`,
            variant: "table",
            tableData,
        };
    }

    if (!value) {
        return { text: "—", variant: "empty" };
    }

    return { text: String(value), variant: field.type || "text" };
}

function fieldTypeLabel(type) {
    return FIELD_TYPES[type] || type;
}

function escapeHtml(text) {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function copyTextValue(text, onCopied) {
    const value = String(text ?? "");
    if (!value) {
        onCopied?.("Nothing to copy", "warning");
        return;
    }

    const finish = (ok) => {
        onCopied?.(ok ? "Copied to clipboard" : "Copy failed", ok ? "success" : "error");
    };

    if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(value)
            .then(() => finish(true))
            .catch(() => finish(copyWithFallback(value)));
        return;
    }

    finish(copyWithFallback(value));
}

function copyWithFallback(value) {
    try {
        const area = document.createElement("textarea");
        area.value = value;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.left = "-9999px";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        return ok;
    } catch {
        return false;
    }
}

function fieldCopyValue(field) {
    if (field.type === "image") {
        return "";
    }
    if (field.type === "password") {
        return String(field.value || "");
    }
    if (field.type === "yesno") {
        return String(field.value).toLowerCase() in { yes: 1, true: 1, oui: 1, 1: 1 } ? "Yes" : "No";
    }
    if (field.type === "table") {
        return tableToTsv(field.value);
    }
    return String(field.value ?? "");
}

async function buildReaderCopyPayload(node) {
    const lines = [];
    const htmlParts = [];
    const imageBlobs = [];

    for (const section of node.sections || []) {
        for (const field of section.fields || []) {
            const label = field.label || "Untitled field";

            if (field.type === "image" && field.value) {
                try {
                    const blob = await fetchImageBlob(field.value);
                    imageBlobs.push(blob);
                    const dataUrl = await blobToDataUrl(blob);
                    lines.push(`${label}: [image]`);
                    htmlParts.push(`<p><strong>${escapeHtml(label)}</strong><br><img src="${escapeHtml(dataUrl)}" alt="${escapeHtml(label)}"></p>`);
                } catch {
                    lines.push(`${label}: [image unavailable]`);
                }
                continue;
            }

            const value = fieldCopyValue(field);
            const text = value || "—";
            lines.push(`${label}: ${text}`);
            htmlParts.push(`<p><strong>${escapeHtml(label)}</strong> ${escapeHtml(text)}</p>`);
        }
    }

    return {
        text: lines.join("\n"),
        html: htmlParts.length ? `<div>${htmlParts.join("")}</div>` : "",
        imageBlobs,
    };
}

async function copyReaderAll(node, onCopied) {
    const payload = await buildReaderCopyPayload(node);
    if (!payload.text.trim() && payload.imageBlobs.length === 0) {
        onCopied?.("Nothing to copy", "warning");
        return;
    }

    try {
        if (navigator.clipboard?.write && window.ClipboardItem) {
            const items = {};
            if (payload.text.trim()) {
                items["text/plain"] = new Blob([payload.text], { type: "text/plain" });
            }
            if (payload.html) {
                items["text/html"] = new Blob([payload.html], { type: "text/html" });
            }
            if (payload.imageBlobs.length === 1) {
                items["image/png"] = await blobToPngBlob(payload.imageBlobs[0]);
            }
            if (Object.keys(items).length) {
                await navigator.clipboard.write([new ClipboardItem(items)]);
                const message = payload.imageBlobs.length
                    ? "Copied field values and images"
                    : "Copied field values";
                onCopied?.(message, "success");
                return;
            }
        }
    } catch {
        // fall through to plain text
    }

    if (navigator.clipboard?.writeText && payload.text.trim()) {
        try {
            await navigator.clipboard.writeText(payload.text);
            onCopied?.("Copied field values", "success");
            return;
        } catch {
            // fall through
        }
    }

    const ok = payload.text.trim() ? copyWithFallback(payload.text) : false;
    onCopied?.(ok ? "Copied field values" : "Copy failed", ok ? "success" : "error");
}

function readerCopyAllButtonHtml() {
    return `<button type="button" class="reader-copy-all-btn btn btn-ghost btn-sm" title="Copy field values">
        <i class="icon-copy"></i> Copy all
    </button>`;
}

function buildReorderableListItem({
    id,
    index,
    typeLabel,
    typeIcon,
    typeColor,
    label,
    clickable = false,
    reorderable = false,
    itemClass = "reader-step-item",
    linkClass = "reader-step-link",
}) {
    const inner = `
        <span class="reader-step-index">${index + 1}</span>
        <span class="reader-step-type" style="--badge-color:${typeColor}">
            <i class="${typeIcon}"></i>${escapeHtml(typeLabel)}
        </span>
        <span class="reader-step-label">${escapeHtml(label)}</span>`;

    const dragHandle = reorderable
        ? `<button type="button" class="drag-handle reader-step-drag-handle" draggable="true" title="Drag to reorder" aria-label="Drag to reorder"><i class="icon-grip-vertical"></i></button>`
        : "";

    if (clickable) {
        return `<li data-reorder-id="${escapeHtml(id)}">${dragHandle}<button type="button" class="${linkClass}" data-step-id="${escapeHtml(id)}">${inner}</button></li>`;
    }
    return `<li class="${itemClass}" data-reorder-id="${escapeHtml(id)}">${dragHandle}${inner}</li>`;
}

function bindReaderReorderList(list, { onReorder } = {}) {
    if (!list || typeof onReorder !== "function") {
        return;
    }

    let dragId = null;

    list.querySelectorAll(".reader-step-drag-handle").forEach((handle) => {
        const row = handle.closest("[data-reorder-id]");
        if (!row) {
            return;
        }

        handle.addEventListener("dragstart", (event) => {
            dragId = row.dataset.reorderId;
            row.classList.add("is-dragging");
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", dragId);
        });

        handle.addEventListener("dragend", () => {
            dragId = null;
            list.querySelectorAll("[data-reorder-id]").forEach((item) => {
                item.classList.remove("is-dragging", "drag-over");
            });
        });
    });

    list.querySelectorAll("[data-reorder-id]").forEach((row) => {
        row.addEventListener("dragover", (event) => {
            if (!dragId) {
                return;
            }
            event.preventDefault();
            row.classList.add("drag-over");
        });

        row.addEventListener("dragleave", () => {
            row.classList.remove("drag-over");
        });

        row.addEventListener("drop", (event) => {
            event.preventDefault();
            row.classList.remove("drag-over");
            const sourceId = dragId || event.dataTransfer.getData("text/plain");
            const targetId = row.dataset.reorderId;
            if (!sourceId || !targetId || sourceId === targetId) {
                return;
            }

            const items = [...list.querySelectorAll("[data-reorder-id]")];
            const order = items.map((item) => item.dataset.reorderId);
            const fromIndex = order.indexOf(sourceId);
            const toIndex = order.indexOf(targetId);
            if (fromIndex < 0 || toIndex < 0) {
                return;
            }

            order.splice(fromIndex, 1);
            order.splice(toIndex, 0, sourceId);
            onReorder(order);
        });
    });
}

function buildCopyableValueHtml(field, formatted) {
    const copyValue = field.type === "password"
        ? String(field.value || "")
        : field.type === "yesno"
            ? (String(field.value).toLowerCase() in { yes: 1, true: 1, oui: 1, 1: 1 } ? "Yes" : "No")
            : field.type === "image"
                ? String(field.value || "")
                : field.type === "coordinates"
                    ? String(field.value || "")
                    : String(field.value ?? "");

    const hasCopyValue = copyValue.trim() !== "";
    const copyBtn = hasCopyValue
        ? `<button type="button" class="reader-copy-btn" data-copy-value="${escapeHtml(copyValue)}" title="Copy value" aria-label="Copy value">
            <i class="icon-copy"></i>
        </button>`
        : "";

    if (formatted.variant === "table" && formatted.tableData) {
        const { columns, rows } = formatted.tableData;
        const head = [
            ...columns.map((col) => `<th>${escapeHtml(col)}</th>`),
            '<th class="reader-data-actions-head" aria-label="Row actions"></th>',
        ].join("");
        const body = rows.map((row) => {
            const cells = columns.map((_, index) => {
                const cellValue = String(row[index] ?? "");
                return `<td class="reader-data-cell">
                    <span class="reader-data-cell-value">${escapeHtml(cellValue)}</span>
                    <button type="button" class="reader-copy-btn reader-cell-copy-btn" data-copy-value="${escapeHtml(cellValue)}" title="Copy cell" aria-label="Copy cell">
                        <i class="icon-copy"></i>
                    </button>
                </td>`;
            }).join("");
            const rowCopyValue = columns.map((_, index) => row[index] ?? "").join("\t");
            return `<tr>${cells}<td class="reader-data-row-actions">
                <button type="button" class="reader-copy-btn" data-copy-value="${escapeHtml(rowCopyValue)}" title="Copy row" aria-label="Copy row">
                    <i class="icon-copy"></i>
                </button>
            </td></tr>`;
        }).join("");
        const copyValue = tableToTsv(formatted.tableData);
        return `<div class="reader-row-value-wrap reader-table-wrap">
            <table class="reader-data-table">
                <thead><tr>${head}</tr></thead>
                <tbody>${body}</tbody>
            </table>
            <div class="reader-table-actions">
                <button type="button" class="reader-copy-btn" data-copy-value="${escapeHtml(copyValue)}" title="Copy table" aria-label="Copy table">
                    <i class="icon-copy"></i>
                </button>
            </div>
            <p class="reader-table-hint">Edit this node to paste from Excel (Ctrl+V).</p>
        </div>`;
    }

    if (formatted.variant === "image" && formatted.imageUrl) {
        const imageAlt = field.label || "Screenshot";
        return `<div class="reader-row-value-wrap">
            <button type="button" class="reader-image-trigger" data-image-src="${escapeHtml(formatted.imageUrl)}" data-image-caption="${escapeHtml(imageAlt)}" aria-label="Open ${escapeHtml(imageAlt)} fullscreen">
                <img class="reader-image-thumb" src="${escapeHtml(formatted.imageUrl)}" alt="${escapeHtml(imageAlt)}">
                <span class="reader-image-open-hint"><i class="icon-maximize-2"></i></span>
            </button>
            ${field.value ? `<button type="button" class="reader-copy-btn" data-copy-image="${escapeHtml(String(field.value))}" title="Copy image" aria-label="Copy image"><i class="icon-copy"></i></button>` : ""}
        </div>`;
    }

    return `<div class="reader-row-value-wrap">
        <div class="reader-row-value value-${formatted.variant}">${escapeHtml(formatted.text)}</div>
        ${copyBtn}
    </div>`;
}

export function bindReaderCopyButtons(container, { onCopied } = {}) {
    container?.querySelectorAll(".reader-copy-btn").forEach((button) => {
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (button.dataset.copyImage) {
                copyImageToClipboard(button.dataset.copyImage, onCopied);
                return;
            }
            copyTextValue(button.dataset.copyValue || "", onCopied);
        });
    });
}

function fieldIcon(type) {
    const map = {
        text: "type",
        paragraph: "align-left",
        number: "hash",
        email: "mail",
        password: "lock",
        phone: "phone",
        date: "calendar",
        datetime: "calendar-clock",
        yesno: "toggle-left",
        selector: "target",
        coordinates: "crosshair",
        action: "mouse-pointer-click",
        url: "link",
        file: "paperclip",
        image: "image",
        json: "braces",
        api_method: "globe",
        status: "badge-check",
        header: "list",
        cookie: "cookie",
        env: "server",
        variable: "variable",
        duration: "timer",
        regex: "regex",
        list: "list",
        table: "table",
    };
    return map[type] || "circle";
}

function buildStepsOrderSection(orderedSteps = [], {
    onOpenStep = null,
} = {}) {
    if (!orderedSteps.length) {
        return "";
    }

    const stepsHtml = `<ol class="reader-step-list">${orderedSteps.map((step, index) => {
        const stepMeta = getNodeTypeMeta(step.type || "step");
        const stepLabel = step.label || "Unnamed";
        const clickable = typeof onOpenStep === "function";
        return buildReorderableListItem({
            id: step.id,
            index,
            typeLabel: stepMeta.label,
            typeIcon: stepMeta.icon,
            typeColor: stepMeta.color,
            label: stepLabel,
            clickable,
            reorderable: false,
        });
    }).join("")}</ol>`;

    return `
        <section class="reader-block">
            <h2><i class="icon-list-ordered"></i> Test steps <span class="reader-step-count">(${orderedSteps.length})</span></h2>
            <p class="reader-section-hint">Order matches Excel export. Edit order in the module Edit tab.</p>
            ${stepsHtml}
        </section>`;
}

export function renderEditableStepOrderList(container, steps = [], {
    onReorder = null,
    onOpenStep = null,
} = {}) {
    if (!container) {
        return;
    }

    if (!steps.length) {
        container.innerHTML = `<p class="reader-empty-inline"><i class="icon-minus"></i> No test steps in this module yet.</p>`;
        return;
    }

    container.innerHTML = `<ol class="reader-step-list module-step-order-list" data-reader-reorder-list="steps">${steps.map((step, index) => {
        const stepMeta = getNodeTypeMeta(step.type || "step");
        return buildReorderableListItem({
            id: step.id,
            index,
            typeLabel: stepMeta.label,
            typeIcon: stepMeta.icon,
            typeColor: stepMeta.color,
            label: step.label || "Unnamed",
            clickable: typeof onOpenStep === "function",
            reorderable: true,
        });
    }).join("")}</ol>`;

    bindReaderReorderList(container.querySelector('[data-reader-reorder-list="steps"]'), { onReorder });

    container.querySelectorAll(".reader-step-link").forEach((button) => {
        button.addEventListener("click", () => {
            const stepId = button.dataset.stepId;
            if (stepId && typeof onOpenStep === "function") {
                onOpenStep(stepId);
            }
        });
    });
}

function buildModuleReaderHtml(node, {
    projectName = "",
    orderedSteps = [],
    overviewModules = [],
    canReorderModules = false,
    onOpenStep = null,
} = {}) {
    const meta = getNodeTypeMeta("subproject");
    const label = node.label || "Unnamed";
    const description = (node.description || "").trim();
    const slug = (node.slug || "").trim();

    const showDescription = isViewerFieldVisible(node, "description");
    const descriptionHtml = description
        ? `<div class="reader-notes-content">${escapeHtml(description)}</div>`
        : `<div class="reader-notes-content reader-notes-empty"><i class="icon-file-text"></i> No module scope defined.</div>`;

    const descriptionSection = showDescription
        ? `<section class="reader-block">
            <h2><i class="icon-file-text"></i> Module scope</h2>
            ${descriptionHtml}
        </section>`
        : "";

    const stepsSection = buildStepsOrderSection(orderedSteps, { onOpenStep });

    const overviewModulesHtml = overviewModules.length && canReorderModules
        ? `<section class="reader-block">
            <h2><i class="icon-folder"></i> Test modules <span class="reader-step-count">(${overviewModules.length})</span></h2>
            <p class="reader-section-hint">Drag modules to set export order (also used in Excel).</p>
            <ol class="reader-step-list" data-reader-reorder-list="modules">${overviewModules.map((moduleItem, index) => {
            const moduleMeta = getNodeTypeMeta("subproject");
            return buildReorderableListItem({
                id: moduleItem.id,
                index,
                typeLabel: moduleMeta.label,
                typeIcon: moduleMeta.icon,
                typeColor: moduleMeta.color,
                label: moduleItem.label || "Unnamed",
                reorderable: true,
            });
        }).join("")}</ol>
        </section>`
        : "";

    return `
        <header class="reader-header">
            <div class="reader-title-row">
                <span class="reader-type-badge" style="--badge-color: ${meta.color}">
                    <i class="${meta.icon}"></i>${escapeHtml(meta.label)}
                </span>
                <h1>${escapeHtml(label)}</h1>
            </div>
            ${projectName ? `<p class="reader-project"><i class="icon-folder-open"></i>${escapeHtml(projectName)}</p>` : ""}
        </header>

        ${descriptionSection}

        ${stepsSection || `<section class="reader-block">
            <h2><i class="icon-list-ordered"></i> Test steps <span class="reader-step-count">(0)</span></h2>
            <p class="reader-empty-inline"><i class="icon-minus"></i> No test steps in this module yet.</p>
        </section>`}

        ${overviewModulesHtml}

        <section class="reader-block">
            <h2><i class="icon-info"></i> Details</h2>
            <div class="reader-table">
                <div class="reader-row" style="--row-accent: ${meta.color}">
                    <div class="reader-row-label">
                        <span class="reader-row-name"><i class="icon-link"></i> Slug</span>
                    </div>
                    <div class="reader-row-value">${slug ? escapeHtml(slug) : "—"}</div>
                </div>
            </div>
        </section>
    `;
}

function buildOutputReaderHtml(node, { projectName = "", moduleOptions = [] } = {}) {
    const meta = getNodeTypeMeta("output");
    const label = node.label || "Module exit";
    const targets = node.targets || [];
    const lookup = new Map(moduleOptions.map((mod) => [mod.slug, mod.label]));

    const targetsHtml = targets.length
        ? `<ul class="reader-output-targets">${targets.map((target) => {
            const modLabel = lookup.get(target.slug) || target.slug || "—";
            const dep = target.dependency || "required";
            const slug = target.slug || "";
            return `<li>
                <button type="button" class="reader-module-link" data-module-slug="${escapeHtml(slug)}" title="Open module flow">
                    <i class="icon-folder"></i> ${escapeHtml(modLabel)}
                </button>
                <span class="reader-type-pill">${escapeHtml(dep)}</span>
            </li>`;
        }).join("")}</ul>`
        : `<p class="reader-empty-inline"><i class="icon-minus"></i> Local flow end — no link to another module.</p>`;

    return `
        <header class="reader-header">
            <div class="reader-title-row">
                <span class="reader-type-badge" style="--badge-color: ${meta.color}">
                    <i class="${meta.icon}"></i>${escapeHtml(meta.label)}
                </span>
                <h1>${escapeHtml(label)}</h1>
            </div>
            ${projectName ? `<p class="reader-project"><i class="icon-folder-open"></i>${escapeHtml(projectName)}</p>` : ""}
        </header>
        <section class="reader-block">
            <h2><i class="icon-share-2"></i> Links to modules</h2>
            ${targetsHtml}
            <p class="reader-empty-inline"><i class="icon-mouse-pointer-click"></i> Click a module to open its internal flow.</p>
        </section>
    `;
}

export function buildNodeReaderHtml(node, {
    projectName = "",
    moduleOptions = [],
    orderedSteps = [],
    overviewModules = [],
    canReorderModules = false,
    stepNumber = null,
    totalSteps = null,
    onOpenStep = null,
} = {}) {
    if (node.type === "subproject") {
        return buildModuleReaderHtml(node, {
            projectName,
            orderedSteps,
            overviewModules,
            canReorderModules,
            onOpenStep,
        });
    }

    if (node.type === "output") {
        return buildOutputReaderHtml(node, { projectName, moduleOptions });
    }

    const meta = getNodeTypeMeta(node.type);
    const label = node.label || "Unnamed";
    const tags = node.tags || [];
    const notes = (node.notes || "").trim();
    const sections = node.sections || [];

    const showTags = isViewerFieldVisible(node, "tags");
    const showNotes = isViewerFieldVisible(node, "notes");

    const tagsHtml = tags.length
        ? tags.map((tag) => `<span class="reader-tag"><i class="icon-tag"></i>${escapeHtml(tag)}</span>`).join("")
        : `<span class="reader-empty-inline"><i class="icon-minus"></i> No tags</span>`;

    const notesHtml = notes
        ? `<div class="reader-notes-content">${escapeHtml(notes)}</div>`
        : `<div class="reader-notes-content reader-notes-empty"><i class="icon-sticky-note"></i> No notes for this node yet.</div>`;

    const notesSection = showNotes
        ? `<section class="reader-notes-block">
            <h2><i class="icon-sticky-note"></i> Notes</h2>
            ${notesHtml}
        </section>`
        : "";

    const tagsSection = showTags
        ? `<section class="reader-block">
            <h2><i class="icon-tags"></i> Tags</h2>
            <div class="reader-tags">${tagsHtml}</div>
        </section>`
        : "";

    const sectionsHtml = sections.length
        ? sections.map((section) => {
            const fields = section.fields || [];
            const fieldsHtml = fields.length
                ? `<div class="reader-table">${fields.map((field) => {
                    const color = getFieldTypeColor(field.type);
                    const formatted = formatFieldValue(field);
                    const imageAlt = field.label || "Screenshot";
                    const valueHtml = buildCopyableValueHtml(field, formatted);
                    return `
                        <div class="reader-row" style="--row-accent: ${color}">
                            <div class="reader-row-label">
                                <span class="reader-row-name">
                                    <i class="icon-${fieldIcon(field.type)}"></i>
                                    ${escapeHtml(field.label || "Untitled field")}
                                </span>
                                <span class="reader-type-pill">${escapeHtml(fieldTypeLabel(field.type))}</span>
                            </div>
                            ${valueHtml}
                        </div>`;
                }).join("")}</div>`
                : `<p class="reader-empty-inline"><i class="icon-minus"></i> No fields in this section.</p>`;

            return `
                <section class="reader-section">
                    <h3><i class="icon-folder"></i>${escapeHtml(section.title || "Section")}</h3>
                    ${fieldsHtml}
                </section>`;
        }).join("")
        : `<p class="reader-empty-inline"><i class="icon-minus"></i> No test data defined.</p>`;

    return `
        <header class="reader-header">
            <div class="reader-title-row">
                <span class="reader-type-badge" style="--badge-color: ${meta.color}">
                    <i class="${meta.icon}"></i>${escapeHtml(meta.label)}
                </span>
                ${stepNumber != null && totalSteps != null
        ? `<span class="reader-step-badge">Step ${stepNumber} / ${totalSteps}</span>`
        : ""}
                <h1>${escapeHtml(label)}</h1>
                ${readerCopyAllButtonHtml()}
            </div>
            ${projectName ? `<p class="reader-project"><i class="icon-folder-open"></i>${escapeHtml(projectName)}</p>` : ""}
        </header>

        ${notesSection}

        ${tagsSection}

        <section class="reader-block">
            <h2><i class="icon-table"></i> Test data</h2>
            ${sectionsHtml}
        </section>
    `;
}

export function renderNodeReader(container, node, options = {}) {
    if (!container || !node) {
        return;
    }
    container.innerHTML = buildNodeReaderHtml(node, options);
    bindReaderImageLightbox(container);
    bindReaderCopyButtons(container, { onCopied: options.onCopied });
    bindReaderReorderList(container.querySelector('[data-reader-reorder-list="modules"]'), {
        onReorder: options.onReorderModules,
    });

    container.querySelector(".reader-copy-all-btn")?.addEventListener("click", (event) => {
        event.preventDefault();
        copyReaderAll(node, options.onCopied);
    });

    container.querySelectorAll(".reader-module-link").forEach((button) => {
        button.addEventListener("click", () => {
            const slug = button.dataset.moduleSlug;
            if (slug && typeof options.onOpenModule === "function") {
                options.onOpenModule(slug);
            }
        });
    });

    container.querySelectorAll(".reader-step-link").forEach((button) => {
        button.addEventListener("click", () => {
            const stepId = button.dataset.stepId;
            if (stepId && typeof options.onOpenStep === "function") {
                options.onOpenStep(stepId);
            }
        });
    });
}

export function nodeToReadable(node, graph) {
    if (!node) {
        return null;
    }
    return {
        label: graph?.plainLabel?.(node.label) || node.label,
        type: node.type,
        tags: node.tags || [],
        notes: node.notes || "",
        sections: node.sections || [],
    };
}

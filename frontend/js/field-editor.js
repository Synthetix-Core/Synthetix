import { uploadAttachment } from "./api.js";
import { extractImageFileFromClipboard, clipboardDataMayContainImage, isLikelyImageValue, normalizeImageFile, readImageFileFromSystemClipboard, resolveImageUrl } from "./clipboard-image.js";
import { createTableFieldEditor, emptyTable, parseTableValue, serializeTableValue } from "./table-field.js";
import { toast } from "./ui.js";

export function uid() {
    return crypto.randomUUID?.() || String(Date.now() + Math.random());
}

export const FIELD_TYPES = {
    text: "Text",
    paragraph: "Long text",
    number: "Number",
    table: "Table",
    email: "Email",
    password: "Password",
    phone: "Phone",
    date: "Date",
    datetime: "Date & time",
    yesno: "Yes / No",
    selector: "Element selector",
    coordinates: "Coordinates (X, Y)",
    action: "UI action",
    url: "URL / path",
    file: "File path",
    image: "Screenshot / image",
    json: "JSON",
    api_method: "HTTP method",
    status: "HTTP status",
    header: "HTTP header",
    cookie: "Cookie",
    env: "Environment var",
    variable: "Test variable",
    duration: "Duration (ms)",
    regex: "Regex pattern",
    list: "List (comma-separated)",
};

export const FIELD_TYPE_GROUPS = [
    {
        label: "General",
        types: ["text", "paragraph", "number", "table", "list", "json", "yesno"],
    },
    {
        label: "Web & files",
        types: ["email", "password", "phone", "url", "file", "image", "date", "datetime"],
    },
    {
        label: "UI testing",
        types: ["selector", "coordinates", "action", "regex", "duration"],
    },
    {
        label: "API & HTTP",
        types: ["api_method", "status", "header", "cookie"],
    },
    {
        label: "Environment",
        types: ["env", "variable"],
    },
];

function buildFieldTypeOptions(selectedType = "text") {
    const grouped = new Set(FIELD_TYPE_GROUPS.flatMap((group) => group.types));
    const options = FIELD_TYPE_GROUPS.map((group) => {
        const items = group.types
            .filter((type) => FIELD_TYPES[type])
            .map((type) => `<option value="${type}">${FIELD_TYPES[type]}</option>`)
            .join("");
        return `<optgroup label="${group.label}">${items}</optgroup>`;
    }).join("");
    const ungrouped = Object.keys(FIELD_TYPES)
        .filter((type) => !grouped.has(type))
        .map((type) => `<option value="${type}">${FIELD_TYPES[type]}</option>`)
        .join("");
    return options + ungrouped;
}

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export const HTTP_STATUS_CODES = [
    "200", "201", "204", "301", "302", "400", "401", "403", "404", "409", "422", "429", "500", "502", "503",
];

export const UI_ACTIONS = [
    "click",
    "double-click",
    "right-click",
    "tap",
    "long-press",
    "swipe",
    "fill",
    "type",
    "paste",
    "clear",
    "hover",
    "focus",
    "blur",
    "scroll",
    "scroll into view",
    "drag",
    "drop",
    "press key",
    "select option",
    "check",
    "uncheck",
    "submit",
    "wait",
    "wait for visible",
    "wait for hidden",
    "navigate",
    "refresh",
    "back",
    "forward",
    "switch tab",
    "switch iframe",
    "accept dialog",
    "dismiss dialog",
    "upload",
    "download",
    "screenshot",
    "assert visible",
    "assert hidden",
    "assert text",
    "assert value",
];

export const SECTION_PRESETS = {
    inputs: {
        title: "Input fields",
        fields: [
            { label: "Field label", type: "text", value: "" },
            { label: "Value to enter", type: "text", value: "" },
        ],
    },
    login: {
        title: "Credentials",
        fields: [
            { label: "Username / email", type: "email", value: "" },
            { label: "Password", type: "password", value: "" },
        ],
    },
    coordinates: {
        title: "Coordinates",
        fields: [
            { label: "Tap / click position", type: "coordinates", value: "0,0" },
        ],
    },
    actions: {
        title: "UI actions",
        fields: [
            { label: "Action", type: "action", value: "click" },
            { label: "Target selector", type: "selector", value: "" },
        ],
    },
    mobile: {
        title: "Mobile gesture",
        fields: [
            { label: "Gesture", type: "action", value: "tap" },
            { label: "Target", type: "selector", value: "" },
            { label: "Coordinates (optional)", type: "coordinates", value: "0,0" },
        ],
    },
    keyboard: {
        title: "Keyboard input",
        fields: [
            { label: "Keys to press", type: "text", value: "Enter" },
            { label: "Target field", type: "selector", value: "" },
        ],
    },
    wait_timing: {
        title: "Wait / timing",
        fields: [
            { label: "Wait condition", type: "text", value: "element visible" },
            { label: "Timeout (ms)", type: "duration", value: "5000" },
        ],
    },
    navigation: {
        title: "Navigation",
        fields: [
            { label: "URL / route", type: "url", value: "" },
            { label: "Expected page title", type: "text", value: "" },
        ],
    },
    form_validation: {
        title: "Form validation",
        fields: [
            { label: "Field", type: "selector", value: "" },
            { label: "Expected error message", type: "text", value: "" },
        ],
    },
    file_upload: {
        title: "File upload",
        fields: [
            { label: "File path", type: "file", value: "" },
            { label: "Target input", type: "selector", value: "" },
        ],
    },
    accessibility: {
        title: "Accessibility",
        fields: [
            { label: "ARIA role / label", type: "text", value: "" },
            { label: "Expected state", type: "text", value: "" },
        ],
    },
    expected: {
        title: "Expected result",
        fields: [
            { label: "Assertion", type: "paragraph", value: "" },
        ],
    },
    api_request: {
        title: "API request",
        fields: [
            { label: "Method", type: "api_method", value: "GET" },
            { label: "Endpoint", type: "url", value: "" },
            { label: "Request body (JSON)", type: "json", value: "" },
        ],
    },
    api_headers: {
        title: "API headers",
        fields: [
            { label: "Header", type: "header", value: "Content-Type: application/json" },
            { label: "Authorization", type: "header", value: "Bearer " },
        ],
    },
    api_auth: {
        title: "API authentication",
        fields: [
            { label: "Auth type", type: "text", value: "Bearer token" },
            { label: "Token / credentials", type: "password", value: "" },
        ],
    },
    api_response: {
        title: "API response check",
        fields: [
            { label: "Expected status", type: "status", value: "200" },
            { label: "Body contains", type: "text", value: "" },
            { label: "JSON path assertion", type: "text", value: "" },
        ],
    },
    database: {
        title: "Database check",
        fields: [
            { label: "Query", type: "paragraph", value: "" },
            { label: "Expected row / value", type: "text", value: "" },
        ],
    },
    visual: {
        title: "Visual / screenshot",
        fields: [
            { label: "Capture name", type: "text", value: "" },
            { label: "Screenshot", type: "image", value: "" },
            { label: "Compare baseline", type: "yesno", value: "no" },
        ],
    },
    environment: {
        title: "Environment",
        fields: [
            { label: "Variable name", type: "env", value: "" },
            { label: "Expected value", type: "text", value: "" },
        ],
    },
    variables: {
        title: "Test variable",
        fields: [
            { label: "Variable name", type: "variable", value: "" },
            { label: "Value", type: "text", value: "" },
        ],
    },
    table_data: {
        title: "Table",
        fields: [
            { label: "Data table", type: "table", value: serializeTableValue(emptyTable()) },
        ],
    },
    preconditions: {
        title: "Preconditions",
        fields: [
            { label: "Condition", type: "paragraph", value: "" },
            { label: "Must pass", type: "yesno", value: "yes" },
        ],
    },
    notification: {
        title: "Email / notification",
        fields: [
            { label: "Recipient", type: "email", value: "" },
            { label: "Expected subject / content", type: "text", value: "" },
        ],
    },
};

export const PRESET_GROUPS = [
    {
        label: "UI & forms",
        presets: ["inputs", "login", "form_validation", "navigation", "file_upload", "accessibility"],
    },
    {
        label: "Actions & timing",
        presets: ["actions", "coordinates", "mobile", "keyboard", "wait_timing"],
    },
    {
        label: "Assertions",
        presets: ["expected", "api_response", "visual", "database"],
    },
    {
        label: "API",
        presets: ["api_request", "api_headers", "api_auth"],
    },
    {
        label: "Data & environment",
        presets: ["environment", "variables", "table_data", "preconditions", "notification"],
    },
];

export function emptySection(title = "General") {
    return { id: uid(), title, fields: [] };
}

export function cloneSection(section) {
    const title = (section.title || "Section").trim();
    const copySuffix = title.toLowerCase().endsWith("(copy)") ? "" : " (copy)";
    return {
        id: uid(),
        title: `${title}${copySuffix}`,
        fields: (section.fields || []).map((field) => ({
            id: uid(),
            label: field.label || "",
            value: field.value ?? "",
            type: migrateFieldType(field.type),
        })),
    };
}

export function emptyField() {
    return { id: uid(), label: "", value: "", type: "text" };
}

export function presetSection(presetKey) {
    const preset = SECTION_PRESETS[presetKey];
    if (!preset) {
        return emptySection();
    }
    return {
        id: uid(),
        title: preset.title,
        fields: preset.fields.map((field) => ({ ...field, id: uid() })),
    };
}

export function normalizeSections(node = {}) {
    if (Array.isArray(node.sections) && node.sections.length > 0) {
        return node.sections.map((section) => ({
            id: section.id || uid(),
            title: section.title || "General",
            fields: (section.fields || []).map((field) => ({
                id: field.id || uid(),
                label: field.label || "",
                value: field.value ?? "",
                type: migrateFieldType(field.type),
            })),
        }));
    }

    const legacy = node.testData;
    if (legacy && typeof legacy === "object" && Object.keys(legacy).length > 0) {
        return [{
            id: uid(),
            title: "General",
            fields: Object.entries(legacy).map(([label, value]) => ({
                id: uid(),
                label,
                value: formatLegacyValue(value),
                type: inferType(value),
            })),
        }];
    }

    return [emptySection()];
}

function migrateFieldType(type) {
    if (type === "bool") {
        return "yesno";
    }
    return type || "text";
}

function formatLegacyValue(value) {
    if (value === null || value === undefined) {
        return "";
    }
    if (typeof value === "object") {
        return JSON.stringify(value);
    }
    if (value === true || value === "true" || value === "oui") {
        return "yes";
    }
    if (value === false || value === "false" || value === "non") {
        return "no";
    }
    return String(value);
}

function inferType(value) {
    if (typeof value === "boolean") {
        return "yesno";
    }
    if (typeof value === "number") {
        return "number";
    }
    if (typeof value === "string" && value.length > 100) {
        return "paragraph";
    }
    return "text";
}

export class FieldEditor {
    constructor(rootId, presetsId, { onChange, onImageAttached } = {}) {
        this.root = document.getElementById(rootId);
        this.presetsRoot = document.getElementById(presetsId);
        this.onChange = onChange;
        this.onImageAttached = onImageAttached;
        this.sections = [emptySection()];
        this.renderPresets();
    }

    renderPresets() {
        if (!this.presetsRoot) {
            return;
        }

        this.presetsRoot.innerHTML = PRESET_GROUPS.map((group) => `
            <div class="preset-group">
                <span class="preset-group-label">${group.label}</span>
                <div class="preset-group-chips">
                    ${group.presets.map((key) => {
                        const preset = SECTION_PRESETS[key];
                        if (!preset) {
                            return "";
                        }
                        return `
                            <button type="button" class="preset-chip" data-preset="${key}" title="Add ${preset.title} section">
                                <i class="icon-plus"></i> ${preset.title}
                            </button>`;
                    }).join("")}
                </div>
            </div>
        `).join("");

        this.presetsRoot.querySelectorAll(".preset-chip").forEach((btn) => {
            btn.onclick = () => {
                this.sections.push(presetSection(btn.dataset.preset));
                this.render();
                this.notifyChange();
            };
        });
    }

    load(data) {
        if (Array.isArray(data)) {
            this.sections = normalizeSections({ sections: data });
        } else {
            this.sections = normalizeSections(data || {});
        }
        this.render();
    }

    getData() {
        return this.sections.map((section) => ({
            id: section.id,
            title: section.title,
            fields: section.fields.map(({ id, label, value, type }) => ({
                id,
                label: label.trim(),
                value: String(value ?? ""),
                type,
            })),
        }));
    }

    notifyChange() {
        this.onChange?.(this.getData());
    }

    addTableField() {
        if (!this.sections.length) {
            this.sections = [emptySection()];
        }
        const target = this.sections.find((section) => (section.fields || []).length >= 0) || this.sections[0];
        target.fields.push({
            id: uid(),
            label: "Data table",
            type: "table",
            value: serializeTableValue(emptyTable()),
        });
        this.render();
        this.notifyChange();
        const tableEditor = this.root?.querySelector(".table-field-editor");
        tableEditor?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        tableEditor?.querySelector(".table-field-scroll")?.focus();
    }

    render() {
        this.root.innerHTML = "";

        this.sections.forEach((section, sectionIndex) => {
            const card = document.createElement("article");
            card.className = "data-section";
            card.dataset.sectionId = section.id;

            card.innerHTML = `
                <header class="data-section-header">
                    <button type="button" class="drag-handle section-drag-handle" draggable="true" title="Drag to reorder section" aria-label="Drag to reorder section">
                        <i class="icon-grip-vertical"></i>
                    </button>
                    <input type="text" class="section-title-input" value="${escapeAttr(section.title)}" placeholder="Section name">
                    <div class="section-actions">
                        <button type="button" class="btn-icon-sm" data-action="add-field" title="Add field">
                            <i class="icon-plus"></i>
                        </button>
                        <button type="button" class="btn-icon-sm" data-action="duplicate-section" title="Duplicate section">
                            <i class="icon-copy"></i>
                        </button>
                        <button type="button" class="btn-icon-sm btn-danger-icon" data-action="remove-section" title="Remove section">
                            <i class="icon-trash-2"></i>
                        </button>
                    </div>
                </header>
                <div class="fields-list"></div>
            `;

            const fieldsList = card.querySelector(".fields-list");
            if (section.fields.length === 0) {
                fieldsList.innerHTML = `<p class="fields-empty">No fields yet — click + to add one.</p>`;
            } else {
                section.fields.forEach((field, fieldIndex) => {
                    fieldsList.appendChild(this.createFieldRow(sectionIndex, fieldIndex, field));
                });
            }

            card.querySelector(".section-title-input").addEventListener("input", (event) => {
                this.sections[sectionIndex].title = event.target.value;
                this.notifyChange();
            });

            card.querySelector('[data-action="add-field"]').onclick = () => {
                this.sections[sectionIndex].fields.push(emptyField());
                this.render();
                this.notifyChange();
                this.focusLastField(sectionIndex);
            };

            card.querySelector('[data-action="duplicate-section"]').onclick = () => {
                const clone = cloneSection(this.sections[sectionIndex]);
                this.sections.splice(sectionIndex + 1, 0, clone);
                this.render();
                this.notifyChange();
            };

            card.querySelector('[data-action="remove-section"]').onclick = () => {
                if (this.sections.length === 1) {
                    this.sections[0] = emptySection();
                } else {
                    this.sections.splice(sectionIndex, 1);
                }
                this.render();
                this.notifyChange();
            };

            this.root.appendChild(card);
        });

        const addSectionBtn = document.createElement("button");
        addSectionBtn.type = "button";
        addSectionBtn.className = "btn btn-outline btn-block";
        addSectionBtn.innerHTML = `<i class="icon-layout-grid"></i><span>Add custom section</span>`;
        addSectionBtn.onclick = () => {
            this.sections.push(emptySection(`Section ${this.sections.length + 1}`));
            this.render();
            this.notifyChange();
        };
        this.root.appendChild(addSectionBtn);
        this.bindReorderHandles();
    }

    bindReorderHandles() {
        this.bindSectionReorder();
        this.root.querySelectorAll(".data-section").forEach((card) => {
            const sectionIndex = this.sections.findIndex((section) => section.id === card.dataset.sectionId);
            if (sectionIndex >= 0) {
                this.bindFieldReorder(card.querySelector(".fields-list"), sectionIndex);
            }
        });
    }

    bindFieldReorder(fieldsList, sectionIndex) {
        if (!fieldsList) {
            return;
        }

        const rows = [...fieldsList.querySelectorAll(".field-row")];
        let dragIndex = null;

        rows.forEach((row, rowIndex) => {
            const handle = row.querySelector(".field-drag-handle");
            if (!handle) {
                return;
            }

            handle.addEventListener("dragstart", (event) => {
                dragIndex = rowIndex;
                row.classList.add("is-dragging");
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", String(rowIndex));
            });

            handle.addEventListener("dragend", () => {
                dragIndex = null;
                row.classList.remove("is-dragging");
                rows.forEach((item) => item.classList.remove("drag-over"));
            });

            row.addEventListener("dragover", (event) => {
                if (dragIndex === null) {
                    return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                row.classList.add("drag-over");
            });

            row.addEventListener("dragleave", () => {
                row.classList.remove("drag-over");
            });

            row.addEventListener("drop", (event) => {
                event.preventDefault();
                row.classList.remove("drag-over");
                if (dragIndex === null || dragIndex === rowIndex) {
                    return;
                }

                const fields = this.sections[sectionIndex].fields;
                const [moved] = fields.splice(dragIndex, 1);
                fields.splice(rowIndex, 0, moved);
                this.render();
                this.notifyChange();
            });
        });
    }

    bindSectionReorder() {
        const cards = [...this.root.querySelectorAll(".data-section")];
        let dragIndex = null;

        cards.forEach((card, cardIndex) => {
            const handle = card.querySelector(".section-drag-handle");
            if (!handle) {
                return;
            }

            handle.addEventListener("dragstart", (event) => {
                dragIndex = cardIndex;
                card.classList.add("is-dragging");
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", String(cardIndex));
            });

            handle.addEventListener("dragend", () => {
                dragIndex = null;
                card.classList.remove("is-dragging");
                cards.forEach((item) => item.classList.remove("drag-over"));
            });

            card.addEventListener("dragover", (event) => {
                if (dragIndex === null) {
                    return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                card.classList.add("drag-over");
            });

            card.addEventListener("dragleave", (event) => {
                if (!card.contains(event.relatedTarget)) {
                    card.classList.remove("drag-over");
                }
            });

            card.addEventListener("drop", (event) => {
                event.preventDefault();
                card.classList.remove("drag-over");
                if (dragIndex === null || dragIndex === cardIndex) {
                    return;
                }

                const [moved] = this.sections.splice(dragIndex, 1);
                this.sections.splice(cardIndex, 0, moved);
                this.render();
                this.notifyChange();
            });
        });
    }

    createFieldRow(sectionIndex, fieldIndex, field) {
        const row = document.createElement("div");
        row.className = "field-row";
        row.dataset.fieldId = field.id;

        const typeOptions = buildFieldTypeOptions(field.type || "text");

        row.innerHTML = `
            <div class="field-row-top">
                <button type="button" class="drag-handle field-drag-handle" draggable="true" title="Drag to reorder field" aria-label="Drag to reorder field">
                    <i class="icon-grip-vertical"></i>
                </button>
                <input type="text" class="field-label" value="${escapeAttr(field.label)}" placeholder="Field name">
                <select class="field-type">${typeOptions}</select>
                <button type="button" class="btn-icon-sm btn-danger-icon" data-action="remove-field" title="Remove">
                    <i class="icon-x"></i>
                </button>
            </div>
            <div class="field-value-wrap"></div>
        `;

        const typeSelect = row.querySelector(".field-type");
        typeSelect.value = field.type || "text";
        const valueWrap = row.querySelector(".field-value-wrap");
        valueWrap.appendChild(this.createValueInput(field));

        row.querySelector(".field-label").addEventListener("input", (event) => {
            this.sections[sectionIndex].fields[fieldIndex].label = event.target.value;
            const previewImg = row.querySelector(".field-image-thumb");
            if (previewImg) {
                previewImg.alt = event.target.value || "Screenshot";
            }
            this.notifyChange();
        });

        row.addEventListener("paste", (event) => {
            const current = this.sections[sectionIndex].fields[fieldIndex];
            if (current.type !== "image") {
                return;
            }
            const imageWrap = row.querySelector(".field-image");
            if (imageWrap?._pasteImageFromEvent?.(event)) {
                event.preventDefault();
                event.stopPropagation();
            }
        }, true);

        typeSelect.addEventListener("change", (event) => {
            const newType = event.target.value;
            const current = this.sections[sectionIndex].fields[fieldIndex];
            current.type = newType;
            current.value = defaultValueForType(newType, current.value);
            valueWrap.innerHTML = "";
            valueWrap.appendChild(this.createValueInput(current));
            this.notifyChange();
        });

        row.querySelector('[data-action="remove-field"]').onclick = () => {
            this.sections[sectionIndex].fields.splice(fieldIndex, 1);
            this.render();
            this.notifyChange();
        };

        return row;
    }

    createValueInput(field) {
        if (field.type === "paragraph") {
            const textarea = document.createElement("textarea");
            textarea.className = "field-value";
            textarea.rows = 3;
            textarea.placeholder = "Value";
            textarea.value = field.value || "";
            textarea.addEventListener("input", (event) => {
                field.value = event.target.value;
                this.notifyChange();
            });
            return textarea;
        }

        if (field.type === "number") {
            const input = document.createElement("input");
            input.type = "number";
            input.className = "field-value";
            input.placeholder = "0";
            input.value = field.value ?? "";
            input.addEventListener("input", (event) => {
                field.value = event.target.value;
                this.notifyChange();
            });
            return input;
        }

        if (field.type === "yesno") {
            const wrap = document.createElement("div");
            wrap.className = "bool-toggle";
            const isYes = field.value === "yes" || field.value === true || field.value === "true" || field.value === "oui";
            wrap.innerHTML = `
                <button type="button" class="bool-btn ${isYes ? "active" : ""}" data-val="yes">Yes</button>
                <button type="button" class="bool-btn ${!isYes ? "active" : ""}" data-val="no">No</button>
            `;
            wrap.querySelectorAll(".bool-btn").forEach((btn) => {
                btn.onclick = () => {
                    field.value = btn.dataset.val;
                    wrap.querySelectorAll(".bool-btn").forEach((b) => b.classList.toggle("active", b === btn));
                    this.notifyChange();
                };
            });
            return wrap;
        }

        if (field.type === "coordinates") {
            const wrap = document.createElement("div");
            wrap.className = "coords-input";
            const [x = "", y = ""] = String(field.value || "0,0").split(",").map((v) => v.trim());
            wrap.innerHTML = `
                <label>X <input type="number" class="coord-x" value="${escapeAttr(x)}" placeholder="0"></label>
                <label>Y <input type="number" class="coord-y" value="${escapeAttr(y)}" placeholder="0"></label>
            `;
            const sync = () => {
                const cx = wrap.querySelector(".coord-x").value || "0";
                const cy = wrap.querySelector(".coord-y").value || "0";
                field.value = `${cx},${cy}`;
                this.notifyChange();
            };
            wrap.querySelector(".coord-x").addEventListener("input", sync);
            wrap.querySelector(".coord-y").addEventListener("input", sync);
            return wrap;
        }

        if (field.type === "action") {
            const select = document.createElement("select");
            select.className = "field-value";
            select.innerHTML = UI_ACTIONS.map((action) =>
                `<option value="${action}">${action}</option>`
            ).join("");
            select.value = UI_ACTIONS.includes(field.value) ? field.value : "click";
            select.addEventListener("change", (event) => {
                field.value = event.target.value;
                this.notifyChange();
            });
            return select;
        }

        if (field.type === "api_method") {
            const select = document.createElement("select");
            select.className = "field-value";
            select.innerHTML = HTTP_METHODS.map((method) =>
                `<option value="${method}">${method}</option>`
            ).join("");
            select.value = HTTP_METHODS.includes(field.value) ? field.value : "GET";
            select.addEventListener("change", (event) => {
                field.value = event.target.value;
                this.notifyChange();
            });
            return select;
        }

        if (field.type === "status") {
            const select = document.createElement("select");
            select.className = "field-value";
            select.innerHTML = [
                ...HTTP_STATUS_CODES.map((code) => `<option value="${code}">${code}</option>`),
                `<option value="custom">Custom…</option>`,
            ].join("");
            const isKnown = HTTP_STATUS_CODES.includes(String(field.value));
            select.value = isKnown ? String(field.value) : "custom";
            const customInput = document.createElement("input");
            customInput.type = "number";
            customInput.className = "field-value field-value-inline";
            customInput.placeholder = "Status code";
            customInput.value = isKnown ? "" : (field.value || "");
            customInput.classList.toggle("hidden", isKnown);

            select.addEventListener("change", (event) => {
                if (event.target.value === "custom") {
                    customInput.classList.remove("hidden");
                    field.value = customInput.value || "";
                } else {
                    customInput.classList.add("hidden");
                    field.value = event.target.value;
                }
                this.notifyChange();
            });
            customInput.addEventListener("input", (event) => {
                field.value = event.target.value;
                this.notifyChange();
            });

            const wrap = document.createElement("div");
            wrap.className = "field-value-stack";
            wrap.appendChild(select);
            wrap.appendChild(customInput);
            return wrap;
        }

        if (field.type === "table") {
            return createTableFieldEditor(field, {
                onChange: () => this.notifyChange(),
                toast,
            });
        }

        if (field.type === "json" || field.type === "list") {
            const textarea = document.createElement("textarea");
            textarea.className = "field-value";
            textarea.rows = field.type === "json" ? 4 : 2;
            textarea.placeholder = field.type === "json" ? "JSON" : "List";
            textarea.value = field.value || "";
            textarea.addEventListener("input", (event) => {
                field.value = event.target.value;
                this.notifyChange();
            });
            return textarea;
        }

        if (field.type === "email") {
            return this.createTextInput(field, "email", "Email");
        }

        if (field.type === "password") {
            return this.createTextInput(field, "password", "Password");
        }

        if (field.type === "phone") {
            return this.createTextInput(field, "tel", "Phone");
        }

        if (field.type === "date") {
            return this.createTextInput(field, "date", "");
        }

        if (field.type === "datetime") {
            return this.createTextInput(field, "datetime-local", "");
        }

        if (field.type === "file") {
            return this.createTextInput(field, "text", "File path");
        }

        if (field.type === "image") {
            return this.createImageInput(field);
        }

        if (field.type === "header") {
            return this.createTextInput(field, "text", "Header");
        }

        if (field.type === "cookie") {
            return this.createTextInput(field, "text", "Cookie");
        }

        if (field.type === "env") {
            return this.createTextInput(field, "text", "Environment");
        }

        if (field.type === "variable") {
            return this.createTextInput(field, "text", "Variable");
        }

        if (field.type === "regex") {
            return this.createTextInput(field, "text", "Pattern");
        }

        if (field.type === "duration") {
            const input = document.createElement("input");
            input.type = "number";
            input.className = "field-value";
            input.min = "0";
            input.step = "100";
            input.placeholder = "Duration";
            input.value = field.value ?? "";
            input.addEventListener("input", (event) => {
                field.value = event.target.value;
                this.notifyChange();
            });
            const hint = document.createElement("span");
            hint.className = "field-value-suffix";
            hint.textContent = "ms";
            const wrap = document.createElement("div");
            wrap.className = "field-value-inline-wrap";
            wrap.appendChild(input);
            wrap.appendChild(hint);
            return wrap;
        }

        if (field.type === "selector") {
            const input = document.createElement("input");
            input.type = "text";
            input.className = "field-value";
            input.placeholder = "Selector";
            input.value = field.value || "";
            input.addEventListener("input", (event) => {
                field.value = event.target.value;
                this.notifyChange();
            });
            return input;
        }

        if (field.type === "url") {
            const input = document.createElement("input");
            input.type="url";
            input.className = "field-value";
            input.placeholder = "URL";
            input.value = field.value || "";
            input.addEventListener("input", (event) => {
                field.value = event.target.value;
                this.notifyChange();
            });
            return input;
        }

        const input = document.createElement("input");
        input.type = "text";
        input.className = "field-value";
        input.placeholder = "Value";
        input.value = field.value || "";
        input.addEventListener("input", (event) => {
            field.value = event.target.value;
            this.notifyChange();
        });
        return input;
    }

    focusLastField(sectionIndex) {
        const cards = this.root.querySelectorAll(".data-section");
        const card = cards[sectionIndex];
        const lastLabel = card?.querySelector(".field-row:last-child .field-label");
        lastLabel?.focus();
    }

    createImageInput(field) {
        if (field.value && !isLikelyImageValue(field.value)) {
            field.value = "";
        }

        const wrap = document.createElement("div");
        wrap.className = "field-image";
        wrap.tabIndex = 0;

        const preview = document.createElement("div");
        preview.className = "field-image-preview";

        const actions = document.createElement("div");
        actions.className = "field-image-actions";

        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.accept = "image/png,image/jpeg,image/jpg,image/webp";
        fileInput.className = "hidden";

        const browseBtn = document.createElement("button");
        browseBtn.type = "button";
        browseBtn.className = "btn btn-ghost btn-sm";
        browseBtn.innerHTML = '<i class="icon-upload"></i> Browse';

        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "btn btn-ghost btn-sm";
        clearBtn.innerHTML = '<i class="icon-trash-2"></i> Remove';

        const hint = document.createElement("p");
        hint.className = "field-image-hint";
        hint.textContent = "Drop an image, paste with Ctrl+V, or browse (PNG / JPG, max 5 MB)";

        const renderPreview = () => {
            const url = String(field.value || "").trim();
            const hasImage = isLikelyImageValue(url);
            preview.innerHTML = "";
            clearBtn.classList.toggle("hidden", !hasImage);

            if (!hasImage) {
                preview.innerHTML = '<span class="field-image-empty"><i class="icon-image"></i> No image attached</span>';
                return;
            }

            const img = document.createElement("img");
            img.src = resolveImageUrl(url);
            img.alt = field.label || "Screenshot";
            img.className = "field-image-thumb";
            img.addEventListener("error", () => {
                preview.innerHTML = '<span class="field-image-empty"><i class="icon-image"></i> Image unavailable</span>';
                clearBtn.classList.add("hidden");
            }, { once: true });
            preview.appendChild(img);
        };

        const setValue = (url, { store = false } = {}) => {
            field.value = url;
            renderPreview();
            this.notifyChange();
            if (store) {
                this.onImageAttached?.();
            }
        };

        const uploadImageFile = async (file) => {
            const normalized = normalizeImageFile(file);
            if (!normalized) {
                toast("Only image files are allowed.", "warning");
                return;
            }

            let tempPreviewUrl = "";
            try {
                tempPreviewUrl = URL.createObjectURL(normalized);
                preview.innerHTML = "";
                const tempImg = document.createElement("img");
                tempImg.src = tempPreviewUrl;
                tempImg.alt = field.label || "Screenshot";
                tempImg.className = "field-image-thumb";
                preview.appendChild(tempImg);
            } catch {
                tempPreviewUrl = "";
            }

            wrap.classList.add("is-uploading");
            try {
                const result = await uploadAttachment(normalized);
                setValue(result.url, { store: true });
            } catch (error) {
                renderPreview();
                toast(error.message || "Upload failed", "error");
            } finally {
                if (tempPreviewUrl) {
                    URL.revokeObjectURL(tempPreviewUrl);
                }
                wrap.classList.remove("is-uploading");
            }
        };

        const pasteImageFromEvent = (event) => {
            const file = extractImageFileFromClipboard(event.clipboardData);
            if (file) {
                uploadImageFile(file);
                return true;
            }
            if (!clipboardDataMayContainImage(event.clipboardData)) {
                return false;
            }
            readImageFileFromSystemClipboard().then((asyncFile) => {
                if (asyncFile) {
                    uploadImageFile(asyncFile);
                }
            });
            return true;
        };

        const pasteImageFromClipboard = async () => {
            if (wrap.classList.contains("is-uploading")) {
                return false;
            }
            const file = await readImageFileFromSystemClipboard();
            if (!file) {
                return false;
            }
            uploadImageFile(file);
            return true;
        };

        wrap._pasteImageFromEvent = pasteImageFromEvent;
        wrap._pasteImageFromClipboard = pasteImageFromClipboard;

        browseBtn.addEventListener("click", () => fileInput.click());
        clearBtn.addEventListener("click", () => setValue("", { store: true }));
        fileInput.addEventListener("change", () => {
            const file = fileInput.files?.[0];
            fileInput.value = "";
            if (file) {
                uploadImageFile(file);
            }
        });

        wrap.addEventListener("paste", (event) => {
            if (pasteImageFromEvent(event)) {
                event.preventDefault();
                event.stopPropagation();
            }
        }, true);

        wrap.addEventListener("keydown", (event) => {
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "v") {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            pasteImageFromClipboard();
        });

        wrap.addEventListener("click", () => {
            wrap.focus();
        });

        preview.addEventListener("mousedown", (event) => {
            event.preventDefault();
            wrap.focus();
        });

        wrap.addEventListener("dragover", (event) => {
            event.preventDefault();
            wrap.classList.add("is-dragover");
        });

        wrap.addEventListener("dragleave", () => {
            wrap.classList.remove("is-dragover");
        });

        wrap.addEventListener("drop", (event) => {
            event.preventDefault();
            wrap.classList.remove("is-dragover");
            const file = event.dataTransfer?.files?.[0];
            if (file) {
                uploadImageFile(file);
            }
        });

        actions.append(browseBtn, clearBtn);
        wrap.append(preview, actions, fileInput, hint);
        renderPreview();
        return wrap;
    }

    createTextInput(field, inputType, placeholder) {
        const input = document.createElement("input");
        input.type = inputType;
        input.className = "field-value";
        input.placeholder = placeholder;
        input.value = field.value || "";
        input.addEventListener("input", (event) => {
            field.value = event.target.value;
            this.notifyChange();
        });
        return input;
    }
}

function defaultValueForType(type, current = "") {
    if (type === "yesno") {
        return ["yes", "no"].includes(current) ? current : "yes";
    }
    if (type === "action") {
        return UI_ACTIONS.includes(current) ? current : "click";
    }
    if (type === "api_method") {
        return HTTP_METHODS.includes(current) ? current : "GET";
    }
    if (type === "status") {
        return HTTP_STATUS_CODES.includes(String(current)) ? String(current) : (current || "200");
    }
    if (type === "coordinates") {
        return current || "0,0";
    }
    if (type === "duration") {
        return current || "5000";
    }
    if (type === "table") {
        return serializeTableValue(parseTableValue(current));
    }
    if (type === "image") {
        return isLikelyImageValue(current) ? String(current).trim() : "";
    }
    return current ?? "";
}

function escapeAttr(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;");
}

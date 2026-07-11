export function emptyTable(columnCount = 2, rowCount = 3) {
    const columns = Array.from({ length: columnCount }, (_, index) => `Column ${index + 1}`);
    const rows = Array.from({ length: rowCount }, () => columns.map(() => ""));
    return { columns, rows };
}

export function parseTableValue(raw) {
    if (!raw) {
        return emptyTable();
    }
    if (typeof raw === "object" && Array.isArray(raw.columns)) {
        const columns = raw.columns.map((col, index) => String(col || `Column ${index + 1}`));
        const width = Math.max(columns.length, 1);
        const rows = (raw.rows || []).map((row) => {
            const cells = Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : [];
            while (cells.length < width) {
                cells.push("");
            }
            return cells.slice(0, width);
        });
        return { columns, rows };
    }

    if (typeof raw === "string") {
        try {
            return parseTableValue(JSON.parse(raw));
        } catch {
            return emptyTable();
        }
    }

    return emptyTable();
}

export function serializeTableValue(data) {
    return JSON.stringify(parseTableValue(data));
}

export function tableToTsv(data) {
    const { columns, rows } = parseTableValue(data);
    return [columns.join("\t"), ...rows.map((row) => columns.map((_, index) => row[index] ?? "").join("\t"))].join("\n");
}

async function copyText(text, toast, successMessage = "Copied to clipboard.") {
    if (!text) {
        toast?.("Nothing to copy.", "warning");
        return false;
    }
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            toast?.(successMessage, "success");
            return true;
        }
    } catch {
        // fall through
    }
    toast?.("Copy failed — check browser permissions.", "error");
    return false;
}

export function parseTabularPaste(text) {
    const normalized = String(text || "")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .trimEnd();
    if (!normalized) {
        return null;
    }

    const lines = normalized.split("\n").filter((line) => line.length > 0);
    if (!lines.length) {
        return null;
    }

    const matrix = lines.map((line) => (
        normalized.includes("\t") ? line.split("\t") : [line]
    ));
    const width = Math.max(...matrix.map((row) => row.length), 1);

    return matrix.map((row) => {
        const cells = row.map((cell) => String(cell ?? ""));
        while (cells.length < width) {
            cells.push("");
        }
        return cells.slice(0, width);
    });
}

export function mergeTabularPaste(tableData, text) {
    const matrix = parseTabularPaste(text);
    if (!matrix?.length) {
        return { ok: false, error: "Impossible de lire les données du presse-papiers." };
    }

    const current = parseTableValue(tableData);
    const pastedWidth = Math.max(...matrix.map((row) => row.length), 1);
    const targetWidth = current.columns.length;

    if (pastedWidth > targetWidth) {
        return {
            ok: false,
            error: `Le contenu collé contient ${pastedWidth} colonne${pastedWidth > 1 ? "s" : ""}, mais ce tableau n'en accepte que ${targetWidth}.`,
        };
    }

    const rows = matrix.map((row) => {
        const cells = row.map((cell) => String(cell ?? ""));
        while (cells.length < targetWidth) {
            cells.push("");
        }
        return cells.slice(0, targetWidth);
    });

    return {
        ok: true,
        data: {
            columns: [...current.columns],
            rows,
        },
    };
}

export function createTableFieldEditor(field, { onChange, toast } = {}) {
    const wrap = document.createElement("div");
    wrap.className = "table-field-editor";

    let tableData = parseTableValue(field.value);

    const hint = document.createElement("p");
    hint.className = "table-field-hint";
    hint.textContent = "Copiez les cellules dans Excel (sans les en-têtes), puis collez ici avec Ctrl+V ou le bouton Coller. Les noms de colonnes du tableau ne changent pas.";

    const pasteError = document.createElement("p");
    pasteError.className = "table-field-error hidden";
    pasteError.setAttribute("role", "alert");

    const toolbar = document.createElement("div");
    toolbar.className = "table-field-toolbar";
    toolbar.innerHTML = `
        <button type="button" class="btn btn-ghost btn-xs" data-action="paste-excel" title="Paste from Excel clipboard"><i class="icon-clipboard-paste"></i> Paste Excel</button>
        <button type="button" class="btn btn-ghost btn-xs" data-action="copy-table" title="Copy table for Excel"><i class="icon-copy"></i> Copy table</button>
        <span class="table-field-toolbar-sep" aria-hidden="true"></span>
        <button type="button" class="btn btn-ghost btn-xs" data-action="add-row"><i class="icon-plus"></i> Row</button>
        <button type="button" class="btn btn-ghost btn-xs" data-action="add-col"><i class="icon-plus"></i> Column</button>
    `;

    const tableWrap = document.createElement("div");
    tableWrap.className = "table-field-scroll";
    tableWrap.tabIndex = 0;

    const syncField = () => {
        field.value = serializeTableValue(tableData);
        onChange?.();
    };

    const removeColumn = (colIndex) => {
        if (tableData.columns.length <= 1) {
            toast?.("At least one column is required.", "warning");
            return;
        }
        tableData.columns.splice(colIndex, 1);
        tableData.rows = tableData.rows.map((row) => {
            const next = [...row];
            next.splice(colIndex, 1);
            return next;
        });
        render();
        syncField();
    };

    const removeRow = (rowIndex) => {
        if (tableData.rows.length <= 1) {
            toast?.("At least one row is required.", "warning");
            return;
        }
        tableData.rows.splice(rowIndex, 1);
        render();
        syncField();
    };

    const showPasteError = (message) => {
        pasteError.textContent = message;
        pasteError.classList.remove("hidden");
    };

    const clearPasteError = () => {
        pasteError.textContent = "";
        pasteError.classList.add("hidden");
    };

    const applyPasteText = (text) => {
        if (!text?.trim()) {
            toast?.("Le presse-papiers est vide.", "warning");
            return false;
        }
        const result = mergeTabularPaste(tableData, text);
        if (!result.ok) {
            showPasteError(result.error);
            toast?.(result.error, "error");
            return false;
        }
        tableData = result.data;
        clearPasteError();
        render();
        syncField();
        toast?.("Données collées depuis Excel.", "success");
        return true;
    };

    const handlePasteEvent = (event) => {
        const text = event.clipboardData?.getData("text/plain");
        if (!text?.trim()) {
            return;
        }
        const isTabular = text.includes("\t") || text.includes("\n");
        if (!isTabular) {
            return;
        }
        event.preventDefault();
        applyPasteText(text);
    };

    const pasteFromClipboard = async () => {
        try {
            if (!navigator.clipboard?.readText) {
                toast?.("Use Ctrl+V to paste, or allow clipboard access.", "warning");
                tableWrap.focus();
                return;
            }
            const text = await navigator.clipboard.readText();
            applyPasteText(text);
        } catch {
            toast?.("Clipboard access denied — use Ctrl+V instead.", "warning");
            tableWrap.focus();
        }
    };

    const createDeleteButton = ({ title, className, onClick }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        button.title = title;
        button.setAttribute("aria-label", title);
        button.innerHTML = '<i class="icon-trash-2"></i>';
        button.addEventListener("click", (event) => {
            event.preventDefault();
            onClick();
        });
        return button;
    };

    const render = () => {
        tableData = parseTableValue(tableData);
        const table = document.createElement("table");
        table.className = "data-table-editor";

        const thead = document.createElement("thead");
        const headRow = document.createElement("tr");
        tableData.columns.forEach((title, colIndex) => {
            const th = document.createElement("th");
            th.className = "table-col-head";

            const headCell = document.createElement("div");
            headCell.className = "table-head-cell";

            const input = document.createElement("input");
            input.type = "text";
            input.className = "table-col-title";
            input.value = title;
            input.placeholder = "Column";
            input.addEventListener("input", () => {
                tableData.columns[colIndex] = input.value;
                clearPasteError();
                syncField();
            });

            headCell.appendChild(input);
            headCell.appendChild(createDeleteButton({
                title: "Delete column",
                className: "table-col-delete",
                onClick: () => removeColumn(colIndex),
            }));
            th.appendChild(headCell);
            headRow.appendChild(th);
        });

        const actionsHead = document.createElement("th");
        actionsHead.className = "table-actions-head";
        actionsHead.setAttribute("aria-label", "Row actions");
        headRow.appendChild(actionsHead);
        thead.appendChild(headRow);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");
        tableData.rows.forEach((row, rowIndex) => {
            const tr = document.createElement("tr");
            tableData.columns.forEach((_, colIndex) => {
                const td = document.createElement("td");
                const input = document.createElement("input");
                input.type = "text";
                input.className = "table-cell-input";
                input.value = row[colIndex] ?? "";
                input.placeholder = "Value";
                input.addEventListener("input", () => {
                    tableData.rows[rowIndex][colIndex] = input.value;
                    clearPasteError();
                    syncField();
                });
                td.appendChild(input);
                tr.appendChild(td);
            });

            const actionsTd = document.createElement("td");
            actionsTd.className = "table-row-actions";

            const copyRowBtn = document.createElement("button");
            copyRowBtn.type = "button";
            copyRowBtn.className = "table-row-copy";
            copyRowBtn.title = "Copy row";
            copyRowBtn.setAttribute("aria-label", "Copy row");
            copyRowBtn.innerHTML = '<i class="icon-copy"></i>';
            copyRowBtn.addEventListener("click", (event) => {
                event.preventDefault();
                const rowText = tableData.columns.map((_, colIndex) => tableData.rows[rowIndex][colIndex] ?? "").join("\t");
                copyText(rowText, toast, "Row copied.");
            });

            actionsTd.appendChild(copyRowBtn);
            actionsTd.appendChild(createDeleteButton({
                title: "Delete row",
                className: "table-row-delete",
                onClick: () => removeRow(rowIndex),
            }));
            tr.appendChild(actionsTd);
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);

        tableWrap.innerHTML = "";
        tableWrap.appendChild(table);
    };

    toolbar.querySelector('[data-action="paste-excel"]')?.addEventListener("click", () => {
        pasteFromClipboard();
    });

    toolbar.querySelector('[data-action="copy-table"]')?.addEventListener("click", () => {
        copyText(tableToTsv(tableData), toast, "Table copied for Excel.");
    });

    toolbar.querySelector('[data-action="add-row"]')?.addEventListener("click", () => {
        tableData.rows.push(tableData.columns.map(() => ""));
        render();
        syncField();
    });

    toolbar.querySelector('[data-action="add-col"]')?.addEventListener("click", () => {
        const nextIndex = tableData.columns.length + 1;
        tableData.columns.push(`Column ${nextIndex}`);
        tableData.rows = tableData.rows.map((row) => [...row, ""]);
        render();
        syncField();
    });

    wrap.addEventListener("paste", handlePasteEvent, true);
    tableWrap.addEventListener("paste", handlePasteEvent);

    wrap.appendChild(hint);
    wrap.appendChild(pasteError);
    wrap.appendChild(toolbar);
    wrap.appendChild(tableWrap);
    render();
    syncField();

    return wrap;
}

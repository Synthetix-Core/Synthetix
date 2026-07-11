import { fetchProject } from "./api.js";
import { renderNodeReader } from "./node-reader.js";
import { getNodeTypeMeta, resolveNodeType } from "./node-meta.js";
import { bindThemeToggle, initTheme } from "./theme.js";
import { normalizeProject } from "./project-store.js";
import { getStepPosition, orderModuleSteps } from "./step-order.js";

function getParams() {
    const params = new URLSearchParams(window.location.search);
    return {
        project: params.get("project") || "",
        node: params.get("node") || "",
        sub: params.get("sub") || "",
    };
}

function plainLabel(label = "") {
    return label.replace(/^[^\w]*\s*/, "").trim();
}

function buildStepLink(project, step) {
    const params = new URLSearchParams({
        project,
        node: String(step.id),
    });
    if (step.moduleSlug) {
        params.set("sub", step.moduleSlug);
    }
    return `read.html?${params.toString()}`;
}

function buildBackLink(project, subSlug, nodeId) {
    const params = new URLSearchParams();
    if (project) {
        params.set("project", project);
    }
    if (subSlug) {
        params.set("sub", subSlug);
    }
    if (nodeId) {
        params.set("node", nodeId);
    }
    const query = params.toString();
    return query ? `/?${query}` : "/";
}

function collectReadableSteps(data, subSlug = null) {
    const normalized = normalizeProject(data);
    const steps = [];

    const addFromSubProject = (slug, sp) => {
        const nodeOrder = sp?.meta?.nodeOrder || null;
        const ordered = orderModuleSteps(sp?.nodes || [], sp?.edges || [], nodeOrder);
        ordered.forEach((node, index) => {
            steps.push({
                ...node,
                type: resolveNodeType(node.type),
                moduleSlug: slug,
                moduleLabel: sp.meta?.label || slug,
                stepNumber: index + 1,
            });
        });
    };

    if (subSlug) {
        addFromSubProject(subSlug, normalized.subProjects[subSlug]);
        return steps;
    }

    Object.entries(normalized.subProjects).forEach(([slug, sp]) => {
        addFromSubProject(slug, sp);
    });
    return steps;
}

function findStep(data, nodeId, subSlug = null) {
    const allSteps = collectReadableSteps(data, null);
    const matches = allSteps.filter((step) => String(step.id) === String(nodeId));
    if (matches.length === 0) {
        return null;
    }
    if (subSlug) {
        return matches.find((step) => step.moduleSlug === subSlug) || matches[0];
    }
    return matches[0];
}

async function bootstrap() {
    initTheme();
    bindThemeToggle();
    const { project, node: nodeId, sub: subSlug } = getParams();
    const titleEl = document.getElementById("read-title");
    const contentEl = document.getElementById("read-content");
    const pickerEl = document.getElementById("read-picker");
    const backLink = document.getElementById("read-back");

    if (backLink) {
        backLink.href = buildBackLink(project, subSlug, nodeId);
    }

    if (!project) {
        titleEl.textContent = "Test step reader";
        contentEl.innerHTML = `<p class="reader-muted"><i class="icon-info"></i> Missing test scope parameter. Open a step from the main app.</p>`;
        return;
    }

    try {
        const data = await fetchProject(project);
        const normalized = normalizeProject(data);
        const steps = collectReadableSteps(data, subSlug || null);

        document.getElementById("read-project-name").textContent = project;

        if (!nodeId) {
            titleEl.textContent = "Select a test step";
            pickerEl.classList.remove("hidden");
            pickerEl.innerHTML = steps.length
                ? steps.map((step) => {
                    const meta = getNodeTypeMeta(step.type);
                    const moduleHint = !subSlug && step.moduleLabel
                        ? `<small class="read-picker-module">${step.moduleLabel}</small>`
                        : "";
                    return `
                        <a class="read-picker-item" href="${buildStepLink(project, step)}">
                            <span class="read-picker-index">${step.stepNumber || "—"}</span>
                            <i class="${meta.icon}"></i>
                            <span>${plainLabel(step.label) || "Unnamed"}</span>
                            <small>${meta.label}</small>
                            ${moduleHint}
                        </a>`;
                }).join("")
                : `<p class="reader-muted">No test steps in this ${subSlug ? "module" : "scope"}.</p>`;
            contentEl.innerHTML = "";
            return;
        }

        pickerEl.classList.add("hidden");
        const step = findStep(data, nodeId, subSlug || null);

        if (!step) {
            titleEl.textContent = "Test step not found";
            contentEl.innerHTML = `<p class="reader-muted"><i class="icon-alert-circle"></i> This test step does not exist in test scope "${project}".</p>`;
            return;
        }

        const modulePrefix = step.moduleLabel ? `${step.moduleLabel} · ` : "";
        titleEl.textContent = `${modulePrefix}${plainLabel(step.label) || "Unnamed"}`;
        const moduleOptions = Object.entries(normalized.subProjects).map(([slug, sp]) => ({
            slug,
            label: sp.meta?.label || slug,
        }));
        const module = step.moduleSlug ? normalized.subProjects[step.moduleSlug] : null;
        const nodeOrder = module?.meta?.nodeOrder || null;
        const position = module
            ? getStepPosition(step.id, module.nodes || [], module.edges || [], nodeOrder)
            : { stepNumber: null, totalSteps: null };

        renderNodeReader(contentEl, {
            ...step,
            label: plainLabel(step.label),
            targets: step.targets || [],
        }, {
            projectName: project,
            moduleOptions,
            stepNumber: position.stepNumber,
            totalSteps: position.totalSteps,
            onOpenModule: (slug) => {
                window.location.href = buildBackLink(project, slug, "");
            },
            onCopied: () => {},
        });
    } catch (error) {
        titleEl.textContent = "Error";
        contentEl.innerHTML = `<p class="reader-muted"><i class="icon-alert-circle"></i> ${error.message}</p>`;
    }
}

bootstrap();

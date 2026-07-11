import { resolveRunStatus } from "./run-status.js";

function isExecutableStep(node) {
    const type = node?.type || "feature";
    return type !== "subproject";
}

export function computeScopeCoverage(data) {
    if (!data) {
        return {
            totalSteps: 0,
            executed: 0,
            pass: 0,
            fail: 0,
            blocked: 0,
            notRun: 0,
            modules: 0,
            executedPercent: 0,
            passPercent: 0,
        };
    }

    let totalSteps = 0;
    let pass = 0;
    let fail = 0;
    let blocked = 0;
    let notRun = 0;
    let modules = 0;

    const overviewNodes = data.overview?.nodes || [];
    modules = overviewNodes.length || Object.keys(data.subProjects || {}).length;

    Object.values(data.subProjects || {}).forEach((module) => {
        (module.nodes || []).forEach((node) => {
            if (!isExecutableStep(node)) {
                return;
            }
            totalSteps += 1;
            const status = resolveRunStatus(node.runStatus);
            if (status === "pass") {
                pass += 1;
            } else if (status === "fail") {
                fail += 1;
            } else if (status === "blocked") {
                blocked += 1;
            } else {
                notRun += 1;
            }
        });
    });

    const executed = pass + fail + blocked;
    const executedPercent = totalSteps ? Math.round((executed / totalSteps) * 100) : 0;
    const passPercent = totalSteps ? Math.round((pass / totalSteps) * 100) : 0;

    return {
        totalSteps,
        executed,
        pass,
        fail,
        blocked,
        notRun,
        modules,
        executedPercent,
        passPercent,
    };
}

export function formatCoverageSummary(coverage) {
    if (!coverage.totalSteps) {
        return "No test steps yet";
    }
    return `${coverage.pass}/${coverage.totalSteps} pass · ${coverage.executedPercent}% executed · ${coverage.modules} module(s)`;
}

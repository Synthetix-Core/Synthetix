// @ts-check
const { defineConfig } = require("@playwright/test");
const path = require("path");

const repoRoot = path.resolve(__dirname, "../..");

module.exports = defineConfig({
    testDir: "./specs",
    timeout: 60_000,
    expect: { timeout: 10_000 },
    fullyParallel: true,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
    use: {
        baseURL: "http://127.0.0.1:5000",
        trace: "on-first-retry",
        screenshot: "only-on-failure",
    },
    webServer: {
        command: "python app.py",
        cwd: repoRoot,
        url: "http://127.0.0.1:5000",
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
            QA_GRAPH_DATA_DIR: path.join(repoRoot, "data", "e2e-ci"),
            QA_GRAPH_DEBUG: "false",
        },
    },
});

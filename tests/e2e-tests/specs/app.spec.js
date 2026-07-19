const { test, expect } = require("@playwright/test");

test.describe("App shell", () => {
    test("loads home page with sidebar and graph area", async ({ page }) => {
        await page.goto("/");
        await expect(page).toHaveTitle(/Synthetix Platform/);
        await expect(page.locator("#sidebar")).toBeVisible();
        await expect(page.locator("#graph-container")).toBeVisible();
        await expect(page.locator("#btn-new-project")).toBeVisible();
    });

    test("loads projects from API", async ({ page }) => {
        const responsePromise = page.waitForResponse(
            (response) => response.url().includes("/api/projects") && response.request().method() === "GET",
        );
        await page.goto("/");
        const response = await responsePromise;
        expect(response.ok()).toBeTruthy();
    });
});

test.describe("Navigation", () => {
    test("opens settings page", async ({ page }) => {
        await page.goto("/");
        await page.locator('a[href="settings.html"]').click();
        await expect(page).toHaveURL(/settings\.html$/);
        await expect(page.locator("#settings-form")).toBeVisible();
        await expect(page.locator(".settings-nav")).toBeVisible();
        await expect(page.locator('[data-settings-section="general"]')).toBeVisible();
        // Workspace card lives in another rubrique (hidden until selected).
        await page.locator('[data-settings-section="workspace"]').click();
        await expect(page.locator("#workspace-profile-card")).toBeVisible();
    });

    test("opens integrations rubrique", async ({ page }) => {
        await page.goto("/settings.html#integrations");
        await expect(page.locator("#settings-form")).toBeVisible();
        await expect(page.locator("#integration-jira")).toBeVisible();
        await expect(page.locator("#integration-xray")).toBeVisible();
    });
});

test.describe("Scope UI", () => {
    test("opens new scope modal", async ({ page }) => {
        await page.goto("/");
        await page.locator("#btn-new-project").click();
        await expect(page.locator("#modal-overlay")).not.toHaveClass(/hidden/);
        await expect(page.locator("#project-name-input")).toBeVisible();
    });

    test("save indicator hidden on fresh load without edits", async ({ page }) => {
        await page.goto("/");
        await page.waitForLoadState("networkidle");
        const indicator = page.locator("#save-indicator");
        await expect(indicator).toHaveClass(/hidden/);
    });
});

test.describe("Export modal", () => {
    test("opens export dialog", async ({ page }) => {
        await page.goto("/");
        await page.locator("#btn-export").click();
        await expect(page.locator("#export-overlay")).not.toHaveClass(/hidden/);
        await expect(page.locator("#export-run")).toBeVisible();
    });
});

(function () {
    "use strict";

    const THEME_KEY = "synthetix-theme";

    function getTheme() {
        return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    }

    function setTheme(theme) {
        document.documentElement.setAttribute("data-theme", theme);
        localStorage.setItem(THEME_KEY, theme);
    }

    document.getElementById("theme-toggle")?.addEventListener("click", () => {
        setTheme(getTheme() === "dark" ? "light" : "dark");
    });

    const header = document.getElementById("header");
    window.addEventListener("scroll", () => {
        header?.classList.toggle("is-scrolled", window.scrollY > 8);
    }, { passive: true });

    const menuToggle = document.getElementById("menu-toggle");
    const mobileMenu = document.getElementById("mobile-menu");
    menuToggle?.addEventListener("click", () => {
        const open = mobileMenu?.hidden;
        mobileMenu.hidden = !open;
        menuToggle.setAttribute("aria-expanded", String(open));
    });
    mobileMenu?.querySelectorAll("a").forEach((link) => {
        link.addEventListener("click", () => {
            mobileMenu.hidden = true;
            menuToggle.setAttribute("aria-expanded", "false");
        });
    });

    const tabs = document.querySelectorAll(".install__tab");
    tabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            const id = tab.dataset.tab;
            tabs.forEach((t) => {
                const active = t === tab;
                t.classList.toggle("is-active", active);
                t.setAttribute("aria-selected", String(active));
            });
            document.querySelectorAll(".install__panel").forEach((panel) => {
                const show = panel.id === `panel-${id}`;
                panel.hidden = !show;
                panel.classList.toggle("is-active", show);
            });
        });
    });

    document.querySelectorAll(".copy-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            const pre = btn.closest(".code")?.querySelector("pre");
            const text = pre?.textContent?.trim() || "";
            navigator.clipboard.writeText(text).then(() => {
                const prev = btn.textContent;
                btn.textContent = "Copied";
                setTimeout(() => { btn.textContent = prev; }, 1500);
            }).catch(() => {
                btn.textContent = "Failed";
            });
        });
    });
})();

export class TagInput {
    constructor(containerId, { onChange } = {}) {
        this.container = document.getElementById(containerId);
        this.tags = [];
        this.onChange = onChange;
        this.renderShell();
    }

    renderShell() {
        this.container.innerHTML = `
            <div class="tags-wrap">
                <div class="tags-list"></div>
                <input type="text" class="tags-input" placeholder="Add tag">
            </div>
        `;
        this.listEl = this.container.querySelector(".tags-list");
        this.inputEl = this.container.querySelector(".tags-input");

        this.inputEl.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                this.addFromInput();
            }
            if (event.key === "Backspace" && !this.inputEl.value && this.tags.length) {
                this.tags.pop();
                this.renderTags();
                this.onChange?.(this.tags);
            }
        });

        this.inputEl.addEventListener("blur", () => this.addFromInput());
    }

    load(tags = []) {
        this.tags = [...tags];
        this.renderTags();
    }

    getTags() {
        return [...this.tags];
    }

    addFromInput() {
        const value = this.inputEl.value.trim().replace(/,/g, "");
        if (!value || this.tags.includes(value)) {
            this.inputEl.value = "";
            return;
        }
        this.tags.push(value);
        this.inputEl.value = "";
        this.renderTags();
        this.onChange?.(this.tags);
    }

    renderTags() {
        this.listEl.innerHTML = "";
        this.tags.forEach((tag) => {
            const chip = document.createElement("span");
            chip.className = "tag-chip";
            chip.innerHTML = `${tag}<button type="button" aria-label="Remove"><i class="icon-x"></i></button>`;
            chip.querySelector("button").onclick = () => {
                this.tags = this.tags.filter((t) => t !== tag);
                this.renderTags();
                this.onChange?.(this.tags);
            };
            this.listEl.appendChild(chip);
        });
    }
}

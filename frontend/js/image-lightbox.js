const ZOOM_MIN = 0.25;
const ZOOM_MAX = 6;
const ZOOM_STEP = 0.25;

let overlay = null;
let imageEl = null;
let viewportEl = null;
let scaleLabelEl = null;
let captionEl = null;

const state = {
    scale: 1,
    fitScale: 1,
    translateX: 0,
    translateY: 0,
    dragging: false,
    dragStartX: 0,
    dragStartY: 0,
    dragOriginX: 0,
    dragOriginY: 0,
};

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function getDisplayedSize() {
    return {
        width: (imageEl?.naturalWidth || 0) * state.scale,
        height: (imageEl?.naturalHeight || 0) * state.scale,
    };
}

function canPan() {
    if (!viewportEl || !imageEl?.naturalWidth) {
        return false;
    }
    const { width, height } = getDisplayedSize();
    const padding = 12;
    return width > viewportEl.clientWidth - padding || height > viewportEl.clientHeight - padding;
}

function clampPan() {
    if (!viewportEl || !imageEl) {
        return;
    }

    const { width, height } = getDisplayedSize();
    const maxX = Math.max(0, (width - viewportEl.clientWidth) / 2 + 16);
    const maxY = Math.max(0, (height - viewportEl.clientHeight) / 2 + 16);

    state.translateX = clamp(state.translateX, -maxX, maxX);
    state.translateY = clamp(state.translateY, -maxY, maxY);

    if (!canPan()) {
        state.translateX = 0;
        state.translateY = 0;
    }
}

function applyTransform() {
    if (!imageEl) {
        return;
    }

    clampPan();
    imageEl.style.transform = [
        "translate(-50%, -50%)",
        `translate(${state.translateX}px, ${state.translateY}px)`,
        `scale(${state.scale})`,
    ].join(" ");

    if (scaleLabelEl) {
        scaleLabelEl.textContent = `${Math.round(state.scale * 100)}%`;
    }
    if (viewportEl) {
        viewportEl.classList.toggle("image-lightbox-pannable", canPan());
    }
}

function resetView(fit = true) {
    if (!imageEl || !viewportEl) {
        return;
    }

    state.translateX = 0;
    state.translateY = 0;
    state.scale = 1;
    state.fitScale = 1;

    if (!fit) {
        applyTransform();
        return;
    }

    const naturalWidth = imageEl.naturalWidth || 1;
    const naturalHeight = imageEl.naturalHeight || 1;
    const padding = 24;
    const fitScale = Math.min(
        (viewportEl.clientWidth - padding) / naturalWidth,
        (viewportEl.clientHeight - padding) / naturalHeight,
        1,
    );
    state.fitScale = clamp(fitScale, ZOOM_MIN, ZOOM_MAX);
    state.scale = state.fitScale;
    applyTransform();
}

function setZoom(nextScale, originX = null, originY = null) {
    if (!viewportEl) {
        return;
    }

    const prevScale = state.scale;
    const scale = clamp(nextScale, ZOOM_MIN, ZOOM_MAX);
    if (originX !== null && originY !== null && prevScale !== scale) {
        const rect = viewportEl.getBoundingClientRect();
        const centerX = originX - rect.left - rect.width / 2;
        const centerY = originY - rect.top - rect.height / 2;
        const ratio = scale / prevScale;
        state.translateX = centerX - (centerX - state.translateX) * ratio;
        state.translateY = centerY - (centerY - state.translateY) * ratio;
    }
    state.scale = scale;
    applyTransform();
}

function startDrag(event) {
    if (!canPan() || event.button !== 0) {
        return;
    }

    event.preventDefault();
    state.dragging = true;
    state.dragStartX = event.clientX;
    state.dragStartY = event.clientY;
    state.dragOriginX = state.translateX;
    state.dragOriginY = state.translateY;

    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    viewportEl?.classList.add("image-lightbox-dragging");
}

function moveDrag(event) {
    if (!state.dragging) {
        return;
    }
    event.preventDefault();
    state.translateX = state.dragOriginX + (event.clientX - state.dragStartX);
    state.translateY = state.dragOriginY + (event.clientY - state.dragStartY);
    applyTransform();
}

function endDrag(event) {
    if (!state.dragging) {
        return;
    }

    state.dragging = false;
    viewportEl?.classList.remove("image-lightbox-dragging");

    const target = event.currentTarget;
    if (target?.hasPointerCapture?.(event.pointerId)) {
        target.releasePointerCapture(event.pointerId);
    }
}

function bindPanHandlers(element) {
    if (!element) {
        return;
    }
    element.addEventListener("pointerdown", startDrag);
    element.addEventListener("pointermove", moveDrag);
    element.addEventListener("pointerup", endDrag);
    element.addEventListener("pointercancel", endDrag);
}

function ensureLightbox() {
    if (overlay) {
        return;
    }

    overlay = document.createElement("div");
    overlay.id = "image-lightbox-overlay";
    overlay.className = "image-lightbox-overlay hidden";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = `
        <div class="image-lightbox-shell">
            <header class="image-lightbox-toolbar">
                <p id="image-lightbox-caption" class="image-lightbox-caption"></p>
                <div class="image-lightbox-actions">
                    <button type="button" class="btn btn-icon image-lightbox-btn" data-action="zoom-out" title="Zoom out" aria-label="Zoom out">
                        <i class="icon-zoom-out"></i>
                    </button>
                    <span id="image-lightbox-scale" class="image-lightbox-scale">100%</span>
                    <button type="button" class="btn btn-icon image-lightbox-btn" data-action="zoom-in" title="Zoom in" aria-label="Zoom in">
                        <i class="icon-zoom-in"></i>
                    </button>
                    <button type="button" class="btn btn-icon image-lightbox-btn" data-action="fit" title="Fit to screen" aria-label="Fit to screen">
                        <i class="icon-maximize"></i>
                    </button>
                    <button type="button" class="btn btn-icon image-lightbox-btn" data-action="actual" title="Actual size (100%)" aria-label="Actual size">
                        <i class="icon-scan"></i>
                    </button>
                    <button type="button" class="btn btn-icon image-lightbox-btn" data-action="close" title="Close" aria-label="Close preview">
                        <i class="icon-x"></i>
                    </button>
                </div>
            </header>
            <div id="image-lightbox-viewport" class="image-lightbox-viewport">
                <img id="image-lightbox-image" class="image-lightbox-image" alt="" draggable="false">
            </div>
            <p class="image-lightbox-hint"><i class="icon-move"></i> Drag to move after zoom · Scroll to zoom · Esc to close</p>
        </div>
    `;

    document.body.appendChild(overlay);

    imageEl = overlay.querySelector("#image-lightbox-image");
    viewportEl = overlay.querySelector("#image-lightbox-viewport");
    scaleLabelEl = overlay.querySelector("#image-lightbox-scale");
    captionEl = overlay.querySelector("#image-lightbox-caption");

    overlay.addEventListener("click", (event) => {
        if (event.target === overlay) {
            closeImageLightbox();
        }
    });

    overlay.querySelectorAll("[data-action]").forEach((button) => {
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            const action = button.dataset.action;
            if (action === "close") {
                closeImageLightbox();
            } else if (action === "zoom-in") {
                setZoom(state.scale + ZOOM_STEP);
            } else if (action === "zoom-out") {
                setZoom(state.scale - ZOOM_STEP);
            } else if (action === "fit") {
                resetView(true);
            } else if (action === "actual") {
                state.translateX = 0;
                state.translateY = 0;
                state.scale = 1;
                applyTransform();
            }
        });
    });

    viewportEl.addEventListener("wheel", (event) => {
        event.preventDefault();
        const delta = event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
        setZoom(state.scale + delta, event.clientX, event.clientY);
    }, { passive: false });

    bindPanHandlers(viewportEl);
    bindPanHandlers(imageEl);

    imageEl.addEventListener("dragstart", (event) => event.preventDefault());

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && overlay && !overlay.classList.contains("hidden")) {
            closeImageLightbox();
        }
    });
}

export function openImageLightbox(src, alt = "", caption = "") {
    if (!src) {
        return;
    }

    ensureLightbox();
    state.translateX = 0;
    state.translateY = 0;
    state.scale = 1;
    state.dragging = false;

    captionEl.textContent = caption || alt || "Screenshot";
    imageEl.alt = alt || "Screenshot";
    imageEl.onload = () => {
        resetView(true);
        requestAnimationFrame(() => resetView(true));
    };
    imageEl.src = src;

    overlay.classList.remove("hidden");
    overlay.setAttribute("aria-hidden", "false");
    document.body.classList.add("image-lightbox-open");
    overlay.querySelector('[data-action="zoom-in"]')?.focus();
}

export function closeImageLightbox() {
    if (!overlay) {
        return;
    }

    state.dragging = false;
    viewportEl?.classList.remove("image-lightbox-dragging");
    overlay.classList.add("hidden");
    overlay.setAttribute("aria-hidden", "true");
    document.body.classList.remove("image-lightbox-open");
    if (imageEl) {
        imageEl.removeAttribute("src");
    }
}

export function bindReaderImageLightbox(root) {
    if (!root) {
        return;
    }

    root.querySelectorAll(".reader-image-trigger").forEach((trigger) => {
        trigger.onclick = () => {
            const img = trigger.querySelector("img");
            const src = trigger.dataset.imageSrc || img?.src || "";
            const alt = img?.alt || "";
            const caption = trigger.dataset.imageCaption || alt;
            openImageLightbox(src, alt, caption);
        };
    });
}

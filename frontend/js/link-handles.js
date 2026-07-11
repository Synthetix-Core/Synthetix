import { findGroupBorderHover, isGroupRef } from "./group-edges.js";

const GROUP_EDGE_THRESHOLD_PX = 40;
const NODE_HANDLE_GAP = 7;
const GROUP_HANDLE_GAP = 7;

export class LinkHandles {
    constructor(network, overlayRoot, { onConnect, getDefaultDependency, getGroups }) {
        this.network = network;
        this.overlayRoot = overlayRoot;
        this.onConnect = onConnect;
        this.getDefaultDependency = getDefaultDependency;
        this.getGroups = getGroups || (() => []);
        this.dragFrom = null;
        this.dragFromSide = "right";
        this.handledConnectAt = 0;
        this.enabled = true;
        this.activeGroupHandle = null;
        this.lastPointer = null;

        this.layer = document.createElement("div");
        this.layer.className = "link-handles-layer";
        this.nodeHandlesEl = document.createElement("div");
        this.nodeHandlesEl.className = "link-handles-host";
        this.groupHandlesEl = document.createElement("div");
        this.groupHandlesEl.className = "link-handles-host link-handles-group-host";

        this.svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        this.svg.classList.add("link-drag-svg");
        this.previewLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
        this.previewLine.setAttribute("stroke-width", "2");
        this.previewLine.setAttribute("stroke", "var(--accent, #2563eb)");
        this.previewLine.setAttribute("stroke-dasharray", "6 4");
        this.previewLine.style.display = "none";
        this.svg.appendChild(this.previewLine);

        this.layer.appendChild(this.svg);
        this.layer.appendChild(this.nodeHandlesEl);
        this.layer.appendChild(this.groupHandlesEl);
        overlayRoot.appendChild(this.layer);

        this.onMove = this.onMove.bind(this);
        this.onUp = this.onUp.bind(this);
        this.onPointerMove = this.onPointerMove.bind(this);
        this.onPointerLeave = this.onPointerLeave.bind(this);
        this.refreshNodeHandles = this.refreshNodeHandles.bind(this);

        document.addEventListener("mousemove", this.onPointerMove, true);
        overlayRoot.addEventListener("mouseleave", this.onPointerLeave);
        network.on("afterDrawing", this.refreshNodeHandles);
        network.on("zoom", this.refreshNodeHandles);
        network.on("viewChanged", this.refreshNodeHandles);
        network.on("dragging", this.refreshNodeHandles);
        network.on("dragEnd", this.refreshNodeHandles);
    }

    isHandleInView(domX, domY) {
        const rect = this.overlayRoot.getBoundingClientRect();
        const marginTop = 12;
        const marginRight = 12;
        const marginBottom = 12;
        const marginLeft = 48;
        return domX >= marginLeft
            && domX <= rect.width - marginRight
            && domY >= marginTop
            && domY <= rect.height - marginBottom;
    }

    isDomBoxInView(domBox) {
        const rect = this.overlayRoot.getBoundingClientRect();
        const margin = 8;
        if (domBox.right - domBox.left < 4 || domBox.bottom - domBox.top < 4) {
            return false;
        }
        return domBox.right >= margin
            && domBox.left <= rect.width - margin
            && domBox.bottom >= margin
            && domBox.top <= rect.height - margin;
    }

    getRenderableNodeIds() {
        try {
            const inView = this.network.getNodesInViewport?.();
            if (Array.isArray(inView) && inView.length) {
                return inView.map((id) => String(id));
            }
        } catch {
            /* fallback */
        }
        return Object.keys(this.network.getPositions());
    }

    isPointerOverCanvas(clientX, clientY) {
        const rect = this.overlayRoot.getBoundingClientRect();
        return clientX >= rect.left && clientX <= rect.right
            && clientY >= rect.top && clientY <= rect.bottom;
    }

    domPointFromEvent(event) {
        const rect = this.overlayRoot.getBoundingClientRect();
        return {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
        };
    }

    nodeDomBox(nodeId) {
        try {
            const box = this.network.getBoundingBox(nodeId);
            if (!box) {
                return null;
            }
            const topLeft = this.network.canvasToDOM({ x: box.left, y: box.top });
            const bottomRight = this.network.canvasToDOM({ x: box.right, y: box.bottom });
            return {
                left: topLeft.x,
                top: topLeft.y,
                right: bottomRight.x,
                bottom: bottomRight.y,
            };
        } catch {
            return null;
        }
    }

    sideDomPoint(domBox, side) {
        if (side === "left") {
            return { x: domBox.left, y: (domBox.top + domBox.bottom) / 2 };
        }
        if (side === "right") {
            return { x: domBox.right, y: (domBox.top + domBox.bottom) / 2 };
        }
        if (side === "top") {
            return { x: (domBox.left + domBox.right) / 2, y: domBox.top };
        }
        if (side === "bottom") {
            return { x: (domBox.left + domBox.right) / 2, y: domBox.bottom };
        }
        return { x: domBox.right, y: (domBox.top + domBox.bottom) / 2 };
    }

    canvasAnchorToDom(anchor, gap = NODE_HANDLE_GAP) {
        const dom = this.network.canvasToDOM({ x: anchor.x, y: anchor.y });
        if (anchor.side === "left") {
            return { x: dom.x - gap, y: dom.y };
        }
        if (anchor.side === "right") {
            return { x: dom.x + gap, y: dom.y };
        }
        if (anchor.side === "top") {
            return { x: dom.x, y: dom.y - gap };
        }
        if (anchor.side === "bottom") {
            return { x: dom.x, y: dom.y + gap };
        }
        return { x: dom.x + gap, y: dom.y };
    }

    createHandleButton({ ref, side, className, title, domX, domY }) {
        const handle = document.createElement("button");
        handle.type = "button";
        handle.className = className;
        handle.dataset.ref = ref;
        handle.dataset.side = side;
        handle.title = title;
        handle.innerHTML = '<span class="link-handle-plus" aria-hidden="true">+</span>';
        handle.style.left = `${domX}px`;
        handle.style.top = `${domY}px`;
        handle.addEventListener("mousedown", (event) => this.startDrag(event, ref, side));
        return handle;
    }

    refreshNodeHandles() {
        if (!this.enabled || this.dragFrom) {
            return;
        }

        this.nodeHandlesEl.innerHTML = "";
        this.getRenderableNodeIds().forEach((nodeId) => {
            const domBox = this.nodeDomBox(nodeId);
            if (!domBox || !this.isDomBoxInView(domBox)) {
                return;
            }
            const side = "right";
            const point = this.sideDomPoint(domBox, side);
            const canvas = this.network.DOMtoCanvas(point);
            const dom = this.canvasAnchorToDom({ x: canvas.x, y: canvas.y, side }, NODE_HANDLE_GAP);
            if (!this.isHandleInView(dom.x, dom.y)) {
                return;
            }
            this.nodeHandlesEl.appendChild(this.createHandleButton({
                ref: nodeId,
                side,
                className: "link-handle link-handle-node",
                title: "Drag to link",
                domX: dom.x,
                domY: dom.y,
            }));
        });

        this.resizeSvg();
        if (this.lastPointer) {
            this.updateGroupHover(this.lastPointer);
        }
    }

    renderGroupHandle(target) {
        this.groupHandlesEl.innerHTML = "";
        if (!target?.canvas) {
            this.activeGroupHandle = null;
            return;
        }

        this.activeGroupHandle = target;
        const dom = this.canvasAnchorToDom({
            x: target.canvas.x,
            y: target.canvas.y,
            side: target.side,
        }, GROUP_HANDLE_GAP);

        if (this.isHandleInView(dom.x, dom.y)) {
            this.groupHandlesEl.appendChild(this.createHandleButton({
                ref: target.ref,
                side: target.side,
                className: "link-handle link-handle-group",
                title: "Drag to link group",
                domX: dom.x,
                domY: dom.y,
            }));
        }
        this.resizeSvg();
    }

    updateGroupHover(event) {
        if (!this.enabled || this.dragFrom) {
            return;
        }

        const domPoint = this.domPointFromEvent(event);
        const groupHit = findGroupBorderHover(
            domPoint,
            this.network,
            this.getGroups(),
            GROUP_EDGE_THRESHOLD_PX,
        );

        if (!groupHit) {
            if (this.activeGroupHandle) {
                this.renderGroupHandle(null);
            }
            return;
        }

        if (this.activeGroupHandle
            && this.activeGroupHandle.ref === groupHit.ref
            && this.activeGroupHandle.side === groupHit.side) {
            return;
        }

        this.renderGroupHandle(groupHit);
    }

    setEnabled(enabled) {
        this.enabled = enabled;
        this.layer.style.display = enabled ? "block" : "none";
        if (!enabled) {
            this.clearHandles();
        } else {
            this.refreshNodeHandles();
        }
    }

    clearHandles() {
        this.nodeHandlesEl.innerHTML = "";
        this.groupHandlesEl.innerHTML = "";
        this.activeGroupHandle = null;
    }

    onPointerMove(event) {
        if (!this.enabled || this.dragFrom) {
            return;
        }
        if (!this.isPointerOverCanvas(event.clientX, event.clientY)) {
            this.lastPointer = null;
            this.renderGroupHandle(null);
            return;
        }
        this.lastPointer = event;
        this.updateGroupHover(event);
    }

    onPointerLeave() {
        if (!this.dragFrom) {
            this.lastPointer = null;
            this.renderGroupHandle(null);
        }
    }

    resizeSvg() {
        const rect = this.overlayRoot.getBoundingClientRect();
        this.svg.setAttribute("width", rect.width);
        this.svg.setAttribute("height", rect.height);
    }

    getDragAnchor(ref, side = "right") {
        if (isGroupRef(ref) && this.activeGroupHandle?.ref === ref) {
            return this.canvasAnchorToDom({
                x: this.activeGroupHandle.canvas.x,
                y: this.activeGroupHandle.canvas.y,
                side: this.activeGroupHandle.side,
            }, GROUP_HANDLE_GAP);
        }

        const domBox = this.nodeDomBox(ref);
        if (!domBox) {
            return null;
        }
        const point = this.sideDomPoint(domBox, side);
        return this.canvasAnchorToDom({
            x: this.network.DOMtoCanvas(point).x,
            y: this.network.DOMtoCanvas(point).y,
            side,
        }, NODE_HANDLE_GAP);
    }

    findTargetRef(domPoint) {
        const group = findGroupBorderHover(domPoint, this.network, this.getGroups(), 24);
        if (group) {
            return group.ref;
        }
        const node = this.network.getNodeAt(domPoint);
        if (node !== undefined && node !== null) {
            return String(node);
        }

        const positions = this.network.getPositions();
        let closestId = null;
        let closestDist = Infinity;
        Object.entries(positions).forEach(([id, pos]) => {
            const dom = this.network.canvasToDOM(pos);
            const dist = Math.hypot(dom.x - domPoint.x, dom.y - domPoint.y);
            if (dist < closestDist && dist < 48) {
                closestDist = dist;
                closestId = id;
            }
        });
        return closestId;
    }

    startDrag(event, ref, side = "right") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
        this.dragFrom = String(ref);
        this.dragFromSide = side;
        this.previewLine.style.display = "block";
        document.addEventListener("mousemove", this.onMove);
        document.addEventListener("mouseup", this.onUp);
        this.overlayRoot.classList.add("mode-drag-link");
    }

    onMove(event) {
        if (!this.dragFrom) {
            return;
        }
        const from = this.getDragAnchor(this.dragFrom, this.dragFromSide);
        if (!from) {
            return;
        }
        const pointer = this.domPointFromEvent(event);
        this.previewLine.setAttribute("x1", from.x);
        this.previewLine.setAttribute("y1", from.y);
        this.previewLine.setAttribute("x2", pointer.x);
        this.previewLine.setAttribute("y2", pointer.y);
    }

    onUp(event) {
        document.removeEventListener("mousemove", this.onMove);
        document.removeEventListener("mouseup", this.onUp);
        this.previewLine.style.display = "none";
        this.overlayRoot.classList.remove("mode-drag-link");

        if (!this.dragFrom) {
            return;
        }

        const domPoint = this.domPointFromEvent(event);
        const target = this.findTargetRef(domPoint);
        const from = this.dragFrom;

        this.dragFrom = null;
        this.dragFromSide = "right";

        if (target && String(target) !== from) {
            this.onConnect?.(from, target, this.getDefaultDependency?.());
            this.handledConnectAt = Date.now();
        }

        this.refreshNodeHandles();
        if (this.lastPointer) {
            this.updateGroupHover(this.lastPointer);
        }
    }

    isDragging() {
        return Boolean(this.dragFrom);
    }

    recentlyHandledConnect() {
        return Date.now() - (this.handledConnectAt || 0) < 500;
    }
}

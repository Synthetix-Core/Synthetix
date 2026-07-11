export class HistoryManager {
    constructor(maxSize = 100) {
        this.maxSize = maxSize;
        this.undoStack = [];
        this.redoStack = [];
        this.suspended = false;
        this.lastFingerprint = "";
    }

    fingerprint(snapshot) {
        return JSON.stringify(snapshot);
    }

    push(snapshot) {
        if (this.suspended || !snapshot?.data) {
            return;
        }

        const next = this.fingerprint(snapshot);
        if (next === this.lastFingerprint) {
            return;
        }

        this.undoStack.push(snapshot);
        if (this.undoStack.length > this.maxSize) {
            this.undoStack.shift();
        }
        this.lastFingerprint = next;
        this.redoStack = [];
    }

    remember(snapshot) {
        this.lastFingerprint = this.fingerprint(snapshot);
    }

    canUndo() {
        return this.undoStack.length > 0;
    }

    canRedo() {
        return this.redoStack.length > 0;
    }

    undo(currentSnapshot) {
        if (!this.canUndo()) {
            return null;
        }
        this.redoStack.push(currentSnapshot);
        const restored = this.undoStack.pop();
        this.lastFingerprint = this.fingerprint(restored);
        return restored;
    }

    redo(currentSnapshot) {
        if (!this.canRedo()) {
            return null;
        }
        this.undoStack.push(currentSnapshot);
        const restored = this.redoStack.pop();
        this.lastFingerprint = this.fingerprint(restored);
        return restored;
    }

    clear() {
        this.undoStack = [];
        this.redoStack = [];
        this.lastFingerprint = "";
    }

    runSuspended(callback) {
        this.suspended = true;
        try {
            return callback();
        } finally {
            this.suspended = false;
        }
    }
}

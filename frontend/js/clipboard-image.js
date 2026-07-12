import { getActiveWorkspaceProfile, getWorkspaceProfileHeaders } from "./profile-store.js";

export function resolveImageUrl(url) {
    const value = String(url || "").trim();
    if (!value) {
        return "";
    }
    if (/^(https?:|data:|blob:)/i.test(value)) {
        return value;
    }

    const path = value.startsWith("/") ? value : `/${value}`;
    let resolved = `${window.location.origin}${path}`;

    if (path.startsWith("/api/attachments/")) {
        const profile = getActiveWorkspaceProfile();
        if (profile && profile !== "default") {
            resolved += `${resolved.includes("?") ? "&" : "?"}profile=${encodeURIComponent(profile)}`;
        }
    }

    return resolved;
}

export function isLikelyImageValue(value) {
    const url = String(value || "").trim();
    if (!url) {
        return false;
    }
    return /^(https?:|data:image|blob:|\/api\/attachments\/|\/attachments\/)/i.test(url);
}

export async function fetchImageBlob(imageUrl) {
    const resolved = resolveImageUrl(imageUrl);
    if (!resolved) {
        throw new Error("Missing image URL");
    }
    const response = await fetch(resolved, {
        credentials: "same-origin",
        headers: getWorkspaceProfileHeaders(),
    });
    if (!response.ok) {
        throw new Error(`Failed to fetch image (${response.status})`);
    }
    return response.blob();
}

export async function blobToPngBlob(blob) {
    if (blob.type === "image/png") {
        return blob;
    }
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    return new Promise((resolve, reject) => {
        canvas.toBlob((png) => (png ? resolve(png) : reject(new Error("PNG conversion failed"))), "image/png");
    });
}

export async function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Failed to read image"));
        reader.readAsDataURL(blob);
    });
}

export async function copyImageToClipboard(imageUrl, onCopied) {
    try {
        const blob = await fetchImageBlob(imageUrl);
        const pngBlob = await blobToPngBlob(blob);

        if (navigator.clipboard?.write && window.ClipboardItem) {
            await navigator.clipboard.write([
                new ClipboardItem({ "image/png": pngBlob }),
            ]);
            onCopied?.("Image copied", "success");
            return true;
        }

        onCopied?.("Image copy not supported in this browser", "warning");
        return false;
    } catch {
        onCopied?.("Copy image failed", "error");
        return false;
    }
}

export function normalizeImageFile(file) {
    if (!file || file.size <= 0) {
        return null;
    }
    if (file.type?.startsWith("image/")) {
        return file;
    }
    const name = file.name && /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)
        ? file.name
        : "pasted-image.png";
    return new File([file], name, { type: "image/png" });
}

export function extractImageFileFromClipboard(dataTransfer) {
    if (!dataTransfer) {
        return null;
    }

    const fileList = dataTransfer.files;
    if (fileList?.length) {
        for (const file of fileList) {
            const normalized = normalizeImageFile(file);
            if (normalized) {
                return normalized;
            }
        }
    }

    const items = dataTransfer.items;
    if (items) {
        for (const item of items) {
            if (!item.type?.startsWith("image/") && item.kind !== "file") {
                continue;
            }
            const normalized = normalizeImageFile(item.getAsFile());
            if (normalized) {
                return normalized;
            }
        }
    }

    return null;
}

export function clipboardDataMayContainImage(dataTransfer) {
    if (!dataTransfer) {
        return false;
    }
    if (dataTransfer.files?.length) {
        return [...dataTransfer.files].some((file) => isImageFile(file));
    }
    const items = dataTransfer.items;
    if (!items) {
        return false;
    }
    for (const item of items) {
        if (item.type.startsWith("image/") || item.kind === "file") {
            return true;
        }
    }
    return false;
}

export async function readImageFileFromSystemClipboard() {
    if (!navigator.clipboard?.read) {
        return null;
    }
    try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
            for (const type of item.types) {
                if (!type.startsWith("image/")) {
                    continue;
                }
                const blob = await item.getType(type);
                const ext = type.includes("jpeg") ? ".jpg" : type.includes("webp") ? ".webp" : ".png";
                return normalizeImageFile(new File([blob], `pasted-image${ext}`, { type }));
            }
        }
    } catch {
        return null;
    }
    return null;
}

function isImageFile(file) {
    if (!file) {
        return false;
    }
    if (file.type?.startsWith("image/")) {
        return true;
    }
    return /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(file.name || ""));
}

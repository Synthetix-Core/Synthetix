export function resolveImageUrl(url) {
    const value = String(url || "").trim();
    if (!value) {
        return "";
    }
    if (/^(https?:|data:|blob:)/i.test(value)) {
        return value;
    }
    if (value.startsWith("/")) {
        return `${window.location.origin}${value}`;
    }
    return value;
}

export async function fetchImageBlob(imageUrl) {
    const resolved = resolveImageUrl(imageUrl);
    if (!resolved) {
        throw new Error("Missing image URL");
    }
    const response = await fetch(resolved, { credentials: "same-origin" });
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

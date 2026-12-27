export interface CompressedImage {
  dataUrl: string;
  bytes: number;
}

const ALLOWED_IMAGE_RE = /^image\/(png|jpe?g|webp|gif|avif|svg\+xml)$/i;
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const TARGET_MAX_BYTES = 320 * 1024;

export function isSupportedImageFile(file: File): boolean {
  return ALLOWED_IMAGE_RE.test(file.type) || /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(file.name);
}

async function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(blob);
  });
}

async function loadDrawable(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file);
      return {
        source: bmp,
        width: bmp.width,
        height: bmp.height,
        cleanup: () => bmp.close(),
      };
    } catch {
      // Fall through to HTMLImageElement
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("图片解码失败"));
      image.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/**
 * Compresses an image to a compact inline data URL (WebP with JPEG fallback)
 * so it works identically in local browser storage and Supabase document sync
 * without requiring external file hosting.
 */
export async function fileToCompressedDataUrl(
  file: File,
  options?: { maxBytes?: number; maxDimension?: number }
): Promise<CompressedImage> {
  if (!isSupportedImageFile(file)) {
    throw new Error(`不支持的图片格式：${file.name}`);
  }
  if (file.size === 0) {
    throw new Error(`图片为空：${file.name}`);
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error(`图片过大（超过 25MB）：${file.name}`);
  }

  const targetMax = options?.maxBytes ?? TARGET_MAX_BYTES;

  // Preserve animated GIFs / SVGs as-is when already small.
  if ((file.type === "image/gif" || file.type.includes("svg")) && file.size <= targetMax) {
    const dataUrl = await readAsDataUrl(file);
    return { dataUrl, bytes: Math.round((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75) };
  }

  const { source, width, height, cleanup } = await loadDrawable(file);
  try {
    let scale = Math.min(1, (options?.maxDimension ?? 1500) / Math.max(width, height || 1));
    const supportsWebP = (() => {
      try {
        const c = document.createElement("canvas");
        c.width = 1;
        c.height = 1;
        return c.toDataURL("image/webp").startsWith("data:image/webp");
      } catch {
        return false;
      }
    })();
    const mime = supportsWebP ? "image/webp" : "image/jpeg";

    for (let attempt = 0; attempt < 6; attempt++) {
      const w = Math.max(320, Math.round(width * scale));
      const h = Math.max(240, Math.round(height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("浏览器不支持图片压缩");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(source, 0, 0, w, h);

      const quality = Math.max(0.52, 0.84 - attempt * 0.07);
      const dataUrl = canvas.toDataURL(mime, quality);
      const bytes = Math.round(((dataUrl.split(",")[1]?.length || 0) * 3) / 4);
      if (bytes <= targetMax || attempt === 5) {
        return { dataUrl, bytes };
      }
      scale *= 0.82;
    }
    throw new Error("图片压缩失败");
  } finally {
    cleanup();
  }
}

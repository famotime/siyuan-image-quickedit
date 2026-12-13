import type { CommandId } from "@/core/command-settings.ts";
import { buildImageInfoLabel } from "@/core/formatters.ts";
import { loadDocumentEmbeddedAssetBytes } from "@/services/document-asset-stats.ts";
import type { ImageTarget } from "@/services/image-targets.ts";
import { getBlockById } from "@/services/kernel.ts";
import { quantizeRgbaBufferToMaxColors } from "@/services/palette-quantization.ts";

export interface ImageMetadata {
  bytes: number;
  colorDepth: number;
  format: string;
  height: number;
  mimeType: string;
  width: number;
}

export interface ProcessedImageOutput {
  blob: Blob;
  bytes: number;
  format: string;
  height: number;
  width: number;
}

export interface GeneratedImageResult {
  commandLabel: string;
  fileName: string;
  original: ImageMetadata;
  output: ProcessedImageOutput;
}

export interface SkippedImageResult {
  commandId?: CommandId;
  commandLabel: string;
  fileName: string;
  original: ImageMetadata;
  skipped: true;
}

export interface PreparedImageResult extends GeneratedImageResult {
  commandId: CommandId;
}

export interface InspectedImageTarget {
  bitmap: ImageBitmap;
  displayScale: number;
  fileName: string;
  original: ImageMetadata;
}

export const QUALITY_STEPS = [0.92, 0.86, 0.78, 0.7];
export const MAX_NATURAL_WIDTH = 1920;

export function clampScale(scale: number): number {
  return Math.min(1, Math.max(0.1, scale || 1));
}

function normalizeUrl(src: string): URL {
  const origin = typeof location !== "undefined" ? location.origin : "http://127.0.0.1:6806";
  return new URL(src, origin);
}

function getFileNameFromSrc(src: string): string {
  const pathname = normalizeUrl(src).pathname;
  const fileName = decodeURIComponent(pathname.split("/").pop() || "image");
  return fileName || "image";
}

function getDisplayScale(target: ImageTarget, width: number, height: number): number {
  const widthRatio = target.displayWidth > 0 ? target.displayWidth / width : 1;
  const heightRatio = target.displayHeight > 0 ? target.displayHeight / height : 1;
  return clampScale(Math.min(widthRatio, heightRatio, 1));
}

export async function fetchImageBlob(src: string): Promise<Blob> {
  const response = await fetch(normalizeUrl(src).href);
  if (!response.ok) {
    throw new Error(`无法读取图片资源：${response.status}`);
  }

  return response.blob();
}

async function detectColorDepth(bitmap: ImageBitmap, mimeType: string): Promise<number> {
  if (mimeType === "image/gif") {
    return 8;
  }

  if (mimeType === "image/jpeg" || mimeType === "image/jpg") {
    return 24;
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.min(64, bitmap.width));
  canvas.height = Math.max(1, Math.min(64, bitmap.height));
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      return 24;
    }

    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let index = 3; index < imageData.length; index += 4) {
      if (imageData[index] < 255) {
        return 32;
      }
    }

    return 24;
  }
  finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function inspectImageTarget(target: ImageTarget): Promise<InspectedImageTarget> {
  const blob = await fetchImageBlob(target.src);
  const bitmap = await createImageBitmap(blob);
  const mimeType = blob.type || "image/png";
  const format = mimeType.split("/")[1]?.toLowerCase() || "png";
  const colorDepth = await detectColorDepth(bitmap, mimeType);

  return {
    bitmap,
    displayScale: getDisplayScale(target, bitmap.width, bitmap.height),
    fileName: getFileNameFromSrc(target.src),
    original: {
      bytes: blob.size,
      colorDepth,
      format,
      height: bitmap.height,
      mimeType,
      width: bitmap.width,
    },
  };
}

export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  return canvas;
}

export async function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("无法导出处理后的图片。"));
        return;
      }

      resolve(blob);
    }, "image/webp", quality);
  });
}

export function prepareVariantCanvas(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  maxColors?: number,
): HTMLCanvasElement {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("无法创建图片处理画布。");
  }

  context.drawImage(bitmap, 0, 0, width, height);
  if (maxColors) {
    const imageData = context.getImageData(0, 0, width, height);
    imageData.data.set(quantizeRgbaBufferToMaxColors(imageData.data, maxColors));
    context.putImageData(imageData, 0, 0);
  }

  return canvas;
}

export async function buildImageInfoForTarget(target: ImageTarget): Promise<string> {
  const inspected = await inspectImageTarget(target);
  try {
    const block = await getBlockById(target.blockId);
    const documentEmbeddedAssetBytes = await loadDocumentEmbeddedAssetBytes(block?.root_id || target.blockId);

    return buildImageInfoLabel({
      documentEmbeddedAssetBytes,
      imageInfo: inspected.original,
    });
  }
  finally {
    inspected.bitmap.close();
  }
}

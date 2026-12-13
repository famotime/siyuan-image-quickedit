import {
  DEFAULT_SUPER_BLOCK_MERGE_OPTIONS,
  shouldSkipImageTarget,
  type DocumentBatchSkipOptions,
  type SuperBlockMergeOptions,
} from "@/core/command-settings.ts";
import {
  QUALITY_STEPS,
  canvasToBlob,
  createCanvas,
  fetchImageBlob,
  inspectImageTarget,
  type GeneratedImageResult,
  type ProcessedImageOutput,
  type SkippedImageResult,
} from "@/services/image-canvas.ts";
import type { ImageTarget } from "@/services/image-targets.ts";

export interface MergeBitmapInput {
  bitmap: ImageBitmap;
  targetWidth?: number;
}

export interface SuperBlockMergedImageResult {
  fileName: string;
  output: ProcessedImageOutput;
}

const ADD_BORDER_COMMAND_LABEL = "添加图像边框";
const MAX_CANVAS_DIMENSION = 16384;

export async function mergeBitmapsHorizontallyTopAligned(
  bitmaps: (ImageBitmap | MergeBitmapInput)[],
  options: SuperBlockMergeOptions = DEFAULT_SUPER_BLOCK_MERGE_OPTIONS,
): Promise<{ blob: Blob; height: number; width: number }> {
  const resolvedOptions = {
    ...DEFAULT_SUPER_BLOCK_MERGE_OPTIONS,
    ...options,
  };

  if (bitmaps.length === 0) {
    return {
      blob: new Blob([], { type: "image/webp" }),
      height: 0,
      width: 0,
    };
  }

  const normalizedInputs = bitmaps.map((item) => {
    if ("bitmap" in item && item.bitmap) {
      return {
        bitmap: item.bitmap,
        targetWidth: item.targetWidth && item.targetWidth > 0 ? item.targetWidth : undefined,
      };
    }

    const bitmap = item as ImageBitmap;
    return {
      bitmap,
      targetWidth: undefined,
    };
  });

  const hasAnyTargetWidth = normalizedInputs.some(item => Boolean(item.targetWidth));

  let items: { bitmap: ImageBitmap; renderHeight: number; renderWidth: number }[];

  if (normalizedInputs.length === 1 || !hasAnyTargetWidth) {
    items = normalizedInputs.map(({ bitmap }) => ({
      bitmap,
      renderHeight: bitmap.height,
      renderWidth: bitmap.width,
    }));
  }
  else {
    // 存在排版宽度设定：保持高清分辨率并按相对排版宽度比例缩放
    const scale = Math.max(
      1,
      ...normalizedInputs.map(({ bitmap, targetWidth }) => {
        const layoutWidth = targetWidth ?? bitmap.width;
        return bitmap.width / layoutWidth;
      }),
    );

    items = normalizedInputs.map(({ bitmap, targetWidth }) => {
      const layoutWidth = targetWidth ?? bitmap.width;
      const renderWidth = Math.max(1, Math.round(layoutWidth * scale));
      const renderHeight = Math.max(
        1,
        Math.round(bitmap.height * (renderWidth / bitmap.width)),
      );

      return {
        bitmap,
        renderHeight,
        renderWidth,
      };
    });
  }

  const rawTotalWidth = items.reduce((total, item, index) => {
    return total
      + item.renderWidth
      + resolvedOptions.borderWidthPx * 2
      + (index > 0 ? resolvedOptions.gapPx : 0);
  }, 0);
  const rawMaxHeight = items.reduce((max, item) => {
    return Math.max(max, item.renderHeight + resolvedOptions.borderWidthPx * 2);
  }, 0);
  const maxDim = Math.max(rawTotalWidth, rawMaxHeight);

  if (maxDim > MAX_CANVAS_DIMENSION) {
    const downscale = MAX_CANVAS_DIMENSION / maxDim;
    items = items.map(item => ({
      bitmap: item.bitmap,
      renderHeight: Math.max(1, Math.round(item.renderHeight * downscale)),
      renderWidth: Math.max(1, Math.round(item.renderWidth * downscale)),
    }));
  }

  const width = items.reduce((total, item, index) => {
    return total
      + item.renderWidth
      + resolvedOptions.borderWidthPx * 2
      + (index > 0 ? resolvedOptions.gapPx : 0);
  }, 0);

  const minHeight = items.length > 0
    ? Math.min(...items.map(item => item.renderHeight))
    : 0;

  const height = resolvedOptions.cropToSameHeight
    ? minHeight + resolvedOptions.borderWidthPx * 2
    : items.reduce((max, item) => {
        return Math.max(max, item.renderHeight + resolvedOptions.borderWidthPx * 2);
      }, 0);

  const canvas = createCanvas(width, height);
  try {
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("无法创建图片处理画布。");
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    let offsetX = 0;
    for (const item of items) {
      const { bitmap, renderHeight, renderWidth } = item;
      const outerWidth = renderWidth + resolvedOptions.borderWidthPx * 2;
      const outerHeight = resolvedOptions.cropToSameHeight
        ? minHeight + resolvedOptions.borderWidthPx * 2
        : renderHeight + resolvedOptions.borderWidthPx * 2;

      if (resolvedOptions.borderWidthPx > 0) {
        context.fillStyle = resolvedOptions.borderColor;
        context.fillRect(offsetX, 0, outerWidth, outerHeight);
      }

      if (resolvedOptions.cropToSameHeight) {
        const sourceCropHeight = Math.min(
          bitmap.height,
          Math.max(1, Math.round(minHeight * (bitmap.height / renderHeight))),
        );
        context.drawImage(
          bitmap,
          0,
          0,
          bitmap.width,
          sourceCropHeight,
          offsetX + resolvedOptions.borderWidthPx,
          resolvedOptions.borderWidthPx,
          renderWidth,
          minHeight,
        );
      }
      else {
        context.drawImage(
          bitmap,
          0,
          0,
          bitmap.width,
          bitmap.height,
          offsetX + resolvedOptions.borderWidthPx,
          resolvedOptions.borderWidthPx,
          renderWidth,
          renderHeight,
        );
      }
      offsetX += outerWidth + resolvedOptions.gapPx;
    }

    return {
      blob: await canvasToBlob(canvas, QUALITY_STEPS[0]),
      height,
      width,
    };
  }
  finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function addBorderToBitmap(
  bitmap: ImageBitmap,
  options: SuperBlockMergeOptions = DEFAULT_SUPER_BLOCK_MERGE_OPTIONS,
): Promise<{ blob: Blob; height: number; width: number }> {
  return mergeBitmapsHorizontallyTopAligned([bitmap], options);
}

export async function mergeSuperBlockImages(
  targets: ImageTarget[],
  options: SuperBlockMergeOptions = DEFAULT_SUPER_BLOCK_MERGE_OPTIONS,
): Promise<SuperBlockMergedImageResult> {
  if (targets.length < 2) {
    throw new Error("超级块中至少需要两张图片才能合并。");
  }

  const items: MergeBitmapInput[] = [];
  const bitmaps: ImageBitmap[] = [];
  try {
    for (const target of targets) {
      const blob = await fetchImageBlob(target.src);
      const bitmap = await createImageBitmap(blob);
      bitmaps.push(bitmap);
      items.push({
        bitmap,
        targetWidth: target.targetWidth || (target.displayWidth > 0 && target.displayWidth !== bitmap.width ? target.displayWidth : undefined),
      });
    }

    const merged = await mergeBitmapsHorizontallyTopAligned(items, options);

    return {
      fileName: `superblock-merge-${Date.now()}.webp`,
      output: {
        blob: merged.blob,
        bytes: merged.blob.size,
        format: "webp",
        height: merged.height,
        width: merged.width,
      },
    };
  }
  finally {
    for (const bitmap of bitmaps) {
      bitmap.close();
    }
  }
}

export async function addBorderToImageTarget(
  target: ImageTarget,
  options: SuperBlockMergeOptions = DEFAULT_SUPER_BLOCK_MERGE_OPTIONS,
  skipOptions?: DocumentBatchSkipOptions | null,
): Promise<GeneratedImageResult | SkippedImageResult> {
  const inspected = await inspectImageTarget(target);

  try {
    if (shouldSkipImageTarget(inspected.original, skipOptions)) {
      return {
        commandLabel: ADD_BORDER_COMMAND_LABEL,
        fileName: inspected.fileName,
        original: inspected.original,
        skipped: true,
      };
    }

    const output = await addBorderToBitmap(inspected.bitmap, options);
    const sourceBaseName = inspected.fileName.replace(/\.[^.]+$/, "") || inspected.fileName;

    return {
      commandLabel: ADD_BORDER_COMMAND_LABEL,
      fileName: `${sourceBaseName}.quickedit-add-border-${Date.now()}.webp`,
      original: inspected.original,
      output: {
        blob: output.blob,
        bytes: output.blob.size,
        format: "webp",
        height: output.height,
        width: output.width,
      },
    };
  }
  finally {
    inspected.bitmap.close();
  }
}

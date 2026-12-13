import { buildResultMarkdown } from "@/core/formatters.ts";
import { replaceImageSourceInMarkdown } from "@/core/image-markdown.ts";
import {
  buildImageInfoForTarget as buildImageInfoForTargetImpl,
  type GeneratedImageResult,
  type ImageMetadata,
  type PreparedImageResult,
  type ProcessedImageOutput,
  type SkippedImageResult,
} from "@/services/image-canvas.ts";
import {
  buildCompressionScaleSteps as buildCompressionScaleStepsImpl,
  prepareProcessedImage as prepareProcessedImageImpl,
} from "@/services/image-compression.ts";
import {
  addBorderToBitmap as addBorderToBitmapImpl,
  addBorderToImageTarget as addBorderToImageTargetImpl,
  mergeBitmapsHorizontallyTopAligned as mergeBitmapsHorizontallyTopAlignedImpl,
  mergeSuperBlockImages as mergeSuperBlockImagesImpl,
  type MergeBitmapInput,
  type SuperBlockMergedImageResult,
} from "@/services/image-merge.ts";
import {
  collectImageTargets as collectImageTargetsImpl,
  collectImageTargetsByDocId as collectImageTargetsByDocIdImpl,
  collectSuperBlockImageTargets as collectSuperBlockImageTargetsImpl,
  isProcessableImageSource as isProcessableImageSourceImpl,
  parseExplicitWidthPx as parseExplicitWidthPxImpl,
  resolveImageTarget as resolveImageTargetImpl,
  resolveImageTargetFromBlockElements as resolveImageTargetFromBlockElementsImpl,
  type ImageTarget,
} from "@/services/image-targets.ts";

export type {
  GeneratedImageResult,
  ImageMetadata,
  ImageTarget,
  MergeBitmapInput,
  PreparedImageResult,
  ProcessedImageOutput,
  SkippedImageResult,
  SuperBlockMergedImageResult,
};

export const buildCompressionScaleSteps = buildCompressionScaleStepsImpl;
export const parseExplicitWidthPx = parseExplicitWidthPxImpl;
export const isProcessableImageSource = isProcessableImageSourceImpl;
export const resolveImageTarget = resolveImageTargetImpl;
export const resolveImageTargetFromBlockElements = resolveImageTargetFromBlockElementsImpl;
export const collectImageTargets = collectImageTargetsImpl;
export const mergeBitmapsHorizontallyTopAligned = mergeBitmapsHorizontallyTopAlignedImpl;
export const addBorderToBitmap = addBorderToBitmapImpl;

export function collectSuperBlockImageTargets(
  ...args: Parameters<typeof collectSuperBlockImageTargetsImpl>
) {
  return collectSuperBlockImageTargetsImpl(...args);
}

export function collectImageTargetsByDocId(
  ...args: Parameters<typeof collectImageTargetsByDocIdImpl>
) {
  return collectImageTargetsByDocIdImpl(...args);
}

export function mergeSuperBlockImages(
  ...args: Parameters<typeof mergeSuperBlockImagesImpl>
) {
  return mergeSuperBlockImagesImpl(...args);
}

export function addBorderToImageTarget(
  ...args: Parameters<typeof addBorderToImageTargetImpl>
) {
  return addBorderToImageTargetImpl(...args);
}

export function buildImageInfoForTarget(
  ...args: Parameters<typeof buildImageInfoForTargetImpl>
) {
  return buildImageInfoForTargetImpl(...args);
}

export function prepareProcessedImage(
  ...args: Parameters<typeof prepareProcessedImageImpl>
) {
  return prepareProcessedImageImpl(...args);
}

export function buildProcessedResultMarkdown(prepared: GeneratedImageResult, assetPath: string): string {
  return buildResultMarkdown({
    commandLabel: prepared.commandLabel,
    original: prepared.original,
    output: {
      assetPath,
      bytes: prepared.output.bytes,
      format: prepared.output.format,
      height: prepared.output.height,
      width: prepared.output.width,
    },
  });
}

export function buildReplacedBlockMarkdown(blockMarkdown: string, target: ImageTarget, assetPath: string): string {
  return replaceImageSourceInMarkdown(blockMarkdown, target.src, assetPath);
}

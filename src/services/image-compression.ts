import { COMMAND_DEFINITIONS } from "@/core/command-meta.ts";
import {
  shouldSkipImageTarget,
  type CommandId,
  type CompressionStrategy,
  type DocumentBatchSkipOptions,
} from "@/core/command-settings.ts";
import {
  compareSatisfiedCandidates,
  type CompressionCandidate,
} from "@/services/compression-strategy.ts";
import {
  MAX_NATURAL_WIDTH,
  QUALITY_STEPS,
  canvasToBlob,
  clampScale,
  inspectImageTarget,
  prepareVariantCanvas,
  type InspectedImageTarget,
  type PreparedImageResult,
  type SkippedImageResult,
} from "@/services/image-canvas.ts";
import type { ImageTarget } from "@/services/image-targets.ts";

interface RuntimeCompressionCandidate extends CompressionCandidate {
  blob: Blob;
}

interface VariantSearchResult {
  bestOverall: RuntimeCompressionCandidate;
  bestWithinTarget: RuntimeCompressionCandidate | null;
}

const PALETTE_COLOR_LIMITS = [256, 128, 64, 32, 16];
const MIN_COMPRESSION_QUALITY = 0.05;
const MAX_COMPRESSION_QUALITY = 0.98;
const QUALITY_CONVERGENCE_THRESHOLD = 0.02;
const QUALITY_SEARCH_SAFETY_LIMIT = 8;
const QUALITY_REFINEMENT_FACTORS = [0.25, 0.5, 0.75];

function normalizeQuality(quality: number): number {
  return Number(Math.min(MAX_COMPRESSION_QUALITY, Math.max(MIN_COMPRESSION_QUALITY, quality)).toFixed(3));
}

function toRuntimeCandidate(
  blob: Blob,
  width: number,
  height: number,
  quality: number,
  maxColors?: number,
): RuntimeCompressionCandidate {
  return {
    blob,
    bytes: blob.size,
    format: "webp",
    height,
    maxColors,
    quality,
    width,
  };
}

function pickSmallerCandidate(
  currentBest: RuntimeCompressionCandidate | null,
  candidate: RuntimeCompressionCandidate,
): RuntimeCompressionCandidate {
  if (!currentBest || candidate.bytes < currentBest.bytes) {
    return candidate;
  }

  return currentBest;
}

function pickBetterSatisfiedCandidate(
  currentBest: RuntimeCompressionCandidate | null,
  candidate: RuntimeCompressionCandidate,
  inspected: InspectedImageTarget,
  targetBytes: number,
): RuntimeCompressionCandidate {
  if (!currentBest) {
    return candidate;
  }

  return compareSatisfiedCandidates(candidate, currentBest, {
    originalHeight: inspected.original.height,
    originalWidth: inspected.original.width,
    targetBytes,
  }) > 0
    ? candidate
    : currentBest;
}

function getInitialQualityGuess(targetRatio: number): number {
  if (targetRatio <= 0.15) {
    return 0.3;
  }

  if (targetRatio <= 0.35) {
    return 0.5;
  }

  if (targetRatio <= 0.55) {
    return 0.7;
  }

  return 0.85;
}

async function findBestCandidateForVariant(
  inspected: InspectedImageTarget,
  width: number,
  height: number,
  targetBytes: number,
  canvasCache: Map<string, HTMLCanvasElement>,
  targetRatio: number,
  maxColors?: number,
  variantResultCache?: Map<string, VariantSearchResult>,
): Promise<VariantSearchResult> {
  const variantKey = `${width}x${height}x${maxColors ?? 0}`;
  const cachedVariantResult = variantResultCache?.get(variantKey);
  if (cachedVariantResult) {
    return cachedVariantResult;
  }

  let bestOverall: RuntimeCompressionCandidate | null = null;
  let bestWithinTarget: RuntimeCompressionCandidate | null = null;
  const candidateCache = new Map<number, RuntimeCompressionCandidate>();

  const evaluate = async (quality: number): Promise<RuntimeCompressionCandidate> => {
    const normalizedQuality = normalizeQuality(quality);
    const cached = candidateCache.get(normalizedQuality);
    if (cached) {
      return cached;
    }

    let canvas = canvasCache.get(variantKey);
    if (!canvas) {
      canvas = prepareVariantCanvas(inspected.bitmap, width, height, maxColors);
      canvasCache.set(variantKey, canvas);
    }

    const blob = await canvasToBlob(canvas, normalizedQuality);
    const candidate = toRuntimeCandidate(blob, width, height, normalizedQuality, maxColors);
    candidateCache.set(normalizedQuality, candidate);
    bestOverall = pickSmallerCandidate(bestOverall, candidate);

    if (candidate.bytes <= targetBytes) {
      bestWithinTarget = pickBetterSatisfiedCandidate(bestWithinTarget, candidate, inspected, targetBytes);
    }

    return candidate;
  };

  const initialGuess = getInitialQualityGuess(targetRatio);
  const smartGuessCandidate = await evaluate(initialGuess);

  let [lowerBound, upperBound] = smartGuessCandidate.bytes <= targetBytes
    ? [initialGuess, MAX_COMPRESSION_QUALITY]
    : [MIN_COMPRESSION_QUALITY, initialGuess];

  for (let iteration = 0; iteration < QUALITY_SEARCH_SAFETY_LIMIT; iteration += 1) {
    if (upperBound - lowerBound < QUALITY_CONVERGENCE_THRESHOLD) {
      break;
    }

    const midpoint = normalizeQuality((lowerBound + upperBound) / 2);
    if (midpoint <= lowerBound || midpoint >= upperBound) {
      break;
    }

    const candidate = await evaluate(midpoint);
    if (candidate.bytes <= targetBytes) {
      lowerBound = midpoint;
    }
    else {
      upperBound = midpoint;
    }
  }

  for (const factor of QUALITY_REFINEMENT_FACTORS) {
    const quality = normalizeQuality(lowerBound + (upperBound - lowerBound) * factor);
    if (quality > lowerBound && quality < upperBound) {
      await evaluate(quality);
    }
  }

  // 二分中点逼近下界时可能跳过 MIN_COMPRESSION_QUALITY 本身，未达标时补测下界避免漏解
  if (!bestWithinTarget && lowerBound === MIN_COMPRESSION_QUALITY) {
    await evaluate(MIN_COMPRESSION_QUALITY);
  }

  const result: VariantSearchResult = {
    bestOverall: bestOverall!,
    bestWithinTarget,
  };
  variantResultCache?.set(variantKey, result);
  return result;
}

export function buildCompressionScaleSteps(baseScale: number, originalWidth?: number): number[] {
  const normalizedBaseScale = clampScale(baseScale);
  const naturalScale = originalWidth && originalWidth > MAX_NATURAL_WIDTH
    ? clampScale(MAX_NATURAL_WIDTH / originalWidth)
    : 1;
  const effectiveBaseScale = Math.min(normalizedBaseScale, naturalScale);
  const steps = [
    naturalScale,
    effectiveBaseScale,
    effectiveBaseScale * 0.9,
    effectiveBaseScale * 0.8,
    effectiveBaseScale * 0.7,
    effectiveBaseScale * 0.6,
    effectiveBaseScale * 0.5,
    effectiveBaseScale * 0.4,
    effectiveBaseScale * 0.3,
    effectiveBaseScale * 0.2,
  ].map(clampScale);

  return [...new Set(steps)];
}

async function convertToWebp(inspected: InspectedImageTarget): Promise<PreparedImageResult["output"]> {
  const naturalScale = inspected.original.width > MAX_NATURAL_WIDTH
    ? clampScale(MAX_NATURAL_WIDTH / inspected.original.width)
    : 1;
  const width = Math.round(inspected.original.width * naturalScale);
  const height = Math.round(inspected.original.height * naturalScale);
  const canvas = prepareVariantCanvas(inspected.bitmap, width, height);

  try {
    let bestBlob: Blob | null = null;

    for (const quality of QUALITY_STEPS) {
      const blob = await canvasToBlob(canvas, quality);
      if (!bestBlob || blob.size < bestBlob.size) {
        bestBlob = blob;
      }

      if (blob.size <= inspected.original.bytes) {
        bestBlob = blob;
        break;
      }
    }

    if (!bestBlob) {
      throw new Error("无法导出处理后的图片。");
    }

    return {
      blob: bestBlob,
      bytes: bestBlob.size,
      format: "webp",
      height,
      width,
    };
  }
  finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function candidateToOutput(candidate: RuntimeCompressionCandidate): PreparedImageResult["output"] {
  return {
    blob: candidate.blob,
    bytes: candidate.bytes,
    format: candidate.format,
    height: candidate.height,
    width: candidate.width,
  };
}

async function compressComprehensive(
  inspected: InspectedImageTarget,
  targetBytes: number,
  targetRatio: number,
  canvasCache: Map<string, HTMLCanvasElement>,
  variantResultCache: Map<string, VariantSearchResult>,
  onProgress?: (message: string) => void,
): Promise<PreparedImageResult["output"]> {
  let bestOverallCandidate: RuntimeCompressionCandidate | null = null;
  let bestWithinTargetCandidate: RuntimeCompressionCandidate | null = null;

  for (const scale of buildCompressionScaleSteps(inspected.displayScale, inspected.original.width)) {
    const width = Math.max(1, Math.round(inspected.original.width * scale));
    const height = Math.max(1, Math.round(inspected.original.height * scale));
    onProgress?.(`正在尝试 ${width}×${height}`);

    const fullColorResult = await findBestCandidateForVariant(
      inspected,
      width,
      height,
      targetBytes,
      canvasCache,
      targetRatio,
      undefined,
      variantResultCache,
    );
    bestOverallCandidate = pickSmallerCandidate(bestOverallCandidate, fullColorResult.bestOverall);
    if (fullColorResult.bestWithinTarget) {
      bestWithinTargetCandidate = pickBetterSatisfiedCandidate(
        bestWithinTargetCandidate,
        fullColorResult.bestWithinTarget,
        inspected,
        targetBytes,
      );
    }

    for (const maxColors of PALETTE_COLOR_LIMITS) {
      onProgress?.(`正在尝试 ${width}×${height} / ${maxColors} 色`);
      const paletteResult = await findBestCandidateForVariant(
        inspected,
        width,
        height,
        targetBytes,
        canvasCache,
        targetRatio,
        maxColors,
        variantResultCache,
      );
      bestOverallCandidate = pickSmallerCandidate(bestOverallCandidate, paletteResult.bestOverall);
      if (paletteResult.bestWithinTarget) {
        bestWithinTargetCandidate = pickBetterSatisfiedCandidate(
          bestWithinTargetCandidate,
          paletteResult.bestWithinTarget,
          inspected,
          targetBytes,
        );
      }
    }
  }

  if (bestWithinTargetCandidate) {
    return candidateToOutput(bestWithinTargetCandidate);
  }

  if (!bestOverallCandidate) {
    throw new Error("无法生成压缩结果。");
  }

  return candidateToOutput(bestOverallCandidate);
}

async function compressResolutionFirst(
  inspected: InspectedImageTarget,
  targetBytes: number,
  targetRatio: number,
  canvasCache: Map<string, HTMLCanvasElement>,
  variantResultCache: Map<string, VariantSearchResult>,
  onProgress?: (message: string) => void,
): Promise<RuntimeCompressionCandidate | null> {
  for (const scale of buildCompressionScaleSteps(inspected.displayScale, inspected.original.width)) {
    const width = Math.max(1, Math.round(inspected.original.width * scale));
    const height = Math.max(1, Math.round(inspected.original.height * scale));
    onProgress?.(`正在尝试 ${width}×${height}（保持原色）`);

    const result = await findBestCandidateForVariant(
      inspected,
      width,
      height,
      targetBytes,
      canvasCache,
      targetRatio,
      undefined,
      variantResultCache,
    );

    if (result.bestWithinTarget) {
      return result.bestWithinTarget;
    }
  }

  return null;
}

async function compressColorFirst(
  inspected: InspectedImageTarget,
  targetBytes: number,
  targetRatio: number,
  canvasCache: Map<string, HTMLCanvasElement>,
  variantResultCache: Map<string, VariantSearchResult>,
  onProgress?: (message: string) => void,
): Promise<RuntimeCompressionCandidate | null> {
  const scales = buildCompressionScaleSteps(inspected.displayScale, inspected.original.width);
  const bestScale = scales[0];
  const width = Math.max(1, Math.round(inspected.original.width * bestScale));
  const height = Math.max(1, Math.round(inspected.original.height * bestScale));

  for (const maxColors of PALETTE_COLOR_LIMITS) {
    onProgress?.(`正在尝试 ${width}×${height} / ${maxColors} 色`);
    const result = await findBestCandidateForVariant(
      inspected,
      width,
      height,
      targetBytes,
      canvasCache,
      targetRatio,
      maxColors,
      variantResultCache,
    );
    if (result.bestWithinTarget) {
      return result.bestWithinTarget;
    }
  }

  for (const scale of scales.slice(1)) {
    const w = Math.max(1, Math.round(inspected.original.width * scale));
    const h = Math.max(1, Math.round(inspected.original.height * scale));
    onProgress?.(`正在尝试 ${w}×${h}（保持原色）`);
    const result = await findBestCandidateForVariant(
      inspected,
      w,
      h,
      targetBytes,
      canvasCache,
      targetRatio,
      undefined,
      variantResultCache,
    );
    if (result.bestWithinTarget) {
      return result.bestWithinTarget;
    }
  }

  return null;
}

async function compressToTargetRatio(
  inspected: InspectedImageTarget,
  commandId: CommandId,
  strategy: CompressionStrategy,
  onProgress?: (message: string) => void,
): Promise<PreparedImageResult["output"]> {
  const command = COMMAND_DEFINITIONS[commandId];
  const targetRatio = command.targetRatio;
  if (!targetRatio) {
    throw new Error(`命令 ${commandId} 没有目标压缩比例。`);
  }

  const targetBytes = Math.max(1, Math.floor(inspected.original.bytes * targetRatio));
  const canvasCache = new Map<string, HTMLCanvasElement>();
  const variantResultCache = new Map<string, VariantSearchResult>();

  try {
    if (strategy === "resolution-first") {
      const fastResult = await compressResolutionFirst(
        inspected,
        targetBytes,
        targetRatio,
        canvasCache,
        variantResultCache,
        onProgress,
      );
      if (fastResult) {
        return candidateToOutput(fastResult);
      }

      onProgress?.("分辨率优先未满足要求，尝试综合压缩…");
    }
    else if (strategy === "color-first") {
      const fastResult = await compressColorFirst(
        inspected,
        targetBytes,
        targetRatio,
        canvasCache,
        variantResultCache,
        onProgress,
      );
      if (fastResult) {
        return candidateToOutput(fastResult);
      }

      onProgress?.("颜色优先未满足要求，尝试综合压缩…");
    }

    return await compressComprehensive(
      inspected,
      targetBytes,
      targetRatio,
      canvasCache,
      variantResultCache,
      onProgress,
    );
  }
  finally {
    for (const canvas of canvasCache.values()) {
      canvas.width = 0;
      canvas.height = 0;
    }
    canvasCache.clear();
    variantResultCache.clear();
  }
}

export async function prepareProcessedImage(
  target: ImageTarget,
  commandId: CommandId,
  strategy: CompressionStrategy,
  onProgress?: (message: string) => void,
  skipOptions?: DocumentBatchSkipOptions | null,
): Promise<PreparedImageResult | SkippedImageResult> {
  const inspected = await inspectImageTarget(target);

  try {
    if (shouldSkipImageTarget(inspected.original, skipOptions)) {
      return {
        commandId,
        commandLabel: COMMAND_DEFINITIONS[commandId].label,
        fileName: inspected.fileName,
        original: inspected.original,
        skipped: true,
      };
    }

    const output = commandId === "convert-webp"
      ? await convertToWebp(inspected)
      : await compressToTargetRatio(inspected, commandId, strategy, onProgress);
    const sourceBaseName = inspected.fileName.replace(/\.[^.]+$/, "") || inspected.fileName;

    return {
      commandId,
      commandLabel: COMMAND_DEFINITIONS[commandId].label,
      fileName: `${sourceBaseName}.quickedit-${commandId}-${Date.now()}.webp`,
      original: inspected.original,
      output,
    };
  }
  finally {
    inspected.bitmap.close();
  }
}

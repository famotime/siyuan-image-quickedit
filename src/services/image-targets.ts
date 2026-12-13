import type { IProtyle } from "siyuan";

import { getDocBlockMarkdowns } from "@/services/kernel-query.ts";

export interface ImageTarget {
  alt: string;
  blockId: string;
  displayHeight: number;
  displayWidth: number;
  src: string;
  targetWidth?: number;
}

function getImageElement(element: HTMLElement): HTMLImageElement | null {
  if (element instanceof HTMLImageElement) {
    return element;
  }

  return element.querySelector("img");
}

function getBlockElement(element: HTMLElement): HTMLElement | null {
  return element.closest<HTMLElement>("[data-node-id]");
}

function extractImageSrcsFromMarkdown(markdown: string): string[] {
  const sources: string[] = [];

  const mdRegex = /!\[[^\]]*\]\((<[^>]+>|[^)\s]+)([^)]*)\)/g;
  let match = mdRegex.exec(markdown);
  while (match) {
    sources.push(match[1].replace(/^<|>$/g, ""));
    match = mdRegex.exec(markdown);
  }

  const htmlRegex = /<img\b[^>]*?\ssrc=["']([^"']+)["'][^>]*>/gi;
  match = htmlRegex.exec(markdown);
  while (match) {
    sources.push(match[1]);
    match = htmlRegex.exec(markdown);
  }

  const dataSrcRegex = /\bdata-src=["']([^"']+)["']/gi;
  match = dataSrcRegex.exec(markdown);
  while (match) {
    sources.push(match[1]);
    match = dataSrcRegex.exec(markdown);
  }

  return sources;
}

function collectImageTargetsFromContainer(container: ParentNode): ImageTarget[] {
  const imageElements = Array.from(container.querySelectorAll("img"));
  const seen = new Set<string>();

  return imageElements
    .map(imageElement => resolveImageTarget(imageElement))
    .filter((target): target is ImageTarget => Boolean(target))
    .filter((target) => {
      const key = `${target.blockId}|${target.src}`;
      if (seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    });
}

export function parseExplicitWidthPx(imageElement: HTMLElement): number | undefined {
  const checkWidthString = (styleStr: string | null | undefined): number | undefined => {
    if (!styleStr) return undefined;
    const match = styleStr.match(/(?:^|;|\s)width\s*:\s*([\d.]+)px/i);
    if (match) {
      const val = parseFloat(match[1]);
      if (!isNaN(val) && val > 0) {
        return Math.round(val);
      }
    }
    return undefined;
  };

  const imgStyleAttr = imageElement.getAttribute("style") || imageElement.style?.cssText;
  const imgWidth = checkWidthString(imgStyleAttr);
  if (imgWidth) return imgWidth;

  const parent = imageElement.parentElement;
  if (parent) {
    const parentStyleAttr = parent.getAttribute("style") || parent.style?.cssText;
    const parentWidth = checkWidthString(parentStyleAttr);
    if (parentWidth) return parentWidth;
  }

  const imgSpan = imageElement.closest('span[data-type="img"]') || imageElement.closest(".img");
  if (imgSpan) {
    const innerSpans = Array.from(imgSpan.querySelectorAll("span[style]"));
    for (const span of innerSpans) {
      const w = checkWidthString(span.getAttribute("style") || (span as HTMLElement).style?.cssText);
      if (w) return w;
    }
    const spanWidth = checkWidthString(imgSpan.getAttribute("style") || (imgSpan as HTMLElement).style?.cssText);
    if (spanWidth) return spanWidth;
  }

  return undefined;
}

export function isProcessableImageSource(src: string): boolean {
  if (!src || typeof src !== "string") {
    return false;
  }

  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith("data:")) {
    return false;
  }

  const cleanUrl = trimmed.split("?")[0].split("#")[0].toLowerCase();
  if (cleanUrl.endsWith(".svg")) {
    return false;
  }

  return true;
}

export function resolveImageTarget(element: HTMLElement): ImageTarget | null {
  const imageElement = getImageElement(element);
  if (!imageElement) {
    return null;
  }

  const blockElement = getBlockElement(imageElement);
  const blockId = blockElement?.dataset.nodeId;
  if (!blockId) {
    return null;
  }

  const src = imageElement.dataset.src || imageElement.getAttribute("src") || imageElement.currentSrc || imageElement.src;
  if (!src || !isProcessableImageSource(src)) {
    return null;
  }

  const rect = imageElement.getBoundingClientRect();
  const targetWidth = parseExplicitWidthPx(imageElement);

  return {
    alt: imageElement.getAttribute("alt") || "processed image",
    blockId,
    displayHeight: rect.height || imageElement.clientHeight || imageElement.naturalHeight || 0,
    displayWidth: rect.width || imageElement.clientWidth || imageElement.naturalWidth || 0,
    src,
    targetWidth,
  };
}

export function resolveImageTargetFromBlockElements(blockElements: HTMLElement[]): ImageTarget | null {
  for (const blockElement of blockElements) {
    const imageElement = blockElement.querySelector("img");
    if (imageElement) {
      return resolveImageTarget(imageElement);
    }
  }

  return null;
}

export function collectImageTargets(protyle: IProtyle): ImageTarget[] {
  const container = protyle.contentElement || protyle.element;
  return collectImageTargetsFromContainer(container);
}

export async function collectImageTargetsByDocId(docId: string): Promise<ImageTarget[]> {
  const blocks = await getDocBlockMarkdowns(docId);
  console.log(`[siyuan-image-quickedit] collectImageTargetsByDocId: docId=${docId}, blocks=${blocks.length}`);
  const seen = new Set<string>();
  const targets: ImageTarget[] = [];

  let blocksWithMarkdown = 0;
  let totalSrcs = 0;

  for (const block of blocks) {
    if (!block.markdown) continue;
    blocksWithMarkdown++;
    const srcs = extractImageSrcsFromMarkdown(block.markdown);
    totalSrcs += srcs.length;
    for (const src of srcs) {
      let rawSrc = src.trim();
      if (rawSrc.startsWith("<") && rawSrc.endsWith(">")) {
        rawSrc = rawSrc.slice(1, -1).trim();
      }
      if (!rawSrc || !isProcessableImageSource(rawSrc)) {
        continue;
      }
      const normalizedSrc = rawSrc.startsWith("assets/") ? `/${rawSrc}` : rawSrc;
      const key = `${block.id}|${normalizedSrc}`;
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({
        alt: "processed image",
        blockId: block.id,
        displayHeight: 0,
        displayWidth: 0,
        src: normalizedSrc,
      });
    }
  }

  console.log(`[siyuan-image-quickedit] collectImageTargetsByDocId result: blocksWithMarkdown=${blocksWithMarkdown}, totalSrcs=${totalSrcs}, targets=${targets.length}`);
  return targets;
}

export function collectSuperBlockImageTargets(superBlockElement: HTMLElement): ImageTarget[] {
  return collectImageTargetsFromContainer(superBlockElement);
}

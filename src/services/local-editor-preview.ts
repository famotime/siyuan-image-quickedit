import {
  createEditedImagePreviewUrl,
  removeCacheBustingSearchParam,
  resolveLocalEditorImagePath,
} from "@/services/local-editor.ts";

export interface LocalEditorPreviewRefresherOptions {
  createPreviewUrl?: (stableSrc: string) => Promise<string>;
}

export interface LocalEditorPreviewRefresher {
  dispose: () => void;
  refreshEditedImages: (editedImagePath: string, dataDir: string) => Promise<number>;
}

function getStableImageSrc(imageElement: HTMLImageElement): string {
  const source = imageElement.dataset.src
    || imageElement.getAttribute("src")
    || imageElement.currentSrc
    || imageElement.src;
  if (!source) {
    return "";
  }

  return removeCacheBustingSearchParam(source);
}

export function createLocalEditorPreviewRefresher(
  options: LocalEditorPreviewRefresherOptions = {},
): LocalEditorPreviewRefresher {
  const trackedPreviewUrls = new Map<HTMLImageElement, string>();
  const blobUrlRefCounts = new Map<string, number>();
  let disposed = false;

  const retainPreviewUrl = (previewUrl: string): void => {
    if (!previewUrl.startsWith("blob:")) {
      return;
    }

    blobUrlRefCounts.set(previewUrl, (blobUrlRefCounts.get(previewUrl) ?? 0) + 1);
  };

  const releasePreviewUrl = (previewUrl: string | undefined): void => {
    if (!previewUrl || !previewUrl.startsWith("blob:")) {
      return;
    }

    const nextCount = (blobUrlRefCounts.get(previewUrl) ?? 0) - 1;
    if (nextCount > 0) {
      blobUrlRefCounts.set(previewUrl, nextCount);
      return;
    }

    blobUrlRefCounts.delete(previewUrl);
    URL.revokeObjectURL(previewUrl);
  };

  const pruneDisconnectedElements = (): void => {
    for (const [imageElement, previewUrl] of trackedPreviewUrls.entries()) {
      if (!imageElement.isConnected) {
        trackedPreviewUrls.delete(imageElement);
        releasePreviewUrl(previewUrl);
      }
    }
  };

  const replacePreviewUrl = (imageElement: HTMLImageElement, previewUrl: string): void => {
    const currentPreviewUrl = trackedPreviewUrls.get(imageElement);
    // 先释放旧引用再保留新引用，确保单元素重载相同 URL 字符串时也能触发旧引用回收
    releasePreviewUrl(currentPreviewUrl);
    retainPreviewUrl(previewUrl);

    trackedPreviewUrls.set(imageElement, previewUrl);
    imageElement.removeAttribute("src");
    imageElement.src = previewUrl;
  };

  return {
    dispose: () => {
      if (disposed) {
        return;
      }

      disposed = true;
      for (const previewUrl of trackedPreviewUrls.values()) {
        releasePreviewUrl(previewUrl);
      }
      trackedPreviewUrls.clear();
      blobUrlRefCounts.clear();
    },

    refreshEditedImages: async (editedImagePath: string, dataDir: string): Promise<number> => {
      if (disposed) {
        return 0;
      }

      pruneDisconnectedElements();

      const imageElements = Array.from(document.querySelectorAll<HTMLImageElement>(".protyle-wysiwyg img"));
      const createPreviewUrl = options.createPreviewUrl ?? createEditedImagePreviewUrl;
      const pendingPreviewBySrc = new Map<string, Promise<string>>();
      let refreshedCount = 0;

      for (const imageElement of imageElements) {
        if (disposed) {
          break;
        }

        const stableSrc = getStableImageSrc(imageElement);
        if (!stableSrc) {
          continue;
        }

        try {
          const candidatePath = resolveLocalEditorImagePath(stableSrc, {
            dataDir,
            origin: location.origin,
          });
          if (candidatePath !== editedImagePath) {
            continue;
          }
        }
        catch {
          continue;
        }

        let previewPromise = pendingPreviewBySrc.get(stableSrc);
        if (!previewPromise) {
          previewPromise = createPreviewUrl(stableSrc);
          pendingPreviewBySrc.set(stableSrc, previewPromise);
        }

        const previewUrl = await previewPromise;
        if (disposed) {
          if (previewUrl.startsWith("blob:") && !blobUrlRefCounts.has(previewUrl)) {
            URL.revokeObjectURL(previewUrl);
          }
          break;
        }

        replacePreviewUrl(imageElement, previewUrl);
        imageElement.dataset.src = stableSrc;

        refreshedCount += 1;
      }

      return refreshedCount;
    },
  };
}

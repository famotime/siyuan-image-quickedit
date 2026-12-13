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

  const replacePreviewUrl = (imageElement: HTMLImageElement, previewUrl: string): void => {
    const currentPreviewUrl = trackedPreviewUrls.get(imageElement);
    if (currentPreviewUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(currentPreviewUrl);
    }

    trackedPreviewUrls.set(imageElement, previewUrl);
    imageElement.removeAttribute("src");
    imageElement.src = previewUrl;
  };

  return {
    dispose: () => {
      for (const previewUrl of trackedPreviewUrls.values()) {
        if (previewUrl.startsWith("blob:")) {
          URL.revokeObjectURL(previewUrl);
        }
      }
      trackedPreviewUrls.clear();
    },

    refreshEditedImages: async (editedImagePath: string, dataDir: string): Promise<number> => {
      const imageElements = Array.from(document.querySelectorAll<HTMLImageElement>(".protyle-wysiwyg img"));
      const createPreviewUrl = options.createPreviewUrl ?? createEditedImagePreviewUrl;
      let refreshedCount = 0;

      for (const imageElement of imageElements) {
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

        const previewUrl = await createPreviewUrl(stableSrc);
        replacePreviewUrl(imageElement, previewUrl);
        imageElement.dataset.src = stableSrc;

        refreshedCount += 1;
      }

      return refreshedCount;
    },
  };
}

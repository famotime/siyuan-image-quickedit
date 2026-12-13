import type { IEventBusMap, IGetDocInfo, IProtyle } from "siyuan";
import {
  confirm as defaultConfirm,
  showMessage as defaultShowMessage,
} from "siyuan";

import { DOCUMENT_BATCH_COMMAND_DEFINITIONS } from "@/core/command-meta.ts";
import {
  getEnabledCommandIds,
  getEnabledDocumentBatchCommandIds,
  type PluginSettings,
} from "@/core/command-settings.ts";
import { buildDocumentImageSummaryLabel } from "@/core/formatters.ts";
import {
  buildDocumentBatchSubmenuItems,
  buildImageQuickEditSubmenuItems,
  syncReadonlyMenuItemLabelElement,
} from "@/core/menu-items.ts";
import type { ExecutionController, ShowMessageFn } from "@/plugin/execution-controller.ts";
import { loadDocumentEmbeddedAssetBytes } from "@/services/document-asset-stats.ts";
import { notifyImageInfo } from "@/services/image-info-notification.ts";
import {
  buildImageInfoForTarget,
  collectImageTargets,
  collectImageTargetsByDocId,
  collectSuperBlockImageTargets,
  resolveImageTarget,
  resolveImageTargetFromBlockElements,
  type ImageTarget,
} from "@/services/image-workflow.ts";

const IMAGE_INFO_MESSAGE_ID = "siyuan-image-quickedit-image-info";

export interface MenuControllerDeps {
  confirm?: typeof defaultConfirm;
  execution: ExecutionController;
  getSettings: () => PluginSettings;
  showMessage?: ShowMessageFn;
}

export class MenuController {
  private readonly imageInfoCache = new Map<string, string>();

  constructor(private readonly deps: MenuControllerDeps) {}

  private confirmFn(...args: Parameters<typeof defaultConfirm>): ReturnType<typeof defaultConfirm> {
    return (this.deps.confirm ?? defaultConfirm)(...args);
  }

  private showMessage(...args: Parameters<ShowMessageFn>): ReturnType<ShowMessageFn> {
    return (this.deps.showMessage ?? defaultShowMessage)(...args);
  }

  public decorateImageMenu(detail: IEventBusMap["open-menu-image"]): void {
    const target = resolveImageTarget(detail.element);
    this.decorateSingleImageMenu(detail.menu, target);
  }

  public decorateBlockIconMenu(detail: IEventBusMap["click-blockicon"]): void {
    const superBlockElement = detail.blockElements.find(
      blockElement => blockElement.dataset.type === "NodeSuperBlock",
    );
    const target = resolveImageTargetFromBlockElements(detail.blockElements);
    const shouldShowSuperBlockMerge = Boolean(
      superBlockElement
      && this.deps.getSettings().showSuperBlockMergeMenuItem
      && collectSuperBlockImageTargets(superBlockElement).length >= 2,
    );

    this.decorateSingleImageMenu(detail.menu, target, {
      onMergeSuperBlockImages: shouldShowSuperBlockMerge
        ? () => {
            void this.deps.execution.launchExclusive(async () =>
              this.deps.execution.mergeImagesForSuperBlock(superBlockElement as HTMLElement),
            );
          }
        : undefined,
    });
  }

  public decorateDocumentMenu(
    protyle: IProtyle,
    menu: IEventBusMap["click-editortitleicon"]["menu"],
    data?: IGetDocInfo,
  ): void {
    const settings = this.deps.getSettings();
    const enabledInsertCommands = getEnabledDocumentBatchCommandIds(settings.documentInsertMenuCommands);
    const enabledReplaceCommands = getEnabledDocumentBatchCommandIds(settings.documentReplaceMenuCommands);
    if (!enabledInsertCommands.length && !enabledReplaceCommands.length) {
      return;
    }

    const docId = data?.id || protyle?.block?.rootID || protyle?.options?.rootId || protyle?.block?.id;
    const domTargets = collectImageTargets(protyle);

    if (!docId && !domTargets.length) {
      return;
    }

    // 缓存本次菜单打开周期的 targets Promise，供信息水合与后续命令点击复用
    let cachedTargetsPromise: Promise<ImageTarget[]> | null = null;
    let resolvedTargets: ImageTarget[] | null = null;

    const getTargets = (): Promise<ImageTarget[]> => {
      if (resolvedTargets) {
        return Promise.resolve(resolvedTargets);
      }
      if (!cachedTargetsPromise) {
        cachedTargetsPromise = (docId
          ? collectImageTargetsByDocId(docId)
              .then((targets) => {
                resolvedTargets = targets;
                return targets;
              })
              .catch((error) => {
                console.error("[siyuan-image-quickedit] Failed to collect image targets by docId", error);
                resolvedTargets = domTargets;
                return domTargets;
              })
          : Promise.resolve(domTargets)
        );
      }
      return cachedTargetsPromise;
    };

    const summaryLabel = buildDocumentImageSummaryLabel({
      imageCount: domTargets.length,
    });

    menu.addItem({
      icon: "iconImage",
      label: "图片快剪",
      submenu: buildDocumentBatchSubmenuItems({
        imageSummaryLabel: summaryLabel,
        insertCommandIds: enabledInsertCommands,
        onBindImageSummaryLabel: element => this.hydrateDocumentImageSummary(element, docId, domTargets, getTargets()),
        onCommandClick: (commandId, mode) => (async () => {
          if (this.deps.execution.getState() === "disposed") {
            return;
          }

          if (this.deps.execution.isBusy()) {
            this.showMessage("图片快剪正在处理，请等待当前任务完成。", 4000, "error");
            return;
          }

          let targets: ImageTarget[] = [];
          try {
            targets = await getTargets();
          }
          catch (error) {
            console.error("[siyuan-image-quickedit] Failed to collect image targets by docId", error);
          }

          if (!targets.length && protyle) {
            targets = collectImageTargets(protyle);
          }

          if (!targets.length) {
            this.showMessage("本文档中没有可处理的图片。", 5000, "info");
            return;
          }

          const commandLabel = mode === "replace"
            ? DOCUMENT_BATCH_COMMAND_DEFINITIONS[commandId].replaceBatchLabel
            : DOCUMENT_BATCH_COMMAND_DEFINITIONS[commandId].insertBatchLabel;
          const detail = mode === "replace"
            ? "原图将被直接替换，正文文本保持不变。"
            : "原图不会删除，处理结果会插入到对应图片块后方。";

          this.confirmFn(
            "图片快剪",
            `将对本文档中的 ${targets.length} 张图片执行“${commandLabel}”。${detail}`,
            () => {
              void this.deps.execution.launchExclusive(async () =>
                this.deps.execution.processDocumentTargets(targets, commandId, mode),
              );
            },
          );
        })(),
        replaceCommandIds: enabledReplaceCommands,
      }),
    });
  }

  private decorateSingleImageMenu(
    menu: IEventBusMap["open-menu-image"]["menu"] | IEventBusMap["click-blockicon"]["menu"],
    target: ImageTarget | null,
    options?: {
      onMergeSuperBlockImages?: () => void;
    },
  ): void {
    if (!target) {
      return;
    }

    const settings = this.deps.getSettings();
    const enabledCommands = getEnabledCommandIds(settings.imageMenuCommands);
    const cacheKey = `${target.blockId}|${target.src}`;
    const submenu = buildImageQuickEditSubmenuItems({
      commandIds: enabledCommands,
      imageInfoLabel: this.imageInfoCache.get(cacheKey) || "读取图片信息中...",
      onAddImageBorder: settings.showAddImageBorderMenuItem
        ? () => {
            void this.deps.execution.launchExclusive(async () =>
              this.deps.execution.addBorderToImageTarget(target),
            );
          }
        : undefined,
      onCommandClick: (commandId) => {
        void this.deps.execution.launchExclusive(async () =>
          this.deps.execution.processSingleTarget(target, commandId),
        );
      },
      onMergeSuperBlockImages: options?.onMergeSuperBlockImages,
      onOpenLocalEditor: () => {
        void this.deps.execution.launchExclusive(async () =>
          this.deps.execution.editImageWithLocalEditor(target),
        );
      },
    });

    const infoItem = submenu[0];
    infoItem.bind = (element) => {
      infoItem.element = element;
      this.syncInfoItemElement(infoItem);
    };

    menu.addItem({
      icon: "iconImage",
      label: "图片快剪",
      submenu,
    });

    void this.hydrateImageInfo(cacheKey, target, infoItem);
  }

  private syncInfoItemElement(infoItem: { element?: HTMLElement; label?: string }): void {
    const labelElement = infoItem.element?.querySelector(".b3-menu__label");
    if (labelElement) {
      syncReadonlyMenuItemLabelElement(labelElement, infoItem.label || "");
    }
  }

  private async hydrateImageInfo(
    cacheKey: string,
    target: ImageTarget,
    infoItem: { element?: HTMLElement; label?: string },
  ): Promise<void> {
    try {
      const imageInfo = await buildImageInfoForTarget(target);
      this.imageInfoCache.set(cacheKey, imageInfo);
      infoItem.label = imageInfo;
      this.syncInfoItemElement(infoItem);
      notifyImageInfo({
        enabled: this.deps.getSettings().showImageInfoNotification,
        imageInfo,
        messageId: IMAGE_INFO_MESSAGE_ID,
      });
    }
    catch (error) {
      console.error("[siyuan-image-quickedit] Failed to inspect image info", error);
    }
  }

  private async hydrateDocumentImageSummary(
    summaryElement: HTMLElement,
    docId: string | undefined,
    domTargets: ImageTarget[],
    targetsPromise?: Promise<ImageTarget[]>,
  ): Promise<void> {
    const fetchTargets = targetsPromise ?? (docId ? collectImageTargetsByDocId(docId) : Promise.resolve(domTargets));
    const fetchAssetBytes = docId ? loadDocumentEmbeddedAssetBytes(docId) : Promise.resolve(0);

    const [targetsResult, assetBytesResult] = await Promise.allSettled([
      fetchTargets,
      fetchAssetBytes,
    ]);

    const targets = targetsResult.status === "fulfilled"
      ? targetsResult.value
      : domTargets;

    if (targetsResult.status === "rejected") {
      console.error("[siyuan-image-quickedit] Failed to collect image targets by docId", targetsResult.reason);
    }

    const documentEmbeddedAssetBytes = assetBytesResult.status === "fulfilled"
      ? assetBytesResult.value
      : 0;

    if (assetBytesResult.status === "rejected") {
      console.error("[siyuan-image-quickedit] Failed to load document asset stats", assetBytesResult.reason);
    }

    const label = buildDocumentImageSummaryLabel({
      documentEmbeddedAssetBytes,
      imageCount: targets.length,
    });
    const labelElement = summaryElement.querySelector(".b3-menu__label");
    if (labelElement) {
      syncReadonlyMenuItemLabelElement(labelElement, label);
    }
  }
}

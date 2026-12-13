// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

import { mergeSettings } from "../src/core/command-settings.ts";

import { resetRelinkSupportStateForTesting } from "../src/services/kernel.ts";

afterEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  resetRelinkSupportStateForTesting();
  document.body.innerHTML = "";
});

test("uninstall removes persisted settings data", async () => {
  const removeData = vi.fn().mockResolvedValue(undefined);
  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");

  await SiyuanImageQuickEditPlugin.prototype.uninstall.call({
    name: "siyuan-image-quickedit",
    removeData,
  });

  expect(removeData).toHaveBeenCalledWith("settings.json");
});

test("click-blockicon keeps add-border hidden by default and still nests image merge for super block with multiple images", async () => {
  const addItem = vi.fn();
  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  const blockElement = document.createElement("div");
  blockElement.dataset.nodeId = "super-1";
  blockElement.dataset.type = "NodeSuperBlock";
  blockElement.innerHTML = `
    <div data-node-id="img-1"><img src="/assets/1.png"></div>
    <div data-node-id="img-2"><img src="/assets/2.png"></div>
  `;

  (plugin as any).menuController.decorateBlockIconMenu({
    blockElements: [blockElement],
    menu: { addItem },
  });

  expect(addItem).toHaveBeenCalledTimes(1);
  expect(addItem).toHaveBeenCalledWith(expect.objectContaining({
    label: "图片快剪",
    submenu: expect.not.arrayContaining([
      expect.objectContaining({
        label: "添加图像边框",
      }),
    ]),
  }));
  expect(addItem).toHaveBeenCalledWith(expect.objectContaining({
    label: "图片快剪",
    submenu: expect.arrayContaining([
      expect.objectContaining({
        label: "图片合并",
      }),
    ]),
  }));
});

test("click-blockicon shows add-border after the image menu setting is enabled", async () => {
  const addItem = vi.fn();
  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  (plugin as any).settings = mergeSettings({
    showAddImageBorderMenuItem: true,
  });
  const blockElement = document.createElement("div");
  blockElement.dataset.nodeId = "super-1";
  blockElement.dataset.type = "NodeSuperBlock";
  blockElement.innerHTML = `
    <div data-node-id="img-1"><img src="/assets/1.png"></div>
    <div data-node-id="img-2"><img src="/assets/2.png"></div>
  `;

  (plugin as any).menuController.decorateBlockIconMenu({
    blockElements: [blockElement],
    menu: { addItem },
  });

  expect(addItem).toHaveBeenCalledWith(expect.objectContaining({
    label: "图片快剪",
    submenu: expect.arrayContaining([
      expect.objectContaining({
        label: "添加图像边框",
      }),
    ]),
  }));
});

test("click-blockicon hides image merge inside the image quick edit submenu when the setting is disabled", async () => {
  const addItem = vi.fn();
  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  (plugin as any).settings = mergeSettings({
    showSuperBlockMergeMenuItem: false,
  });
  const blockElement = document.createElement("div");
  blockElement.dataset.nodeId = "super-1";
  blockElement.dataset.type = "NodeSuperBlock";
  blockElement.innerHTML = `
    <div data-node-id="img-1"><img src="/assets/1.png"></div>
    <div data-node-id="img-2"><img src="/assets/2.png"></div>
  `;

  (plugin as any).menuController.decorateBlockIconMenu({
    blockElements: [blockElement],
    menu: { addItem },
  });

  expect(addItem).toHaveBeenCalledTimes(1);
  expect(addItem).toHaveBeenCalledWith(expect.objectContaining({
    label: "图片快剪",
    submenu: expect.not.arrayContaining([
      expect.objectContaining({
        label: "图片合并",
      }),
    ]),
  }));
});

test("click-blockicon does not add image merge menu item when super block has fewer than two images", async () => {
  const addItem = vi.fn();
  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  const blockElement = document.createElement("div");
  blockElement.dataset.nodeId = "super-1";
  blockElement.dataset.type = "NodeSuperBlock";
  blockElement.innerHTML = `<div data-node-id="img-1"><img src="/assets/1.png"></div>`;

  (plugin as any).menuController.decorateBlockIconMenu({
    blockElements: [blockElement],
    menu: { addItem },
  });

  expect(addItem).toHaveBeenCalledWith(expect.objectContaining({
    label: "图片快剪",
    submenu: expect.not.arrayContaining([
      expect.objectContaining({
        label: "图片合并",
      }),
    ]),
  }));
});

test("onload and openSetting register setting builders and persist updates", async () => {
  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  const saveData = vi.fn().mockResolvedValue(undefined);
  const addItem = vi.fn();
  const open = vi.fn();

  (plugin as any).loadData = vi.fn().mockResolvedValue({});
  (plugin as any).saveData = saveData;
  (plugin as any).eventBus = { off: vi.fn(), on: vi.fn() };
  (plugin as any).addCommand = vi.fn();
  (plugin as any).setting = { addItem, open };

  await plugin.onload();
  plugin.openSetting();

  expect(open).toHaveBeenCalledTimes(1);
  const builders = (plugin as any).settingsPanelBuilders;
  const strategyEl = builders.createCompressionStrategySelect();
  const cards = strategyEl.querySelectorAll(".image-quickedit-strategy-card");
  (cards[1] as HTMLElement).click();

  expect((plugin as any).settings.compressionStrategy).toBe("resolution-first");
  expect(saveData).toHaveBeenCalledWith("settings.json", expect.objectContaining({
    compressionStrategy: "resolution-first",
  }));
});

test("decorateDocumentMenu shows document add-border commands only after opt-in", async () => {
  const addItem = vi.fn();
  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  const contentElement = document.createElement("div");
  contentElement.innerHTML = `<div data-node-id="img-1"><img src="/assets/1.png"></div>`;
  const protyle = {
    contentElement,
    element: contentElement,
  };

  (plugin as any).menuController.decorateDocumentMenu(protyle, { addItem });

  const firstSubmenu = addItem.mock.calls[0]?.[0]?.submenu ?? [];
  expect(firstSubmenu).not.toEqual(expect.arrayContaining([
    expect.objectContaining({
      label: "全部图片添加边框（新增）",
    }),
    expect.objectContaining({
      label: "图片添加边框（替换）",
    }),
  ]));

  addItem.mockClear();
  (plugin as any).settings = mergeSettings({
    documentInsertMenuCommands: {
      "add-border": true,
    },
    documentReplaceMenuCommands: {
      "add-border": true,
    },
  });

  (plugin as any).menuController.decorateDocumentMenu(protyle, { addItem });

  expect(addItem).toHaveBeenCalledWith(expect.objectContaining({
    label: "图片快剪",
    submenu: expect.arrayContaining([
      expect.objectContaining({
        label: "全部图片添加边框（新增）",
      }),
      expect.objectContaining({
        label: "图片添加边框（替换）",
      }),
    ]),
  }));
});

test("decorateDocumentMenu uses collectImageTargetsByDocId when clicked to fetch images in unrendered blocks", async () => {
  const addItem = vi.fn();
  const imageWorkflow = await import("../src/services/image-workflow.ts");
  vi.spyOn(imageWorkflow, "collectImageTargetsByDocId").mockResolvedValue([
    { alt: "p1", blockId: "block-1", displayHeight: 0, displayWidth: 0, src: "/assets/pic1.png" },
    { alt: "p2", blockId: "block-3", displayHeight: 0, displayWidth: 0, src: "/assets/pic2.png" },
  ]);

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  const processDocumentTargets = vi.spyOn((plugin as any).executionController, "processDocumentTargets").mockResolvedValue({
    failureCount: 0,
    processedCount: 2,
    savedBytes: 100,
    successCount: 2,
  });

  const emptyContentElement = document.createElement("div"); // DOM has 0 images due to lazy loading
  const protyle = {
    block: { rootID: "long-doc-unrendered-123" },
    contentElement: emptyContentElement,
    element: emptyContentElement,
  };

  (plugin as any).settings = mergeSettings({
    documentReplaceMenuCommands: {
      "compress-10": true,
    },
  });

  (plugin as any).menuController.decorateDocumentMenu(protyle, { addItem }, { id: "long-doc-unrendered-123" } as any);

  expect(addItem).toHaveBeenCalledWith(expect.objectContaining({
    label: "图片快剪",
  }));

  const menuArg = addItem.mock.calls[0][0];
  const compressCommand = menuArg.submenu.find((item: any) => item.label?.includes("10%") && item.label?.includes("替换"));
  expect(compressCommand).toBeTruthy();

  // Trigger the menu command click
  await compressCommand.click();

  expect(processDocumentTargets).toHaveBeenCalledWith(
    expect.arrayContaining([
      expect.objectContaining({ blockId: "block-1", src: "/assets/pic1.png" }),
      expect.objectContaining({ blockId: "block-3", src: "/assets/pic2.png" }),
    ]),
    "compress-10",
    "replace",
  );
});

test("mergeImagesForSuperBlock uploads merged image and inserts it after the super block", async () => {
  const kernel = await import("../src/services/kernel.ts");
  const workflow = await import("../src/services/image-workflow.ts");

  vi.spyOn(workflow, "collectSuperBlockImageTargets").mockReturnValue([
    { alt: "one", blockId: "img-1", displayHeight: 10, displayWidth: 10, src: "/assets/1.png" },
    { alt: "two", blockId: "img-2", displayHeight: 10, displayWidth: 10, src: "/assets/2.png" },
  ]);
  vi.spyOn(workflow, "mergeSuperBlockImages").mockResolvedValue({
    fileName: "superblock-merge-1.webp",
    output: {
      blob: new Blob(["merged"], { type: "image/webp" }),
      bytes: 6,
      height: 10,
      width: 20,
    },
  });
  vi.spyOn(kernel, "uploadAsset").mockResolvedValue("/assets/superblock-merge-1.webp");
  const insertMarkdownAfterBlock = vi.spyOn(kernel, "insertMarkdownAfterBlock").mockResolvedValue(undefined);

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  const superBlockElement = document.createElement("div");
  superBlockElement.dataset.nodeId = "super-1";

  await (plugin as any).executionController.mergeImagesForSuperBlock(superBlockElement);

  expect(workflow.mergeSuperBlockImages).toHaveBeenCalledWith(
    expect.any(Array),
    expect.objectContaining({
      borderColor: "#808080",
      borderWidthPx: 2,
      gapPx: 0,
    }),
  );

  expect(insertMarkdownAfterBlock).toHaveBeenCalledWith(
    "super-1",
    expect.stringContaining("/assets/superblock-merge-1.webp"),
  );
});

test("addBorderToImageTarget uploads bordered image and inserts it after the selected block", async () => {
  const kernel = await import("../src/services/kernel.ts");
  const workflow = await import("../src/services/image-workflow.ts");

  vi.spyOn(workflow, "addBorderToImageTarget").mockResolvedValue({
    commandLabel: "添加图像边框",
    fileName: "demo.quickedit-add-border-1.webp",
    original: {
      bytes: 100,
      colorDepth: 24,
      format: "png",
      height: 10,
      mimeType: "image/png",
      width: 10,
    },
    output: {
      blob: new Blob(["bordered"], { type: "image/webp" }),
      bytes: 8,
      format: "webp",
      height: 14,
      width: 14,
    },
  });
  vi.spyOn(kernel, "uploadAsset").mockResolvedValue("/assets/demo.quickedit-add-border-1.webp");
  const insertMarkdownAfterBlock = vi.spyOn(kernel, "insertMarkdownAfterBlock").mockResolvedValue(undefined);

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  (plugin as any).settings = mergeSettings({
    superBlockMergeOptions: {
      borderColor: "#00ff88",
      borderWidthPx: 2,
      gapPx: 6,
      cropToSameHeight: false,
    },
  });

  await (plugin as any).executionController.addBorderToImageTarget({
    alt: "demo",
    blockId: "img-1",
    displayHeight: 10,
    displayWidth: 10,
    src: "/assets/demo.png",
  });

  expect(workflow.addBorderToImageTarget).toHaveBeenCalledWith(
    expect.objectContaining({
      blockId: "img-1",
      src: "/assets/demo.png",
    }),
    expect.objectContaining({
      borderColor: "#00ff88",
      borderWidthPx: 2,
      gapPx: 6,
    }),
  );

  expect(insertMarkdownAfterBlock).toHaveBeenCalledWith(
    "img-1",
    expect.stringContaining("/assets/demo.quickedit-add-border-1.webp"),
  );
});

test("processDocumentTargets inserts bordered images for add-border document commands", async () => {
  const kernel = await import("../src/services/kernel.ts");
  const workflow = await import("../src/services/image-workflow.ts");

  vi.spyOn(workflow, "addBorderToImageTarget").mockResolvedValue({
    commandLabel: "添加图像边框",
    fileName: "demo.quickedit-add-border-1.webp",
    original: {
      bytes: 100,
      colorDepth: 24,
      format: "png",
      height: 10,
      mimeType: "image/png",
      width: 10,
    },
    output: {
      blob: new Blob(["bordered"], { type: "image/webp" }),
      bytes: 120,
      format: "webp",
      height: 14,
      width: 14,
    },
  });
  vi.spyOn(kernel, "uploadAsset").mockResolvedValue("/assets/demo.quickedit-add-border-1.webp");
  const insertMarkdownAfterBlock = vi.spyOn(kernel, "insertMarkdownAfterBlock").mockResolvedValue(undefined);

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  (plugin as any).settings = mergeSettings();

  await (plugin as any).executionController.processDocumentTargets([
    {
      alt: "demo",
      blockId: "img-1",
      displayHeight: 10,
      displayWidth: 10,
      src: "/assets/demo.png",
    },
  ], "add-border", "insert");

  expect(workflow.addBorderToImageTarget).toHaveBeenCalledWith(
    expect.objectContaining({
      blockId: "img-1",
    }),
    expect.objectContaining({
      borderColor: "#808080",
      borderWidthPx: 2,
      gapPx: 0,
    }),
    expect.objectContaining({
      enabled: true,
      minDimensionPx: 100,
      minSizeKb: 300,
    }),
  );
  expect(insertMarkdownAfterBlock).toHaveBeenCalledWith(
    "img-1",
    expect.stringContaining("/assets/demo.quickedit-add-border-1.webp"),
  );
});

test("processDocumentTargets replaces original images for add-border replace commands", async () => {
  const kernel = await import("../src/services/kernel.ts");
  const workflow = await import("../src/services/image-workflow.ts");

  vi.spyOn(workflow, "addBorderToImageTarget").mockResolvedValue({
    commandLabel: "添加图像边框",
    fileName: "demo.quickedit-add-border-1.webp",
    original: {
      bytes: 100,
      colorDepth: 24,
      format: "png",
      height: 10,
      mimeType: "image/png",
      width: 10,
    },
    output: {
      blob: new Blob(["bordered"], { type: "image/webp" }),
      bytes: 120,
      format: "webp",
      height: 14,
      width: 14,
    },
  });
  vi.spyOn(kernel, "uploadAsset").mockResolvedValue("/assets/demo.quickedit-add-border-1.webp");
  const relinkAsset = vi.spyOn(kernel.kernelApi, "relinkAsset").mockResolvedValue({
    dryRun: false,
    references: [],
    skippedNotebooks: [],
    updated: 1,
  });

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  (plugin as any).settings = mergeSettings();

  await (plugin as any).executionController.processDocumentTargets([
    {
      alt: "demo",
      blockId: "img-1",
      displayHeight: 10,
      displayWidth: 10,
      src: "/assets/demo.png",
    },
  ], "add-border", "replace");

  expect(relinkAsset).toHaveBeenCalledWith(
    "assets/demo.png",
    "assets/demo.quickedit-add-border-1.webp",
  );
});

test("processDocumentTargets falls back to updateMarkdownBlock when relinkAsset is unsupported", async () => {
  const imageWorkflow = await import("../src/services/image-workflow.ts");
  const kernel = await import("../src/services/kernel.ts");
  kernel.setRelinkSupportStateForTesting(false);

  vi.spyOn(imageWorkflow, "addBorderToImageTarget").mockResolvedValue({
    commandId: "add-border",
    commandLabel: "添加图像边框",
    fileName: "demo.quickedit-add-border-1.webp",
    original: {
      bytes: 100,
      colorDepth: 24,
      format: "png",
      height: 10,
      mimeType: "image/png",
      width: 10,
    },
    output: {
      blob: new Blob(["bordered"], { type: "image/webp" }),
      bytes: 120,
      format: "webp",
      height: 14,
      width: 14,
    },
  });
  vi.spyOn(kernel, "uploadAsset").mockResolvedValue("/assets/demo.quickedit-add-border-1.webp");
  vi.spyOn(kernel, "getBlockMarkdown").mockResolvedValue("![demo](/assets/demo.png)");
  const updateMarkdownBlock = vi.spyOn(kernel, "updateMarkdownBlock").mockResolvedValue(undefined);

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  (plugin as any).settings = mergeSettings();

  await (plugin as any).executionController.processDocumentTargets([
    {
      alt: "demo",
      blockId: "img-1",
      displayHeight: 10,
      displayWidth: 10,
      src: "/assets/demo.png",
    },
  ], "add-border", "replace");

  expect(updateMarkdownBlock).toHaveBeenCalledWith(
    "img-1",
    "![demo](/assets/demo.quickedit-add-border-1.webp)",
  );
});

test("refreshEditedImages cache-busts rendered src without changing stable data-src", async () => {
  const localEditor = await import("../src/services/local-editor.ts");
  vi.spyOn(localEditor, "resolveLocalEditorImagePath").mockReturnValue("D:\\SiYuan\\workspace\\data\\assets\\demo.png");
  vi.spyOn(localEditor, "createEditedImagePreviewUrl").mockResolvedValue("assets/demo.png");

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  document.body.innerHTML = `
    <div class="protyle-wysiwyg">
      <div data-node-id="img-1"><img src="/assets/demo.png" data-src="/assets/demo.png"></div>
    </div>
  `;

  const refreshedCount = await (plugin as any).executionController.refreshEditedImages(
    "D:\\SiYuan\\workspace\\data\\assets\\demo.png",
    "D:\\SiYuan\\workspace\\data",
  );

  const imageElement = document.querySelector("img") as HTMLImageElement;
  expect(refreshedCount).toBe(1);
  expect(imageElement.getAttribute("src")).toBe("assets/demo.png");
  expect(imageElement.dataset.src).toBe("assets/demo.png");
});

test("decorateDocumentMenu prepends document image summary and hydrates it with docId targets and asset stats", async () => {
  const addItem = vi.fn();
  const imageWorkflow = await import("../src/services/image-workflow.ts");
  const documentAssetStats = await import("../src/services/document-asset-stats.ts");

  vi.spyOn(imageWorkflow, "collectImageTargetsByDocId").mockResolvedValue([
    { alt: "p1", blockId: "block-1", displayHeight: 0, displayWidth: 0, src: "/assets/pic1.png" },
    { alt: "p2", blockId: "block-3", displayHeight: 0, displayWidth: 0, src: "/assets/pic2.png" },
  ]);
  vi.spyOn(documentAssetStats, "loadDocumentEmbeddedAssetBytes").mockResolvedValue(1234567);

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  const emptyContentElement = document.createElement("div");
  const protyle = {
    block: { rootID: "doc-123" },
    contentElement: emptyContentElement,
    element: emptyContentElement,
  };

  (plugin as any).settings = mergeSettings({
    documentInsertMenuCommands: {
      "convert-webp": true,
    },
    documentReplaceMenuCommands: {
      "compress-10": true,
    },
  });

  (plugin as any).menuController.decorateDocumentMenu(protyle, { addItem }, { id: "doc-123" } as any);

  expect(addItem).toHaveBeenCalledTimes(1);
  const menuArg = addItem.mock.calls[0][0];
  const summaryItem = menuArg.submenu[0];
  expect(summaryItem).toMatchObject({
    label: "当前文档共 0 张图片\n当前文档内嵌资源总大小：读取中…",
    type: "readonly",
  });

  const summaryElement = document.createElement("div");
  summaryElement.innerHTML = "<span class=\"b3-menu__label\"></span>";
  await summaryItem.bind(summaryElement);

  const labelElement = summaryElement.querySelector(".b3-menu__label");
  expect(labelElement?.textContent).toBe("当前文档共 2 张图片\n当前文档内嵌资源总大小：1.18 MB");
  expect((labelElement as HTMLElement).style.whiteSpace).toBe("pre-line");
});

test("decorateDocumentMenu correctly displays 0 images when collectImageTargetsByDocId returns empty array", async () => {
  const addItem = vi.fn();
  const imageWorkflow = await import("../src/services/image-workflow.ts");
  const documentAssetStats = await import("../src/services/document-asset-stats.ts");

  vi.spyOn(imageWorkflow, "collectImageTargetsByDocId").mockResolvedValue([]);
  vi.spyOn(documentAssetStats, "loadDocumentEmbeddedAssetBytes").mockResolvedValue(0);

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  const emptyContentElement = document.createElement("div");
  const protyle = {
    block: { rootID: "doc-empty" },
    contentElement: emptyContentElement,
    element: emptyContentElement,
  };

  (plugin as any).settings = mergeSettings({
    documentInsertMenuCommands: {
      "convert-webp": true,
    },
  });

  (plugin as any).menuController.decorateDocumentMenu(protyle, { addItem }, { id: "doc-empty" } as any);

  const menuArg = addItem.mock.calls[0][0];
  const summaryItem = menuArg.submenu[0];
  const summaryElement = document.createElement("div");
  summaryElement.innerHTML = "<span class=\"b3-menu__label\"></span>";
  await summaryItem.bind(summaryElement);

  const labelElement = summaryElement.querySelector(".b3-menu__label");
  expect(labelElement?.textContent).toBe("当前文档共 0 张图片\n当前文档内嵌资源总大小：0 B");
});

test("decorateDocumentMenu reuses collected targets when executing a command without duplicate collection", async () => {
  const addItem = vi.fn();
  const imageWorkflow = await import("../src/services/image-workflow.ts");
  const documentAssetStats = await import("../src/services/document-asset-stats.ts");

  const collectSpy = vi.spyOn(imageWorkflow, "collectImageTargetsByDocId").mockResolvedValue([
    { alt: "p1", blockId: "block-1", displayHeight: 0, displayWidth: 0, src: "/assets/pic1.png" },
  ]);
  vi.spyOn(documentAssetStats, "loadDocumentEmbeddedAssetBytes").mockResolvedValue(5000);

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  const processDocumentTargets = vi.spyOn((plugin as any).executionController, "processDocumentTargets").mockResolvedValue({
    failureCount: 0,
    processedCount: 1,
    savedBytes: 100,
    successCount: 1,
  });

  const emptyContentElement = document.createElement("div");
  const protyle = {
    block: { rootID: "doc-reuse" },
    contentElement: emptyContentElement,
    element: emptyContentElement,
  };

  (plugin as any).settings = mergeSettings({
    documentInsertMenuCommands: {
      "convert-webp": true,
    },
  });

  (plugin as any).menuController.decorateDocumentMenu(protyle, { addItem }, { id: "doc-reuse" } as any);

  const menuArg = addItem.mock.calls[0][0];
  const summaryItem = menuArg.submenu[0];
  const summaryElement = document.createElement("div");
  summaryElement.innerHTML = "<span class=\"b3-menu__label\"></span>";

  // 1. 触发菜单绑定与水合
  await summaryItem.bind(summaryElement);
  expect(collectSpy).toHaveBeenCalledTimes(1);

  // 2. 触发命令点击，验证不会重复触发 collectImageTargetsByDocId
  const convertCommand = menuArg.submenu.find((item: any) => item.label?.includes("WebP"));
  expect(convertCommand).toBeTruthy();
  await convertCommand.click();

  expect(collectSpy).toHaveBeenCalledTimes(1); // 依然为 1 次，复用了 targets
  expect(processDocumentTargets).toHaveBeenCalledWith(
    expect.arrayContaining([
      expect.objectContaining({ blockId: "block-1", src: "/assets/pic1.png" }),
    ]),
    "convert-webp",
    "insert",
  );
});

test("processDocumentTargets skips images matching skip conditions and reports skipped count in summary", async () => {
  const kernel = await import("../src/services/kernel.ts");
  const workflow = await import("../src/services/image-workflow.ts");

  vi.spyOn(workflow, "prepareProcessedImage").mockImplementation(async (target, commandId, strategy, onProgress, skipOptions) => {
    if (target.src.includes("small")) {
      return {
        commandId,
        commandLabel: "转换为 WebP",
        fileName: "small.webp",
        original: {
          bytes: 100 * 1024,
          colorDepth: 24,
          format: "png",
          height: 50,
          mimeType: "image/png",
          width: 50,
        },
        skipped: true,
      };
    }
    return {
      commandId,
      commandLabel: "转换为 WebP",
      fileName: "normal.webp",
      original: {
        bytes: 800 * 1024,
        colorDepth: 24,
        format: "png",
        height: 600,
        mimeType: "image/png",
        width: 800,
      },
      output: {
        blob: new Blob(["normal"], { type: "image/webp" }),
        bytes: 200 * 1024,
        format: "webp",
        height: 600,
        width: 800,
      },
    };
  });

  const uploadAsset = vi.spyOn(kernel, "uploadAsset").mockResolvedValue("/assets/normal.webp");
  const relinkAsset = vi.spyOn(kernel.kernelApi, "relinkAsset").mockResolvedValue({
    dryRun: false,
    references: [],
    skippedNotebooks: [],
    updated: 1,
  });

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  (plugin as any).settings = mergeSettings();

  const result = await (plugin as any).executionController.processDocumentTargets([
    {
      alt: "small",
      blockId: "img-small",
      displayHeight: 50,
      displayWidth: 50,
      src: "/assets/small.png",
    },
    {
      alt: "normal",
      blockId: "img-normal",
      displayHeight: 600,
      displayWidth: 800,
      src: "/assets/normal.png",
    },
  ], "convert-webp", "replace");

  expect(result.processedCount).toBe(2);
  expect(result.skippedCount).toBe(1);
  expect(result.successCount).toBe(1);
  expect(result.failureCount).toBe(0);
  expect(result.savedBytes).toBe(600 * 1024);

  expect(uploadAsset).toHaveBeenCalledTimes(1);
  expect(relinkAsset).toHaveBeenCalledTimes(1);
  expect(relinkAsset).toHaveBeenCalledWith("assets/normal.png", "assets/normal.webp");
});

test("processSingleTarget falls back to root_id insertion when insertMarkdownAfterBlock fails on nested block", async () => {
  const kernel = await import("../src/services/kernel.ts");
  const workflow = await import("../src/services/image-workflow.ts");

  vi.spyOn(workflow, "prepareProcessedImage").mockResolvedValue({
    commandId: "convert-webp",
    commandLabel: "转为 WebP 格式",
    fileName: "nested.quickedit-convert-webp-1.webp",
    original: {
      bytes: 1000,
      colorDepth: 24,
      format: "png",
      height: 100,
      mimeType: "image/png",
      width: 100,
    },
    output: {
      blob: new Blob(["webp"], { type: "image/webp" }),
      bytes: 400,
      format: "webp",
      height: 100,
      width: 100,
    },
  });
  vi.spyOn(kernel, "uploadAsset").mockResolvedValue("/assets/nested.webp");
  const insertMarkdownAfterBlock = vi.spyOn(kernel, "insertMarkdownAfterBlock")
    .mockRejectedValueOnce(new Error("nested block insert failed"))
    .mockResolvedValueOnce(undefined);
  const getBlockById = vi.spyOn(kernel, "getBlockById").mockResolvedValue({
    id: "nested-block-1",
    root_id: "doc-root-1",
  });

  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  (plugin as any).settings = mergeSettings();

  await (plugin as any).executionController.processSingleTarget({
    alt: "nested",
    blockId: "nested-block-1",
    displayHeight: 100,
    displayWidth: 100,
    src: "/assets/nested.png",
  }, "convert-webp");

  expect(getBlockById).toHaveBeenCalledWith("nested-block-1");
  expect(insertMarkdownAfterBlock).toHaveBeenNthCalledWith(
    1,
    "nested-block-1",
    expect.stringContaining("/assets/nested.webp"),
  );
  expect(insertMarkdownAfterBlock).toHaveBeenNthCalledWith(
    2,
    "doc-root-1",
    expect.stringContaining("/assets/nested.webp"),
  );
});

test("persistSettings serializes concurrent saves and coalesces intermediate bursts", async () => {
  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();

  let releaseFirstSave!: () => void;
  const saveData = vi.fn()
    .mockImplementationOnce(() => new Promise<void>((resolve) => {
      releaseFirstSave = resolve;
    }))
    .mockResolvedValue(undefined);

  (plugin as any).loadData = vi.fn().mockResolvedValue({});
  (plugin as any).saveData = saveData;
  (plugin as any).eventBus = { off: vi.fn(), on: vi.fn() };
  (plugin as any).addCommand = vi.fn();
  (plugin as any).setting = { addItem: vi.fn(), open: vi.fn() };

  await plugin.onload();

  (plugin as any).persistSettings({ localEditorPath: "C:\\a.exe" });
  (plugin as any).persistSettings({ localEditorPath: "C:\\b.exe" });
  (plugin as any).persistSettings({ localEditorPath: "C:\\c.exe" });

  // 第一次写盘尚未完成时，后续多次变更应被合并，不并发触发多次 saveData
  expect(saveData).toHaveBeenCalledTimes(1);
  expect(saveData).toHaveBeenNthCalledWith(1, "settings.json", expect.objectContaining({
    localEditorPath: "C:\\a.exe",
  }));

  releaseFirstSave();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();

  expect(saveData).toHaveBeenCalledTimes(2);
  expect(saveData).toHaveBeenNthCalledWith(2, "settings.json", expect.objectContaining({
    localEditorPath: "C:\\c.exe",
  }));
});




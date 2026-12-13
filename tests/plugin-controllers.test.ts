// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

import { mergeSettings } from "../src/core/command-settings.ts";
import { ExecutionController } from "../src/plugin/execution-controller.ts";
import { MenuController } from "../src/plugin/menu-controller.ts";
import { PowerButtonsController } from "../src/plugin/power-buttons-controller.ts";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

test("ExecutionController enforces single-task mutex across launchExclusive and tryRunExclusiveAsync", async () => {
  const showMessage = vi.fn();
  const controller = new ExecutionController({
    getSettings: () => mergeSettings(),
    showMessage,
  });

  let releaseFirst!: () => void;
  const firstStarted = controller.launchExclusive(() => new Promise<void>((resolve) => {
    releaseFirst = resolve;
  }));

  expect(firstStarted).toBe(true);
  expect(controller.launchExclusive(async () => {})).toBe(false);
  expect(showMessage).toHaveBeenCalledWith("图片快剪正在处理，请等待当前任务完成。", 4000, "error");

  const asyncAttempt = await controller.tryRunExclusiveAsync(async () => "blocked");
  expect(asyncAttempt).toEqual({ started: false });

  releaseFirst();
  await Promise.resolve();
  await Promise.resolve();

  const nextAttempt = await controller.tryRunExclusiveAsync(async () => "ok");
  expect(nextAttempt).toEqual({ started: true, value: "ok" });
});

test("ExecutionController.addBorderToImageTarget validates border width and uses root_id fallback on nested block", async () => {
  const kernel = await import("../src/services/kernel.ts");
  const workflow = await import("../src/services/image-workflow.ts");
  const showMessage = vi.fn();

  const zeroBorderController = new ExecutionController({
    getSettings: () => mergeSettings({
      superBlockMergeOptions: { borderWidthPx: 0 },
    }),
    showMessage,
  });

  await zeroBorderController.addBorderToImageTarget({
    alt: "demo",
    blockId: "img-1",
    displayHeight: 10,
    displayWidth: 10,
    src: "/assets/demo.png",
  });
  expect(showMessage).toHaveBeenCalledWith(
    "请先在“超级块图片合并”设置中填写大于 0 的图片边框宽度。",
    6000,
    "error",
  );

  vi.spyOn(workflow, "addBorderToImageTarget").mockResolvedValue({
    commandLabel: "添加图像边框",
    fileName: "demo.quickedit-add-border-1.webp",
    original: {
      bytes: 200,
      colorDepth: 24,
      format: "png",
      height: 10,
      mimeType: "image/png",
      width: 10,
    },
    output: {
      blob: new Blob(["bordered"], { type: "image/webp" }),
      bytes: 100,
      format: "webp",
      height: 14,
      width: 14,
    },
  });
  vi.spyOn(kernel, "uploadAsset").mockResolvedValue("/assets/demo.quickedit-add-border-1.webp");
  const insertMarkdownAfterBlock = vi.spyOn(kernel, "insertMarkdownAfterBlock")
    .mockRejectedValueOnce(new Error("nested"))
    .mockResolvedValueOnce(undefined);
  vi.spyOn(kernel, "getBlockById").mockResolvedValue({
    id: "nested-img",
    root_id: "root-doc-1",
  });

  const controller = new ExecutionController({
    getSettings: () => mergeSettings({
      superBlockMergeOptions: { borderWidthPx: 2 },
    }),
    showMessage,
  });

  await controller.addBorderToImageTarget({
    alt: "demo",
    blockId: "nested-img",
    displayHeight: 10,
    displayWidth: 10,
    src: "/assets/demo.png",
  });

  expect(insertMarkdownAfterBlock).toHaveBeenNthCalledWith(
    2,
    "root-doc-1",
    expect.stringContaining("/assets/demo.quickedit-add-border-1.webp"),
  );
});

test("PowerButtonsController handles workflow-step synchronously and reports lock contention", async () => {
  const workflow = await import("../src/services/image-workflow.ts");
  vi.spyOn(workflow, "collectImageTargetsByDocId").mockResolvedValue([
    { alt: "p1", blockId: "b-1", displayHeight: 100, displayWidth: 100, src: "/assets/p1.png" },
  ]);

  const execution = new ExecutionController({
    getSettings: () => mergeSettings(),
    showMessage: vi.fn(),
  });
  vi.spyOn(execution, "processDocumentTargets").mockResolvedValue({
    failureCount: 0,
    processedCount: 1,
    savedBytes: 2048,
    skippedCount: 0,
    successCount: 1,
  });

  const confirmFn = vi.fn();
  const pbController = new PowerButtonsController({
    confirm: confirmFn,
    execution,
    getActiveEditor: () => undefined,
  });

  const result = await pbController.invokeCommand("current-document.replace.compress-50", {
    docId: "doc-1",
    sourcePlugin: "siyuan-power-buttons",
    trigger: "workflow-step",
  });

  expect(confirmFn).not.toHaveBeenCalled();
  expect(result).toEqual({
    alreadyNotified: true,
    ok: true,
    resultSummary: {
      failureCount: 0,
      label: "已处理 1 张图片，节省 2.00 KB",
      processedCount: 1,
      savedBytes: 2048,
      successCount: 1,
    },
  });

  let unlock!: () => void;
  execution.launchExclusive(() => new Promise<void>((resolve) => {
    unlock = resolve;
  }));

  const blockedResult = await pbController.invokeCommand("current-document.replace.compress-50", {
    docId: "doc-1",
    sourcePlugin: "siyuan-power-buttons",
    trigger: "workflow-step",
  });

  expect(blockedResult).toEqual({
    alreadyNotified: true,
    errorCode: "provider-unavailable",
    message: "图片快剪正在处理，请等待当前任务完成。",
    ok: false,
  });

  unlock();
});

test("MenuController caches inspected image info across consecutive menu openings", async () => {
  const workflow = await import("../src/services/image-workflow.ts");
  const buildInfoSpy = vi.spyOn(workflow, "buildImageInfoForTarget").mockResolvedValue("PNG，100 B");

  const execution = new ExecutionController({
    getSettings: () => mergeSettings(),
    showMessage: vi.fn(),
  });
  const menuController = new MenuController({
    confirm: vi.fn(),
    execution,
    getSettings: () => mergeSettings(),
    showMessage: vi.fn(),
  });

  const img = document.createElement("img");
  img.src = "/assets/cached.png";
  const block = document.createElement("div");
  block.dataset.nodeId = "block-1";
  block.appendChild(img);

  const addItem = vi.fn();
  menuController.decorateImageMenu({ element: img, menu: { addItem } as any });
  await Promise.resolve();
  await Promise.resolve();

  addItem.mockClear();
  menuController.decorateImageMenu({ element: img, menu: { addItem } as any });

  expect(buildInfoSpy).toHaveBeenCalledTimes(2);
  expect(addItem).toHaveBeenCalledWith(expect.objectContaining({
    label: "图片快剪",
    submenu: expect.arrayContaining([
      expect.objectContaining({
        label: "PNG，100 B",
        type: "readonly",
      }),
    ]),
  }));
});

test("ExecutionController dispose moves to terminal disposed state and blocks future runs", async () => {
  const showMessage = vi.fn();
  const controller = new ExecutionController({
    getSettings: () => mergeSettings(),
    showMessage,
  });

  expect(controller.getState()).toBe("idle");
  expect(controller.isBusy()).toBe(false);

  let releaseInFlight!: () => void;
  controller.launchExclusive(() => new Promise<void>((resolve) => {
    releaseInFlight = resolve;
  }));
  expect(controller.getState()).toBe("running");
  expect(controller.isBusy()).toBe(true);

  controller.dispose();
  expect(controller.getState()).toBe("disposed");
  expect(controller.isBusy()).toBe(false);

  // 即使在途任务结束，终态 disposed 也不应回退为 idle
  releaseInFlight();
  await Promise.resolve();
  await Promise.resolve();
  expect(controller.getState()).toBe("disposed");

  expect(controller.launchExclusive(async () => {})).toBe(false);
  expect(await controller.tryRunExclusiveAsync(async () => "nope")).toEqual({ started: false });
  expect(showMessage).not.toHaveBeenCalled();
});

test("PowerButtonsController rejects invocations after ExecutionController is disposed", async () => {
  const execution = new ExecutionController({
    getSettings: () => mergeSettings(),
    showMessage: vi.fn(),
  });
  const confirmFn = vi.fn();
  const pbController = new PowerButtonsController({
    confirm: confirmFn,
    execution,
    getActiveEditor: () => undefined,
  });

  execution.dispose();
  const result = await pbController.invokeCommand("current-document.replace.compress-50", {
    docId: "doc-1",
    sourcePlugin: "siyuan-power-buttons",
    trigger: "button-click",
  });

  expect(confirmFn).not.toHaveBeenCalled();
  expect(result).toEqual({
    errorCode: "provider-unavailable",
    message: "图片快剪插件已卸载，无法执行命令。",
    ok: false,
  });
});

test("MenuController invalidates image info cache and suppresses stale hydration notifications", async () => {
  const workflow = await import("../src/services/image-workflow.ts");
  let resolveFirst!: (val: string) => void;
  let resolveSecond!: (val: string) => void;
  vi.spyOn(workflow, "buildImageInfoForTarget")
    .mockImplementationOnce(() => new Promise((resolve) => {
      resolveFirst = resolve;
    }))
    .mockImplementationOnce(() => new Promise((resolve) => {
      resolveSecond = resolve;
    }));

  const showMessage = vi.fn();
  const execution = new ExecutionController({
    getSettings: () => mergeSettings({ showImageInfoNotification: true }),
    showMessage,
  });
  const menuController = new MenuController({
    confirm: vi.fn(),
    execution,
    getSettings: () => mergeSettings({ showImageInfoNotification: true }),
    showMessage,
  });

  const img1 = document.createElement("img");
  img1.src = "/assets/one.png";
  const block1 = document.createElement("div");
  block1.dataset.nodeId = "b-1";
  block1.appendChild(img1);

  const img2 = document.createElement("img");
  img2.src = "/assets/two.png";
  const block2 = document.createElement("div");
  block2.dataset.nodeId = "b-2";
  block2.appendChild(img2);

  const addItem1 = vi.fn();
  const addItem2 = vi.fn();
  menuController.decorateImageMenu({ element: img1, menu: { addItem: addItem1 } as any });
  menuController.decorateImageMenu({ element: img2, menu: { addItem: addItem2 } as any });

  // 第一个菜单的异步探针较晚返回，不应覆盖第二个菜单的 label 或通知
  resolveSecond("PNG，200 B");
  await Promise.resolve();
  await Promise.resolve();

  resolveFirst("PNG，100 B");
  await Promise.resolve();
  await Promise.resolve();

  expect(addItem2.mock.calls[0][0].submenu[0].label).toBe("PNG，200 B");
  expect(addItem1.mock.calls[0][0].submenu[0].label).toBe("读取图片信息中...");

  // 缓存失效后再次打开菜单应回到占位文本
  menuController.invalidateImageInfoCache();
  const addItem3 = vi.fn();
  menuController.decorateImageMenu({ element: img2, menu: { addItem: addItem3 } as any });
  expect(addItem3.mock.calls[0][0].submenu[0].label).toBe("读取图片信息中...");
});

// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

import { mergeSettings } from "../src/core/command-settings.ts";

vi.mock("siyuan", async (importOriginal) => {
  const actual = await importOriginal<typeof import("siyuan")>();
  return {
    ...actual,
    fetchSyncPost: vi.fn(),
    showMessage: vi.fn(),
  };
});

vi.mock("@/services/image-workflow.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/image-workflow.ts")>();
  return {
    ...actual,
    mergeSuperBlockImages: vi.fn(),
  };
});

import { fetchSyncPost, showMessage } from "siyuan";
import { mergeSuperBlockImages } from "@/services/image-workflow.ts";

const SUPER_BLOCK_HTML = `
  <div data-node-id="20240101100000-super1" data-type="NodeSuperBlock">
    <div data-node-id="20240101100000-img1"><img src="/assets/1.png"></div>
    <div data-node-id="20240101100000-img2"><img src="/assets/2.png"></div>
  </div>
`;

function createSuperBlockElement(): HTMLElement {
  const container = document.createElement("div");
  container.innerHTML = SUPER_BLOCK_HTML;
  document.body.appendChild(container);
  return container.querySelector<HTMLElement>('[data-node-id="20240101100000-super1"]') as HTMLElement;
}

type FetchCall = [string, unknown];

function mockKernelResponses(responses: Record<string, unknown>): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.mocked(fetchSyncPost).mockImplementation(async (url: string, data?: unknown) => {
    calls.push([url, data]);
    if (!(url in responses)) {
      throw new Error(`Unexpected kernel request: ${url}`);
    }
    return responses[url] as never;
  });
  return calls;
}

function ok(data: unknown) {
  return { code: 0, data, msg: "" };
}

function mockMergedResult() {
  vi.mocked(mergeSuperBlockImages).mockResolvedValue({
    fileName: "superblock-merge-test.webp",
    output: {
      blob: new Blob(["merged"], { type: "image/webp" }),
      bytes: 6,
      format: "webp",
      height: 10,
      width: 20,
    },
  });
}

async function createPlugin(backupEnabled: boolean) {
  const { default: SiyuanImageQuickEditPlugin } = await import("../src/index.ts");
  const plugin = new SiyuanImageQuickEditPlugin();
  (plugin as unknown as { settings: ReturnType<typeof mergeSettings> }).settings = mergeSettings({
    superBlockMergeBackupEnabled: backupEnabled,
  });
  return plugin;
}

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

test("merge with backup disabled keeps the current non-destructive flow", async () => {
  mockMergedResult();
  const calls = mockKernelResponses({
    "/api/asset/upload": ok({ succMap: { "superblock-merge-test.webp": "assets/superblock-merge-test.webp" } }),
    "/api/block/insertBlock": ok([]),
  });

  const plugin = await createPlugin(false);
  await (plugin as unknown as {
    executionController: { mergeImagesForSuperBlock(el: HTMLElement): Promise<void> };
  }).executionController.mergeImagesForSuperBlock(createSuperBlockElement());

  const urls = calls.map(([url]) => url);
  expect(urls).toContain("/api/asset/upload");
  expect(urls).toContain("/api/block/insertBlock");
  expect(urls).not.toContain("/api/query/sql");
  expect(urls).not.toContain("/api/filetree/createDocWithMd");
  expect(urls).not.toContain("/api/block/deleteBlock");
  expect(showMessage).toHaveBeenCalledWith("图片合并完成，结果已插入到超级块下方。", 6000, "info");
});

test("merge with backup enabled creates an empty sub-doc, inserts the merged image, then moves the super block", async () => {
  mockMergedResult();
  const calls = mockKernelResponses({
    "/api/asset/upload": ok({ succMap: { "superblock-merge-test.webp": "assets/superblock-merge-test.webp" } }),
    "/api/query/sql": ok([{
      box: "20240101100000-box1",
      root_id: "20240101100000-doc1",
      hpath: "/读书笔记",
    }]),
    "/api/filetree/createDocWithMd": ok("20240101120000-backup1"),
    "/api/block/insertBlock": ok([]),
    "/api/block/moveBlock": ok(null),
    "/api/block/getChildBlocks": ok([
      { id: "20240101120000-sbmoved", type: "sb" },
      { id: "20240101120000-emptyp", type: "p" },
    ]),
    "/api/block/deleteBlock": ok([]),
  });

  const plugin = await createPlugin(true);
  await (plugin as unknown as {
    executionController: { mergeImagesForSuperBlock(el: HTMLElement): Promise<void> };
  }).executionController.mergeImagesForSuperBlock(createSuperBlockElement());

  const urls = calls.map(([url]) => url);
  const backupAt = urls.indexOf("/api/filetree/createDocWithMd");
  const insertAt = urls.indexOf("/api/block/insertBlock");
  const moveAt = urls.indexOf("/api/block/moveBlock");
  expect(backupAt).toBeGreaterThanOrEqual(0);
  expect(insertAt).toBeGreaterThan(backupAt);
  expect(moveAt).toBeGreaterThan(insertAt);

  const createCall = calls.find(([url]) => url === "/api/filetree/createDocWithMd");
  expect(createCall?.[1]).toEqual(expect.objectContaining({
    notebook: "20240101100000-box1",
    parentID: "20240101100000-doc1",
    markdown: "",
  }));
  const backupPath = (createCall?.[1] as { path: string }).path;
  expect(backupPath).toMatch(/^\/读书笔记\/读书笔记-图片合并备份 \d{8}-\d{6}$/);
  const backupTitle = backupPath.split("/").pop() as string;

  const insertCall = calls.find(([url]) => url === "/api/block/insertBlock");
  expect(insertCall?.[1]).toEqual(expect.objectContaining({
    data: "![图片合并](assets/superblock-merge-test.webp)",
    dataType: "markdown",
    previousID: "20240101100000-super1",
  }));

  const moveCall = calls.find(([url]) => url === "/api/block/moveBlock");
  expect(moveCall?.[1]).toEqual({
    id: "20240101100000-super1",
    parentID: "20240101120000-backup1",
  });

  // deleteBlock 只允许用于备份文档内空段落清理，绝不删除主文档超级块
  const deleteCalls = calls.filter(([url]) => url === "/api/block/deleteBlock");
  expect(deleteCalls).toHaveLength(1);
  expect(deleteCalls[0][1]).toEqual({ id: "20240101120000-emptyp" });

  expect(showMessage).toHaveBeenCalledWith(
    `图片合并完成，原超级块已备份至「${backupTitle}」。`, 6000, "info");
});

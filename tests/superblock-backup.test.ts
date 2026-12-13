import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  backupAndReplaceSuperBlock,
  buildSuperBlockBackupTitle,
  createSuperBlockBackupDoc,
} from "../src/services/superblock-backup.ts";

vi.mock("siyuan", () => ({
  fetchSyncPost: vi.fn(),
}));

import { fetchSyncPost } from "siyuan";

const SUPER_BLOCK_ID = "20240101100000-super1";
const CONTEXT_ROW = {
  box: "20240101100000-box1",
  root_id: "20240101100000-doc1",
  hpath: "/读书笔记",
};
const BACKUP_DOC_ID = "20240101120000-backup1";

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

function failed(msg: string) {
  return { code: -1, data: null, msg };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("buildSuperBlockBackupTitle", () => {
  test("formats source title with timestamp as YYYYMMDD-HHMMSS", () => {
    const now = new Date(2026, 10, 7, 14, 30, 25);
    expect(buildSuperBlockBackupTitle("读书笔记", now)).toBe("读书笔记-图片合并备份 20261107-143025");
  });

  test("pads single digit date and time parts", () => {
    const now = new Date(2026, 0, 3, 8, 5, 2);
    expect(buildSuperBlockBackupTitle("doc", now)).toBe("doc-图片合并备份 20260103-080502");
  });
});

describe("createSuperBlockBackupDoc", () => {
  test("creates an empty sub-doc under the source doc with parentID", async () => {
    const calls = mockKernelResponses({
      "/api/query/sql": ok([CONTEXT_ROW]),
      "/api/filetree/createDocWithMd": ok(BACKUP_DOC_ID),
    });

    const result = await createSuperBlockBackupDoc({
      superBlockId: SUPER_BLOCK_ID,
      now: new Date(2026, 10, 7, 14, 30, 25),
    });

    expect(result).toEqual({
      backupDocId: BACKUP_DOC_ID,
      backupDocTitle: "读书笔记-图片合并备份 20261107-143025",
    });

    const createCall = calls.find(([url]) => url === "/api/filetree/createDocWithMd");
    expect(createCall?.[1]).toEqual({
      notebook: "20240101100000-box1",
      parentID: "20240101100000-doc1",
      path: "/读书笔记/读书笔记-图片合并备份 20261107-143025",
      markdown: "",
    });
  });

  test("derives the source title from the last hpath segment for nested docs", async () => {
    mockKernelResponses({
      "/api/query/sql": ok([{ ...CONTEXT_ROW, hpath: "/项目/子目录/读书笔记" }]),
      "/api/filetree/createDocWithMd": ok(BACKUP_DOC_ID),
    });

    const result = await createSuperBlockBackupDoc({
      superBlockId: SUPER_BLOCK_ID,
      now: new Date(2026, 10, 7, 14, 30, 25),
    });

    expect(result.backupDocTitle).toBe("读书笔记-图片合并备份 20261107-143025");
  });

  test("throws when the super block row is missing", async () => {
    const calls = mockKernelResponses({
      "/api/query/sql": ok([]),
    });

    await expect(createSuperBlockBackupDoc({ superBlockId: SUPER_BLOCK_ID })).rejects.toThrow(
      "找不到超级块所在的笔记本或文档信息",
    );

    expect(calls.map(([url]) => url)).not.toContain("/api/filetree/createDocWithMd");
  });
});

describe("backupAndReplaceSuperBlock", () => {
  function mockResponses(overrides: Partial<Record<string, unknown>> = {}): FetchCall[] {
    return mockKernelResponses({
      "/api/query/sql": ok([CONTEXT_ROW]),
      "/api/filetree/createDocWithMd": ok(BACKUP_DOC_ID),
      "/api/block/insertBlock": ok([]),
      "/api/block/moveBlock": ok(null),
      "/api/block/getChildBlocks": ok([
        { id: "20240101120000-sbmoved", type: "sb" },
        { id: "20240101120000-emptyp", type: "p" },
      ]),
      "/api/block/deleteBlock": ok([]),
      ...overrides,
    });
  }

  test("creates empty backup doc, inserts merged image, then moves the super block", async () => {
    const calls = mockResponses();

    const result = await backupAndReplaceSuperBlock({
      superBlockId: SUPER_BLOCK_ID,
      mergedMarkdown: "![图片合并](assets/merged.webp)",
    });

    expect(result.moveFailed).toBeUndefined();
    expect(result.phase).toBe("completed");
    expect(result.backup.backupDocId).toBe(BACKUP_DOC_ID);

    const urls = calls.map(([url]) => url);
    const createAt = urls.indexOf("/api/filetree/createDocWithMd");
    const insertAt = urls.indexOf("/api/block/insertBlock");
    const moveAt = urls.indexOf("/api/block/moveBlock");
    expect(createAt).toBeGreaterThanOrEqual(0);
    expect(insertAt).toBeGreaterThan(createAt);
    expect(moveAt).toBeGreaterThan(insertAt);

    const insertCall = calls.find(([url]) => url === "/api/block/insertBlock");
    expect(insertCall?.[1]).toEqual({
      data: "![图片合并](assets/merged.webp)",
      dataType: "markdown",
      previousID: SUPER_BLOCK_ID,
    });

    const moveCall = calls.find(([url]) => url === "/api/block/moveBlock");
    expect(moveCall?.[1]).toEqual({
      id: SUPER_BLOCK_ID,
      parentID: BACKUP_DOC_ID,
    });

    // 备份文档收尾：删除建文档遗留的空段落（仅此一处使用 deleteBlock）
    const deleteCalls = calls.filter(([url]) => url === "/api/block/deleteBlock");
    expect(deleteCalls).toHaveLength(1);
    expect(deleteCalls[0][1]).toEqual({ id: "20240101120000-emptyp" });
  });

  test("never fetches kramdown or copies block IDs (no duplicate-ID index entries)", async () => {
    const calls = mockResponses();

    await backupAndReplaceSuperBlock({
      superBlockId: SUPER_BLOCK_ID,
      mergedMarkdown: "![图片合并](assets/merged.webp)",
    });

    const kramdownCalls = calls.filter(([url, data]) =>
      url === "/api/block/getBlockKramdown"
      || (url === "/api/filetree/createDocWithMd" && Boolean((data as { markdown?: string })?.markdown?.trim())),
    );
    expect(kramdownCalls).toHaveLength(0);
  });

  test("cleans up the empty backup doc and aborts when inserting the merged image fails", async () => {
    const calls = mockResponses({
      "/api/block/insertBlock": failed("insert failed"),
    });

    await expect(backupAndReplaceSuperBlock({
      superBlockId: SUPER_BLOCK_ID,
      mergedMarkdown: "![图片合并](assets/merged.webp)",
    })).rejects.toThrow("insert failed");

    const urls = calls.map(([url]) => url);
    expect(urls).not.toContain("/api/block/moveBlock");
    expect(urls).toContain("/api/filetree/removeDocByID");
    const cleanupCall = calls.find(([url]) => url === "/api/filetree/removeDocByID");
    expect(cleanupCall?.[1]).toEqual({ id: BACKUP_DOC_ID });
  });

  test("reports moveFailed instead of throwing when the final move fails", async () => {
    const calls = mockResponses({
      "/api/block/moveBlock": failed("move failed"),
    });

    const result = await backupAndReplaceSuperBlock({
      superBlockId: SUPER_BLOCK_ID,
      mergedMarkdown: "![图片合并](assets/merged.webp)",
    });

    expect(result.moveFailed).toBe(true);
    expect(result.phase).toBe("partial-move-failed");
    expect(result.backup.backupDocId).toBe(BACKUP_DOC_ID);
    expect(calls.map(([url]) => url)).not.toContain("/api/block/getChildBlocks");
  });

  test("skips the empty-paragraph cleanup when the backup doc structure is unexpected", async () => {
    const calls = mockResponses({
      "/api/block/getChildBlocks": ok([
        { id: "20240101120000-sbmoved", type: "sb" },
        { id: "20240101120000-p1", type: "p" },
        { id: "20240101120000-p2", type: "p" },
      ]),
    });

    const result = await backupAndReplaceSuperBlock({
      superBlockId: SUPER_BLOCK_ID,
      mergedMarkdown: "![图片合并](assets/merged.webp)",
    });

    expect(result.moveFailed).toBeUndefined();
    expect(calls.filter(([url]) => url === "/api/block/deleteBlock")).toHaveLength(0);
  });

  test("skips empty-paragraph cleanup when first child is not a super block", async () => {
    const calls = mockResponses({
      "/api/block/getChildBlocks": ok([
        { id: "20240101120000-p1", type: "p" },
        { id: "20240101120000-p2", type: "p" },
      ]),
    });

    const result = await backupAndReplaceSuperBlock({
      superBlockId: SUPER_BLOCK_ID,
      mergedMarkdown: "![图片合并](assets/merged.webp)",
    });

    expect(result.phase).toBe("completed");
    expect(calls.filter(([url]) => url === "/api/block/deleteBlock")).toHaveLength(0);
  });
});

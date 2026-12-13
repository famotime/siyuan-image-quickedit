import {
  deleteBlockById,
  escapeSqlValue,
  insertMarkdownAfterBlock,
  moveBlockById,
  requestApi,
} from "@/services/kernel.ts";

export type SuperBlockBackupPhase =
  | "creating-backup"
  | "inserting-merged"
  | "moving-superblock"
  | "cleaning-backup"
  | "completed"
  | "rolled-back"
  | "partial-move-failed";

export interface SuperBlockBackupResult {
  backupDocId: string;
  backupDocTitle: string;
}

export interface SuperBlockReplaceResult {
  backup: SuperBlockBackupResult;
  /** 移动原超级块失败时为 true：合并图已插入主文档、备份文档已创建但为空，原超级块保留在主文档，需手动处理 */
  moveFailed?: boolean;
  phase?: SuperBlockBackupPhase;
}

const BACKUP_TITLE_SUFFIX = "-图片合并备份";

/**
 * 构造备份子文档标题：`<来源文档标题>-图片合并备份 YYYYMMDD-HHMMSS`
 */
export function buildSuperBlockBackupTitle(sourceDocTitle: string, now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${
    pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${sourceDocTitle}${BACKUP_TITLE_SUFFIX} ${timestamp}`;
}

function extractSourceDocTitle(hpath: string): string {
  const segments = hpath.split("/").filter(Boolean);
  return segments[segments.length - 1] || "";
}

interface SuperBlockContextRow {
  box: string;
  root_id: string;
  hpath: string;
}

async function getSuperBlockContext(superBlockId: string): Promise<SuperBlockContextRow> {
  const rows = await requestApi<Array<SuperBlockContextRow>>("/api/query/sql", {
    stmt: `select box, root_id, hpath from blocks where id = '${escapeSqlValue(superBlockId)}' limit 1`,
  });

  const row = rows[0];
  if (!row?.box || !row?.root_id) {
    throw new Error("找不到超级块所在的笔记本或文档信息，无法备份。");
  }

  return row;
}

/**
 * 创建空的备份子文档。原超级块内容随后通过 moveBlock 整体迁入——
 * 禁止用 kramdown 复制内容：复制会保留原始块 ID，在内核 blocktree 索引中产生
 * 重复条目，后续按 ID 定位的 insertBlock/deleteBlock 会解析到备份文档里的副本。
 */
export async function createSuperBlockBackupDoc(options: {
  superBlockId: string;
  now?: Date;
}): Promise<SuperBlockBackupResult> {
  const context = await getSuperBlockContext(options.superBlockId);
  const sourceDocTitle = extractSourceDocTitle(context.hpath);
  const backupDocTitle = buildSuperBlockBackupTitle(sourceDocTitle, options.now ?? new Date());
  const normalizedBasePath = context.hpath.replace(/\/+$/, "");
  const backupDocId = await requestApi<string>("/api/filetree/createDocWithMd", {
    notebook: context.box,
    parentID: context.root_id,
    path: `${normalizedBasePath}/${backupDocTitle}`,
    markdown: "",
  });

  if (!backupDocId) {
    throw new Error("备份文档创建失败。");
  }

  return {
    backupDocId,
    backupDocTitle,
  };
}

async function removeDocByIdSilently(backupDocId: string): Promise<void> {
  try {
    await requestApi("/api/filetree/removeDocByID", { id: backupDocId });
  }
  catch {
    // 尽力而为的清理，失败不影响主流程
  }
}

/**
 * 清理备份文档中建文档时遗留的空段落。
 * moveBlock 将超级块前插为首个块，建文档时的空段落落在末尾；结构不符时跳过。
 */
async function removeTrailingEmptyParagraphSilently(backupDocId: string): Promise<void> {
  try {
    const children = await requestApi<Array<{ id: string; type: string }>>("/api/block/getChildBlocks", {
      id: backupDocId,
    });
    if (!Array.isArray(children) || children.length !== 2) {
      return;
    }

    const [first, last] = children;
    if ((first?.type === "sb" || first?.type === "s") && last?.type === "p" && last.id) {
      await deleteBlockById(last.id);
    }
  }
  catch {
    // 尽力而为的清理，失败不影响主流程
  }
}

/**
 * 替换式合并收尾：备份 → 插入合并图 → 原子迁移原超级块。
 *
 * 1. creating-backup: 创建空备份子文档（失败则整体中止，主文档分毫未动）；
 * 2. inserting-merged: 合并图插入主文档超级块之后（此刻索引中无重复 ID，锚点解析确定）；失败则回滚删除空备份文档；
 * 3. moving-superblock: 原超级块（含图片）整体 moveBlock 迁入备份文档；失败返回 partial-move-failed；
 * 4. cleaning-backup: 清理备份文档遗留空段落，落入 completed 终态。
 */
export async function backupAndReplaceSuperBlock(options: {
  superBlockId: string;
  mergedMarkdown: string;
  now?: Date;
}): Promise<SuperBlockReplaceResult> {
  let phase: SuperBlockBackupPhase = "creating-backup";
  const backup = await createSuperBlockBackupDoc({
    superBlockId: options.superBlockId,
    now: options.now,
  });

  phase = "inserting-merged";
  try {
    await insertMarkdownAfterBlock(options.superBlockId, options.mergedMarkdown);
  }
  catch (error) {
    phase = "rolled-back";
    await removeDocByIdSilently(backup.backupDocId);
    throw error;
  }

  phase = "moving-superblock";
  try {
    await moveBlockById(options.superBlockId, backup.backupDocId);
  }
  catch {
    phase = "partial-move-failed";
    return {
      backup,
      moveFailed: true,
      phase,
    };
  }

  phase = "cleaning-backup";
  await removeTrailingEmptyParagraphSilently(backup.backupDocId);
  phase = "completed";

  return {
    backup,
    phase,
  };
}

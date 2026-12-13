import { escapeSqlValue, requestApi } from '@/services/kernel.ts';

interface DocBlockRow {
  id: string;
  markdown: string;
}

export async function getDocBlockMarkdowns(docId: string): Promise<DocBlockRow[]> {
  const normalizedDocId = docId.trim();
  if (!normalizedDocId) {
    return [];
  }

  const stmt = `select id, markdown from blocks where root_id = '${escapeSqlValue(normalizedDocId)}' and type not in ('d', 'c', 'm', 'html', 'av', 'query_embed', 'widget') order by sort asc`;
  console.log(`[siyuan-image-quickedit] getDocBlockMarkdowns: executing SQL for docId=${normalizedDocId}`);
  const rows = await requestApi<DocBlockRow[]>('/api/query/sql', { stmt });
  console.log(`[siyuan-image-quickedit] getDocBlockMarkdowns: returned ${rows.length} rows`);
  return rows;
}

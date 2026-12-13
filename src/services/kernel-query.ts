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
  return requestApi<DocBlockRow[]>('/api/query/sql', { stmt });
}

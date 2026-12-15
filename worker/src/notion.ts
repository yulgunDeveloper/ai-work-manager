export interface NotionPage {
  object: 'page';
  id: string;
  url: string;
  last_edited_time: string;
  in_trash?: boolean;
  archived?: boolean;
  parent: { type: string; data_source_id?: string; database_id?: string };
  properties: Record<string, any>;
}
export interface NotionList<T> { results: T[]; has_more: boolean; next_cursor: string | null }
export interface NotionBlock { id: string; type: string; has_children?: boolean; [k: string]: any }

export interface QueryBody {
  filter?: any;
  sorts?: { property: string; direction: 'ascending' | 'descending' }[];
  start_cursor?: string;
  page_size?: number;
}

export interface NotionClient {
  editText?(id:string,type:string,runs:unknown[]):Promise<void>;
  query(dataSourceId: string, body: QueryBody): Promise<NotionList<NotionPage>>;
  getPage(id: string): Promise<NotionPage>;
  createPage(dataSourceId: string, properties: Record<string, any>, children?: any[]): Promise<NotionPage>;
  trashPage(id: string): Promise<NotionPage>;
  updatePage(id: string, properties: Record<string, any>): Promise<NotionPage>;
  listBlocks(id: string, cursor?: string): Promise<NotionList<NotionBlock>>;
  appendBlocks(id: string, children: any[], after?: string): Promise<void>;
}

export class UpstreamError extends Error {
  constructor(public status: number, public code: string, public retryAfter?: number) { super(code); }
}

const NOTION_VERSION = '2025-09-03';

export class HttpNotion implements NotionClient {
  async editText(id:string,type:string,runs:unknown[]){
    await this.call('PATCH','/blocks/'+encodeURIComponent(id),{[type]:{rich_text:runs}});
  }
  constructor(private token: string, private fetcher: typeof fetch = fetch) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    // One quiet retry for 429/5xx keeps transient blips invisible; anything beyond is reported to the UI.
    for (let attempt = 0; ; attempt++) {
      const fetcher = this.fetcher;
      const res = await fetcher('https://api.notion.com/v1' + path, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.ok) return (await res.json()) as T;
      const retryAfter = Number(res.headers.get('Retry-After')) || undefined;
      let code = 'notion_error';
      try { code = ((await res.json()) as { code?: string }).code ?? code; } catch { /* body not exposed */ }
      const transient = res.status === 429 || res.status >= 500;
      if (transient && attempt === 0 && (retryAfter ?? 1) <= 2) {
        await new Promise((r) => setTimeout(r, (retryAfter ?? 0.5) * 1000));
        continue;
      }
      throw new UpstreamError(res.status, code, retryAfter);
    }
  }

  query(ds: string, body: QueryBody) { return this.call<NotionList<NotionPage>>('POST', `/data_sources/${ds}/query`, body); }
  getPage(id: string) { return this.call<NotionPage>('GET', `/pages/${id}`); }
  createPage(ds: string, properties: Record<string, any>, children?: any[]) {
    return this.call<NotionPage>('POST', '/pages', { parent: { type: 'data_source_id', data_source_id: ds }, properties, children });
  }
  trashPage(id: string) { return this.call<NotionPage>('PATCH', '/pages/' + id, { in_trash: true }); }
  updatePage(id: string, properties: Record<string, any>) { return this.call<NotionPage>('PATCH', `/pages/${id}`, { properties }); }
  listBlocks(id: string, cursor?: string) {
    return this.call<NotionList<NotionBlock>>('GET', `/blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${encodeURIComponent(cursor)}` : ''}`);
  }
  async appendBlocks(id: string, children: any[], after?: string) {
    await this.call('PATCH', `/blocks/${id}/children`, after ? { children, after } : { children });
  }
}

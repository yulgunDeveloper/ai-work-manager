/**
 * In-memory stand-in for the Notion API, speaking the same JSON shapes as api.notion.com (2025-09-03).
 * Used by unit tests and the local mock server. Never bundled into the Worker.
 */
import type { NotionBlock, NotionClient, NotionList, NotionPage, QueryBody } from '../notion.ts';
import { UpstreamError } from '../notion.ts';

type PropType = 'title' | 'rich_text' | 'select' | 'status' | 'checkbox' | 'date' | 'relation' | 'number' | 'unique_id' | 'formula' | 'last_edited_time';
export interface FakeSchema { [prop: string]: { type: PropType; options?: string[] } }

interface Stored { page: NotionPage; created: number; ds: string; blocks: NotionBlock[] }

export class FakeNotion implements NotionClient {
  private ds = new Map<string, { schema: FakeSchema; seq: number }>();
  private pages = new Map<string, Stored>();
  private failures: { method: string; error: UpstreamError }[] = [];
  private idSeq = 0;
  clock = () => Date.now();
  calls: { method: string; target: string }[] = [];

  addDataSource(id: string, schema: FakeSchema) { this.ds.set(id, { schema, seq: 0 }); }
  /** Make the next call(s) of a method fail, e.g. failNext('query', 429). */
  failNext(method: string, status: number, code = 'rate_limited', times = 1) {
    for (let i = 0; i < times; i++) this.failures.push({ method, error: new UpstreamError(status, code, status === 429 ? 1 : undefined) });
  }
  get writes() { return this.calls.filter((c) => ['createPage', 'trashPage', 'updatePage', 'appendBlocks', 'editText'].includes(c.method)); }
  allPages(ds: string) { return [...this.pages.values()].filter((s) => s.ds === ds).map((s) => s.page); }

  private hit(method: string, target: string) {
    this.calls.push({ method, target });
    const i = this.failures.findIndex((f) => f.method === method || f.method === '*');
    if (i >= 0) throw this.failures.splice(i, 1)[0].error;
  }
  /** Notion rounds last_edited_time down to the minute. */
  private stamp() { const d = new Date(this.clock()); d.setUTCSeconds(0, 0); return d.toISOString(); }
  private newId() {
    const n = (++this.idSeq).toString(16).padStart(12, '0');
    return `00000000-0000-4000-8000-${n}`;
  }

  // ----- write-format -> read-format -----
  private materialize(dsId: string, input: Record<string, any>, base: Record<string, any> = {}): Record<string, any> {
    const { schema } = this.ds.get(dsId)!;
    const out = { ...base };
    for (const [name, v] of Object.entries(input)) {
      const def = schema[name];
      if (!def) throw new UpstreamError(400, 'validation_error');
      const rt = (arr: any[]) => (arr ?? []).map((t: any) => ({ type: 'text', text: t.text, plain_text: t.text?.content ?? t.plain_text ?? '' }));
      switch (def.type) {
        case 'title': out[name] = { type: 'title', title: rt(v.title) }; break;
        case 'rich_text': out[name] = { type: 'rich_text', rich_text: rt(v.rich_text) }; break;
        case 'select':
          if (v.select && def.options && !def.options.includes(v.select.name)) throw new UpstreamError(400, 'validation_error');
          out[name] = { type: 'select', select: v.select ? { name: v.select.name } : null }; break;
        case 'status':
          if (!def.options!.includes(v.status?.name)) throw new UpstreamError(400, 'validation_error');
          out[name] = { type: 'status', status: { name: v.status.name } }; break;
        case 'checkbox': out[name] = { type: 'checkbox', checkbox: !!v.checkbox }; break;
        case 'date': out[name] = { type: 'date', date: v.date ? { start: v.date.start, end: null } : null }; break;
        case 'relation': out[name] = { type: 'relation', relation: (v.relation ?? []).map((r: any) => ({ id: r.id })), has_more: false }; break;
        case 'number': out[name] = { type: 'number', number: v.number ?? null }; break;
        case 'formula': out[name] = { type: 'formula', formula: v.formula }; break;
        default: throw new UpstreamError(400, 'validation_error'); // read-only properties
      }
    }
    return out;
  }

  private fill(dsId: string, props: Record<string, any>, seq: number, edited: string) {
    const { schema } = this.ds.get(dsId)!;
    for (const [name, def] of Object.entries(schema)) {
      if (def.type === 'unique_id') props[name] = { type: 'unique_id', unique_id: { prefix: null, number: seq } };
      else if (def.type === 'last_edited_time') props[name] = { type: 'last_edited_time', last_edited_time: edited };
      else if (!(name in props)) {
        const empty: Record<string, any> = {
          title: { type: 'title', title: [] }, rich_text: { type: 'rich_text', rich_text: [] }, select: { type: 'select', select: null },
          status: { type: 'status', status: { name: def.options?.[0] } }, checkbox: { type: 'checkbox', checkbox: false },
          date: { type: 'date', date: null }, relation: { type: 'relation', relation: [], has_more: false }, number: { type: 'number', number: null },
          formula: { type: 'formula', formula: { type: 'string', string: '' } },
        };
        props[name] = empty[def.type];
      }
    }
    return props;
  }

  // ----- NotionClient -----
  async createPage(dsId: string, properties: Record<string, any>, children: any[] = []): Promise<NotionPage> {
    this.hit('createPage', dsId);
    const d = this.ds.get(dsId);
    if (!d) throw new UpstreamError(404, 'object_not_found');
    const id = this.newId();
    const edited = this.stamp();
    const page: NotionPage = {
      object: 'page', id, url: `https://www.notion.so/${id.replace(/-/g, '')}`, created_time: edited, last_edited_time: edited,
      parent: { type: 'data_source_id', data_source_id: dsId },
      properties: this.fill(dsId, this.materialize(dsId, properties), ++d.seq, edited),
    };
    this.pages.set(id, { page, created: this.clock() + this.idSeq / 1000, ds: dsId, blocks: children.map((c) => this.toBlock(c)) });
    return structuredClone(page);
  }

  async trashPage(id: string) {
    this.hit('trashPage', id);
    const row = this.pages.get(id);
    if (!row) throw new UpstreamError(404, 'object_not_found');
    row.page.in_trash = true;
    return structuredClone(row.page);
  }

  async updatePage(id: string, properties: Record<string, any>): Promise<NotionPage> {
    this.hit('updatePage', id);
    const s = this.pages.get(id);
    if (!s) throw new UpstreamError(404, 'object_not_found');
    s.page.properties = this.materialize(s.ds, properties, s.page.properties);
    this.touch(s);
    return structuredClone(s.page);
  }

  private touch(s: Stored) {
    s.page.last_edited_time = this.stamp();
    for (const v of Object.values(s.page.properties)) if (v.type === 'last_edited_time') v.last_edited_time = s.page.last_edited_time;
  }

  async getPage(id: string): Promise<NotionPage> {
    this.hit('getPage', id);
    const s = this.pages.get(id);
    if (!s) throw new UpstreamError(404, 'object_not_found');
    return structuredClone(s.page);
  }

  async query(dsId: string, body: QueryBody): Promise<NotionList<NotionPage>> {
    this.hit('query', dsId);
    const d = this.ds.get(dsId);
    if (!d) throw new UpstreamError(404, 'object_not_found');
    let rows = [...this.pages.values()].filter((s) => s.ds === dsId && !s.page.in_trash && (!body.filter || this.match(s, body.filter)));
    const sorts = body.sorts?.length ? body.sorts : [{ timestamp: 'created_time', direction: 'descending' } as any];
    rows.sort((a, b) => {
      for (const so of sorts as any[]) {
        const c = this.cmp(a, b, so, d.schema);
        if (c) return so.direction === 'descending' ? -c : c;
      }
      return 0;
    });
    const size = Math.min(body.page_size ?? 100, 100);
    const start = body.start_cursor ? Number(body.start_cursor.replace('cur_', '')) : 0;
    const slice = rows.slice(start, start + size);
    const more = start + size < rows.length;
    return { results: slice.map((s) => structuredClone(s.page)), has_more: more, next_cursor: more ? `cur_${start + size}` : null };
  }

  async listBlocks(id: string, cursor?: string): Promise<NotionList<NotionBlock>> {
    this.hit('listBlocks', id);
    const s = this.pages.get(id);
    if (!s) throw new UpstreamError(404, 'object_not_found');
    const start = cursor ? Number(cursor.replace('cur_', '')) : 0;
    const more = start + 100 < s.blocks.length;
    return { results: structuredClone(s.blocks.slice(start, start + 100)), has_more: more, next_cursor: more ? `cur_${start + 100}` : null };
  }

  async appendBlocks(id: string, children: any[], after?: string): Promise<void> {
    this.hit('appendBlocks', id);
    const s = this.pages.get(id);
    if (!s) throw new UpstreamError(404, 'object_not_found');
    const blocks = children.map((c) => this.toBlock(c));
    const at = after ? s.blocks.findIndex((b) => b.id === after) : -1;
    if (after && at < 0) throw new UpstreamError(400, 'validation_error');
    if (at >= 0) s.blocks.splice(at + 1, 0, ...blocks); else s.blocks.push(...blocks);
    this.touch(s);
  }

  async editText(id: string, type: string, runs: any[]): Promise<void> {
    this.hit('editText', id);
    for (const s of this.pages.values()) {
      const b = s.blocks.find((x) => x.id === id);
      if (!b) continue;
      if (b.type !== type) throw new UpstreamError(400, 'validation_error');
      b[type] = { ...b[type], rich_text: runs.map((t: any) => ({ ...t, plain_text: t.text?.content ?? '' })) };
      this.touch(s);
      return;
    }
    throw new UpstreamError(404, 'object_not_found');
  }

  private toBlock(c: any): NotionBlock {
    const inner = c[c.type] ?? {};
    return { object: 'block', id: this.newId(), type: c.type, has_children: false,
      [c.type]: { ...inner, rich_text: (inner.rich_text ?? []).map((t: any) => ({ ...t, plain_text: t.text?.content ?? '' })) } };
  }

  // ----- filter / sort -----
  private value(s: Stored, prop: string): any { return s.page.properties[prop]; }
  private str(p: any): string {
    if (!p) return '';
    switch (p.type) {
      case 'title': return p.title.map((t: any) => t.plain_text).join('');
      case 'rich_text': return p.rich_text.map((t: any) => t.plain_text).join('');
      case 'select': return p.select?.name ?? '';
      case 'status': return p.status?.name ?? '';
      case 'date': return p.date?.start ?? '';
      case 'last_edited_time': return p.last_edited_time;
      case 'unique_id': return String(p.unique_id.number).padStart(8, '0');
      default: return '';
    }
  }

  private match(s: Stored, f: any): boolean {
    if (f.and) return f.and.every((x: any) => this.match(s, x));
    if (f.or) return f.or.some((x: any) => this.match(s, x));
    const p = this.value(s, f.property);
    if (p === undefined) throw new UpstreamError(400, 'validation_error');
    const [kind, cond] = Object.entries(f).find(([k]) => k !== 'property')! as [string, any];
    const v = this.str(p);
    switch (kind) {
      case 'title': case 'rich_text': case 'select': case 'status': {
        if ('equals' in cond) return v === cond.equals;
        if ('does_not_equal' in cond) return v !== cond.does_not_equal;
        if ('contains' in cond) return v.toLowerCase().includes(String(cond.contains).toLowerCase());
        if ('is_empty' in cond) return !v;
        if ('is_not_empty' in cond) return !!v;
        break;
      }
      case 'checkbox': return p.checkbox === cond.equals;
      case 'relation': {
        const ids = p.relation.map((r: any) => r.id.replace(/-/g, ''));
        if ('contains' in cond) return ids.includes(String(cond.contains).replace(/-/g, ''));
        if ('is_empty' in cond) return ids.length === 0;
        break;
      }
      case 'date': {
        const d = v.slice(0, 10);
        if ('is_empty' in cond) return !d;
        if (!d) return false;
        if ('on_or_after' in cond) return d >= cond.on_or_after;
        if ('on_or_before' in cond) return d <= cond.on_or_before;
        if ('equals' in cond) return d === cond.equals;
        if ('before' in cond) return d < cond.before;
        if ('after' in cond) return d > cond.after;
        break;
      }
    }
    throw new UpstreamError(400, 'validation_error');
  }

  private cmp(a: Stored, b: Stored, so: any, schema: FakeSchema): number {
    if (so.timestamp === 'created_time') return a.created - b.created;
    const def = schema[so.property];
    if (!def) throw new UpstreamError(400, 'validation_error');
    const va = this.str(this.value(a, so.property)), vb = this.str(this.value(b, so.property));
    if (!va && !vb) return 0;
    if (!va) return so.direction === 'descending' ? -1 : 1; // empty values last
    if (!vb) return so.direction === 'descending' ? 1 : -1;
    if (def.options && (def.type === 'select' || def.type === 'status')) return def.options.indexOf(va) - def.options.indexOf(vb);
    return va.localeCompare(vb);
  }
}

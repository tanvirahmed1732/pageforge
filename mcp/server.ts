// PageForge MCP server.
// Live mode: talks to the PageForge tab in your browser over a local WebSocket (127.0.0.1).
// File mode: reads and writes .pageforge files directly when a `file` path is given.
// stdout carries the MCP protocol, so every log line goes to stderr.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { produce, setAutoFreeze } from 'immer';
import { randomBytes } from 'node:crypto';
import { promises as fs, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { DocData } from '../src/types';
import { DOC_OPS, READ_OPS, validateDoc } from '../src/agent/ops';
import { postProcess } from '../src/store/postprocess';
import { createDoc, createNode, solid, uid } from '../src/doc/model';

setAutoFreeze(false);
const VERSION = '1.0.0';
const log = (...a: unknown[]) => console.error('[pageforge-mcp]', ...a);

// ---------- config & pairing code ----------

const CONFIG_DIR = path.join(homedir(), '.pageforge');
const CONFIG_FILE = path.join(CONFIG_DIR, 'bridge.json');

function loadConfig(): { code: string; port: number } {
  let cfg: { code?: string; port?: number } = {};
  try {
    cfg = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    /* first run */
  }
  if (!cfg.code) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = randomBytes(6);
    const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    cfg.code = `${raw.slice(0, 3)}-${raw.slice(3)}`;
    mkdirSync(CONFIG_DIR, { recursive: true });
    writeFileSync(CONFIG_FILE, JSON.stringify({ code: cfg.code, port: cfg.port ?? 7337 }, null, 2));
  }
  return { code: cfg.code, port: Number(process.env.PAGEFORGE_PORT) || cfg.port || 7337 };
}

const CONFIG = loadConfig();
const norm = (c: unknown) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const ALLOWED_ORIGINS = [
  'https://tanvirahmed1732.github.io',
  ...(process.env.PAGEFORGE_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
];

function originAllowed(origin: string | undefined): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

// ---------- bridge ----------

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

class Bridge {
  mode: 'none' | 'host' | 'agent' = 'none';
  private wss: WebSocketServer | null = null;
  private tab: WebSocket | null = null;
  tabInfo: Record<string, unknown> | null = null;
  private upstream: WebSocket | null = null;
  private agents = new Map<string, WebSocket>();
  private pending = new Map<string, Pending>();
  private seq = 0;
  private starting: Promise<void> | null = null;

  ensure(): Promise<void> {
    if (this.mode === 'host' || (this.mode === 'agent' && this.upstream?.readyState === WebSocket.OPEN)) return Promise.resolve();
    if (!this.starting) this.starting = this.start().finally(() => (this.starting = null));
    return this.starting;
  }

  private start(): Promise<void> {
    return new Promise((resolve) => {
      const wss = new WebSocketServer({ host: '127.0.0.1', port: CONFIG.port });
      wss.once('listening', () => {
        this.mode = 'host';
        this.wss = wss;
        wss.on('connection', (ws, req) => this.onConnection(ws, req.headers.origin));
        log(`bridge listening on ws://127.0.0.1:${CONFIG.port}`);
        resolve();
      });
      wss.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          // another PageForge MCP server (e.g. Claude Desktop) owns the port: relay through it
          this.connectAsAgent().then(resolve, () => resolve());
        } else {
          log('bridge error', err.message);
          resolve();
        }
      });
    });
  }

  private connectAsAgent(): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${CONFIG.port}`);
      const fail = () => reject(new Error('Could not reach the PageForge bridge'));
      ws.once('error', fail);
      ws.once('open', () => ws.send(JSON.stringify({ type: 'hello', role: 'agent', code: CONFIG.code })));
      ws.on('message', (data) => {
        const msg = JSON.parse(String(data));
        if (msg.type === 'welcome') {
          ws.off('error', fail);
          this.mode = 'agent';
          this.upstream = ws;
          log('relaying through the existing PageForge bridge');
          resolve();
        } else if (msg.type === 'response') this.settle(msg);
        else if (msg.type === 'error') fail();
      });
      ws.on('close', () => {
        if (this.upstream === ws) {
          this.upstream = null;
          this.mode = 'none';
        }
      });
    });
  }

  private onConnection(ws: WebSocket, origin: string | undefined) {
    let role: 'tab' | 'agent' | null = null;
    let agentKey = '';
    const timer = setTimeout(() => !role && ws.close(), 5000);
    ws.on('message', (data) => {
      let msg: { type: string; role?: string; code?: string; id?: string; op?: string; args?: unknown; client?: Record<string, unknown>; ok?: boolean; result?: unknown; error?: string };
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (!role) {
        if (msg.type !== 'hello') return ws.close();
        if (norm(msg.code) !== norm(CONFIG.code)) {
          ws.send(JSON.stringify({ type: 'error', message: 'Wrong pairing code' }));
          return ws.close();
        }
        if (msg.role === 'tab') {
          if (!originAllowed(origin)) {
            ws.send(JSON.stringify({ type: 'error', message: `Origin ${origin ?? '(none)'} is not allowed` }));
            return ws.close();
          }
          if (this.tab && this.tab !== ws) {
            this.tab.send(JSON.stringify({ type: 'replaced' }));
            this.tab.close();
          }
          role = 'tab';
          this.tab = ws;
          this.tabInfo = msg.client ?? null;
          log('PageForge tab connected', this.tabInfo?.fileName ?? '');
        } else if (msg.role === 'agent' && !origin) {
          role = 'agent';
          agentKey = String(++this.seq);
          this.agents.set(agentKey, ws);
        } else return ws.close();
        clearTimeout(timer);
        ws.send(JSON.stringify({ type: 'welcome', version: VERSION }));
        return;
      }
      if (role === 'tab' && msg.type === 'response' && msg.id) {
        if (msg.id.startsWith('a:')) {
          const [, key, ...rest] = msg.id.split(':');
          this.agents.get(key)?.send(JSON.stringify({ ...msg, id: rest.join(':') }));
        } else this.settle(msg as { id: string; ok: boolean; result?: unknown; error?: string });
      }
      if (role === 'agent' && msg.type === 'request' && msg.id) {
        if (!this.tab || this.tab.readyState !== WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'response', id: msg.id, ok: false, error: NOT_CONNECTED }));
          return;
        }
        this.tab.send(JSON.stringify({ ...msg, id: `a:${agentKey}:${msg.id}` }));
      }
    });
    ws.on('close', () => {
      clearTimeout(timer);
      if (role === 'tab' && this.tab === ws) {
        this.tab = null;
        this.tabInfo = null;
        log('PageForge tab disconnected');
      }
      if (role === 'agent') this.agents.delete(agentKey);
    });
  }

  private settle(msg: { id: string; ok: boolean; result?: unknown; error?: string }) {
    const p = this.pending.get(msg.id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new Error(msg.error ?? 'PageForge reported an error'));
  }

  tabConnected() {
    return this.mode === 'host' ? !!this.tab && this.tab.readyState === WebSocket.OPEN : this.mode === 'agent';
  }

  async request(op: string, args: Record<string, unknown> = {}, timeoutMs = 60000): Promise<unknown> {
    await this.ensure();
    const id = `h:${++this.seq}`;
    let target: WebSocket | null = null;
    if (this.mode === 'host') target = this.tab && this.tab.readyState === WebSocket.OPEN ? this.tab : null;
    else if (this.mode === 'agent') target = this.upstream;
    if (!target) throw new Error(NOT_CONNECTED);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`PageForge did not answer within ${timeoutMs / 1000}s`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      target!.send(JSON.stringify({ type: 'request', id, op, args }));
    });
  }
}

const NOT_CONNECTED = `No PageForge tab is connected. Open PageForge (https://tanvirahmed1732.github.io/pageforge/), click the plug button "Connect to Claude", and enter pairing code ${CONFIG.code}. Or pass a "file" path to edit a .pageforge file on disk instead.`;

const bridge = new Bridge();

// ---------- file mode ----------

async function readDoc(file: string): Promise<DocData> {
  const p = path.resolve(file);
  if (!existsSync(p)) throw new Error(`File not found: ${p}`);
  return validateDoc(JSON.parse(await fs.readFile(p, 'utf8')));
}

async function writeDoc(file: string, doc: DocData) {
  const p = path.resolve(file);
  await fs.mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp-${process.pid}`;
  await fs.writeFile(tmp, JSON.stringify(doc));
  await fs.rename(tmp, p);
}

async function fileOp(file: string, op: string, args: Record<string, unknown>) {
  const doc = await readDoc(file);
  const ctx = { pageId: typeof args.pageId === 'string' && doc.nodes[args.pageId] ? args.pageId : doc.pageIds[0] };
  if (READ_OPS.has(op)) return DOC_OPS[op](doc, args, ctx);
  let result: unknown;
  let next = produce(doc, (d) => {
    result = DOC_OPS[op](d, args, ctx);
  });
  next = postProcess(doc, next);
  await writeDoc(file, { ...next, updatedAt: Date.now() });
  return result;
}

// ---------- images: URLs and local paths become data URLs ----------

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif' };

async function toDataUrl(ref: string): Promise<string> {
  if (ref.startsWith('data:image/')) return ref;
  let buf: Buffer;
  let mime: string;
  if (/^https?:\/\//i.test(ref)) {
    const res = await fetch(ref, { headers: { 'User-Agent': 'PageForge-MCP' } });
    if (!res.ok) throw new Error(`Could not download image ${ref} (HTTP ${res.status})`);
    mime = (res.headers.get('content-type') ?? '').split(';')[0] || MIME[path.extname(new URL(ref).pathname).toLowerCase()] || 'image/png';
    buf = Buffer.from(await res.arrayBuffer());
  } else {
    const p = path.resolve(ref.replace(/^file:\/\//, ''));
    buf = await fs.readFile(p);
    mime = MIME[path.extname(p).toLowerCase()] ?? 'image/png';
  }
  if (!mime.startsWith('image/')) throw new Error(`${ref} is not an image (${mime})`);
  if (buf.length > 15 * 1024 * 1024) throw new Error(`${ref} is larger than 15 MB`);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

async function resolveImages(v: unknown): Promise<unknown> {
  if (Array.isArray(v)) return Promise.all(v.map(resolveImages));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = k === 'image' && typeof val === 'string' ? await toDataUrl(val) : await resolveImages(val);
    return out;
  }
  return v;
}

// ---------- tool helpers ----------

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
const ok = (data: unknown): { content: Content[] } => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 1) }] });
const err = (e: unknown) => ({ content: [{ type: 'text' as const, text: `Error: ${(e as Error).message}` }], isError: true });

async function runDoc(op: string, args: Record<string, unknown>) {
  const { file, ...rest } = args;
  const resolved = (await resolveImages(rest)) as Record<string, unknown>;
  if (typeof file === 'string' && file) return fileOp(file, op, resolved);
  return bridge.request(op, resolved);
}

const fileArg = z.string().optional().describe('Path to a .pageforge file to edit directly on disk. Omit to work on the file open in the connected PageForge browser tab (live, with undo).');
const ids = z.union([z.string(), z.array(z.string())]).describe('Layer id or array of ids');

const PROPS_DOC = `Layer properties (all optional):
- name, x, y, rotation, opacity (0-1), visible, locked
- width / height: a number, "hug" (fit content) or "fill" (fill the auto-layout parent)
- minWidth, maxWidth, minHeight, maxHeight
- fill: "#hex" | "rgba(...)" | "linear-gradient(135deg, #a 0%, #b 100%)" | "radial-gradient(...)" | {image: "https://… or C:/path.png", fit: "fill"|"fit"|"stretch"|"tile"} | null; fills: array of those (bottom to top)
- stroke: "#hex" or {color, width, align: "inside"|"center"|"outside", style: "solid"|"dashed"|"dotted"}; strokeWidth, strokeAlign, strokeStyle, strokeSides [t,r,b,l]
- radius: number or [topLeft, topRight, bottomRight, bottomLeft]
- shadow: {x, y, blur, spread, color: "rgba(0,0,0,.2)", inner?} or an array; blur (layer blur); backgroundBlur
- Auto layout (frames): layout "row"|"column"|"wrap"|"grid"|"none", gap (number or "auto" = space-between), rowGap, padding (n | [vertical, horizontal] | [t,r,b,l]), align "start"|"center"|"end"|"space-between" (main axis), crossAlign "start"|"center"|"end"|"stretch"|"baseline", columns, rows (grid)
- absolute: true to ignore the parent's auto layout; constraints {horizontal: left|right|left_right|center|scale, vertical: top|bottom|top_bottom|center|scale}; clip
- Text: text, fontFamily (any Google Font, e.g. "Inter", "Poppins", "Playfair Display"), fontSize, fontWeight (100-900 or "bold"), italic, lineHeight (px number, "150%" or "auto"; a number under 4 means a multiplier), letterSpacing (px or "2%"), paragraphSpacing, textAlign left|center|right|justify, verticalAlign, textCase upper/lower/capitalize as "uppercase"|"lowercase"|"capitalize", decoration "underline"|"line-through", list "bullet"|"number", textResize "auto-width"|"auto-height"|"fixed"|"truncate", maxLines, color (text colour)
- Images: image (URL, local file path or data URL; becomes the fill), imageFit, alt
- Web export: htmlTag ("section","header","nav","footer","h1","p","button","a","img"...), link (URL or other-page.html), cssClass, overflow "vertical"|"horizontal"|"both", sticky (stays put when scrolling)`;

const SPEC_DOC = `Each layer spec is an object with "type" plus the properties below, and optional "children" (an array of specs).
Types: frame (container; use auto layout for web sections), text, rect, ellipse/circle, line, image (rect with an image fill, exported as <img>), svg (pass "svg": markup), vector/path (pass "path": an SVG path d, plus "viewBox" if needed), polygon, star, group (needs children), component (a frame that becomes a main component), instance (pass "component": id or name, optional "variant": {Prop: "Value"}, "textOverrides": {"Text layer name": "new text"}).
Defaults: top-level frames get a white fill and are placed to the right of existing content; nested frames have no fill; text hugs its content unless width is set ("fill" or a number makes it wrap).
Tips for web pages: make each page a top-level frame (e.g. width 1440) with layout "column"; build sections as frames with layout "row"/"column", padding and gap; use width "fill" for full-width children; name layers meaningfully (names become CSS classes).

${PROPS_DOC}

Example: [{"type":"frame","name":"Home","width":1440,"layout":"column","fill":"#fff","children":[{"type":"frame","name":"Hero","width":"fill","layout":"column","padding":[96,80],"gap":24,"crossAlign":"center","fill":"linear-gradient(180deg,#F4F2FF 0%,#FFFFFF 100%)","htmlTag":"section","children":[{"type":"text","text":"Build faster","fontFamily":"Poppins","fontSize":64,"fontWeight":700,"htmlTag":"h1"},{"type":"frame","name":"CTA","layout":"row","padding":[14,28],"radius":10,"fill":"#5B4CFF","link":"signup.html","children":[{"type":"text","text":"Get started","color":"#fff","fontWeight":600}]}]}]}]`;

// ---------- server ----------

const server = new McpServer(
  { name: 'pageforge', version: VERSION },
  {
    instructions: `PageForge is a browser design tool for website pages that exports HTML/CSS. Use these tools to read and edit designs.
Live mode (default) edits the file open in the user's PageForge browser tab: changes appear instantly and can be undone. File mode: pass "file" with a .pageforge path to edit a file on disk.
Workflow: pageforge_status → get_document / get_tree to learn ids → build to create whole sections at once → update_nodes for tweaks → screenshot to check the result visually → export_html when done.
Prefer auto layout frames over absolute positioning so exported pages are responsive.`,
  },
);

server.registerTool(
  'pageforge_status',
  { title: 'Connection status', description: 'Check whether a PageForge browser tab is connected, which file and page it has open, and get the pairing code to give the user if it is not connected.' },
  async () => {
    await bridge.ensure();
    let tab: unknown = null;
    try {
      tab = await bridge.request('status', {}, 5000);
    } catch {
      /* not connected */
    }
    return ok({
      connected: !!tab,
      bridge: bridge.mode === 'agent' ? 'relaying through another PageForge MCP instance' : bridge.mode === 'host' ? `listening on ws://127.0.0.1:${CONFIG.port}` : 'not running',
      pairingCode: CONFIG.code,
      tab,
      howToConnect: tab ? undefined : `Open https://tanvirahmed1732.github.io/pageforge/ (or your local dev URL), click the plug button "Connect to Claude" and enter ${CONFIG.code}.`,
    });
  },
);

server.registerTool(
  'get_document',
  { title: 'Document overview', description: 'Pages, their top-level frames, components, styles and variables of the file.', inputSchema: { file: fileArg } },
  async (a) => runDoc('get_document', a).then(ok, err),
);

server.registerTool(
  'get_tree',
  {
    title: 'Layer tree',
    description: 'Layer tree with ids, types, names, positions, sizes, auto layout, text and fills. Defaults to the current page. In file mode the size of hug/fill layers is the last size the browser measured.',
    inputSchema: { file: fileArg, nodeId: z.string().optional().describe('Start from this layer (default: current page)'), pageId: z.string().optional().describe('Page id or name'), depth: z.number().int().min(0).max(20).optional().describe('How many levels to include (default 4)') },
  },
  async (a) => runDoc('get_tree', a).then(ok, err),
);

server.registerTool('get_node', { title: 'Layer details', description: 'Every property of one layer as stored in the document.', inputSchema: { file: fileArg, id: z.string() } }, async (a) => runDoc('get_node', a).then(ok, err));

server.registerTool(
  'find_nodes',
  { title: 'Find layers', description: 'Search layers by name, type (FRAME, TEXT, RECTANGLE, INSTANCE, COMPONENT…) or text content.', inputSchema: { file: fileArg, name: z.string().optional(), type: z.string().optional(), text: z.string().optional(), pageId: z.string().optional() } },
  async (a) => runDoc('find_nodes', a).then(ok, err),
);

server.registerTool(
  'build',
  {
    title: 'Build layers from a spec',
    description: `Create one or more layer trees in a single call: whole pages, sections, cards or single layers.\n\n${SPEC_DOC}`,
    inputSchema: {
      file: fileArg,
      nodes: z.array(z.record(z.string(), z.any())).describe('Layer specs to create'),
      parentId: z.string().optional().describe('Parent layer id (frame, section, component or group). Omit to add top-level to the page.'),
      pageId: z.string().optional().describe('Page id or name, when adding top-level layers'),
      index: z.number().int().optional().describe('Insert position among the parent\'s children (0 = bottom/first). Default: end.'),
    },
  },
  async (a) => runDoc('build', a).then(ok, err),
);

server.registerTool(
  'update_nodes',
  { title: 'Update layers', description: `Change properties of one or more layers. Editing a layer inside an instance records an override.\n\n${PROPS_DOC}`, inputSchema: { file: fileArg, ids, props: z.record(z.string(), z.any()) } },
  async (a) => runDoc('update_nodes', a).then(ok, err),
);

server.registerTool('delete_nodes', { title: 'Delete layers', description: 'Delete layers (layers inside instances are hidden instead).', inputSchema: { file: fileArg, ids } }, async (a) => runDoc('delete_nodes', a).then(ok, err));

server.registerTool(
  'move_nodes',
  { title: 'Move / reparent layers', description: 'Move layers into another parent and/or position. index 0 is the first child (bottom of the stack, first in auto layout).', inputSchema: { file: fileArg, ids, parentId: z.string(), index: z.number().int().optional(), x: z.number().optional(), y: z.number().optional() } },
  async (a) => runDoc('move_nodes', a).then(ok, err),
);

server.registerTool(
  'duplicate_nodes',
  { title: 'Duplicate layers', description: 'Duplicate layers next to the originals. Top-level frames are placed to the right by default.', inputSchema: { file: fileArg, ids, offsetX: z.number().optional(), offsetY: z.number().optional(), name: z.string().optional() } },
  async (a) => runDoc('duplicate_nodes', a).then(ok, err),
);

server.registerTool(
  'wrap_nodes',
  {
    title: 'Group / frame / boolean',
    description: 'Wrap sibling layers in a group, a frame, an auto layout frame, a main component, or a boolean shape.',
    inputSchema: { file: fileArg, ids, kind: z.enum(['group', 'frame', 'autolayout', 'component', 'boolean']), booleanOp: z.enum(['union', 'subtract', 'intersect', 'exclude']).optional(), name: z.string().optional(), props: z.record(z.string(), z.any()).optional() },
  },
  async (a) => runDoc('wrap_nodes', { ...a, booleanOp: a.booleanOp?.toUpperCase() }).then(ok, err),
);

server.registerTool('ungroup', { title: 'Ungroup', description: 'Remove groups, booleans or frames, keeping their children in place.', inputSchema: { file: fileArg, ids } }, async (a) => runDoc('ungroup', a).then(ok, err));

server.registerTool(
  'make_component',
  { title: 'Create component', description: 'Turn a frame into a main component (other layers are wrapped in one).', inputSchema: { file: fileArg, id: z.string(), name: z.string().optional(), description: z.string().optional() } },
  async (a) => runDoc('make_component', a).then(ok, err),
);

server.registerTool(
  'combine_as_variants',
  { title: 'Combine as variants', description: 'Combine main components into a variant set. Name variants like "Size=Large, State=Hover" (rename them with update_nodes).', inputSchema: { file: fileArg, ids, name: z.string().optional() } },
  async (a) => runDoc('combine_as_variants', a).then(ok, err),
);

server.registerTool(
  'create_instance',
  {
    title: 'Insert component instance',
    description: 'Place an instance of a component.',
    inputSchema: {
      file: fileArg,
      component: z.string().describe('Component id, name, or "Set name"'),
      parentId: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      index: z.number().int().optional(),
      variant: z.record(z.string(), z.string()).optional().describe('e.g. {"State":"Hover"}'),
      textOverrides: z.record(z.string(), z.string()).optional().describe('{"Text layer name": "new text"}'),
      componentProps: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
      props: z.record(z.string(), z.any()).optional(),
    },
  },
  async (a) => runDoc('create_instance', a).then(ok, err),
);

server.registerTool(
  'set_instance',
  {
    title: 'Change an instance',
    description: 'Swap component or variant, set component properties and text overrides, reset overrides, or detach an instance.',
    inputSchema: { file: fileArg, id: z.string(), component: z.string().optional(), variant: z.record(z.string(), z.string()).optional(), componentProps: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(), textOverrides: z.record(z.string(), z.string()).optional(), reset: z.boolean().optional(), detach: z.boolean().optional() },
  },
  async (a) => runDoc('set_instance', a).then(ok, err),
);

server.registerTool(
  'manage_pages',
  { title: 'Pages', description: 'List, create, rename, duplicate or delete pages, or set a page background colour.', inputSchema: { file: fileArg, action: z.enum(['list', 'create', 'rename', 'duplicate', 'delete', 'background']), pageId: z.string().optional().describe('Page id or name'), name: z.string().optional(), color: z.string().optional() } },
  async (a) => runDoc('manage_pages', a).then(ok, err),
);

server.registerTool(
  'define_variables',
  {
    title: 'Create / update variables',
    description: 'Create or update design tokens in a collection. Values can differ per mode, e.g. {"name":"color/bg","values":{"Light":"#FFFFFF","Dark":"#111111"}}. Types are inferred (COLOR, NUMBER, STRING, BOOLEAN) or set with "type". Alias another variable with "{other/name}". HTML export turns variables into CSS custom properties.',
    inputSchema: {
      file: fileArg,
      collection: z.string().describe('Collection name (created if missing)'),
      modes: z.array(z.string()).optional().describe('Mode names, e.g. ["Light","Dark"]'),
      variables: z.array(z.object({ name: z.string(), type: z.string().optional(), value: z.any().optional(), values: z.record(z.string(), z.any()).optional() })),
    },
  },
  async (a) => runDoc('define_variables', a).then(ok, err),
);

server.registerTool(
  'bind_variable',
  { title: 'Apply variable to layers', description: 'Bind a layer property to a variable (pass variable: null to unbind). Properties: fill, stroke, radius, gap, padding, width, height, opacity, strokeWeight, fontSize, characters, visible.', inputSchema: { file: fileArg, ids, property: z.string(), variable: z.string().nullable() } },
  async (a) => runDoc('bind_variable', a).then(ok, err),
);

server.registerTool(
  'set_variable_mode',
  { title: 'Set variable mode', description: 'Make a frame (and everything inside it) use a mode of a collection, e.g. Dark. Pass mode: null to inherit again.', inputSchema: { file: fileArg, ids, collection: z.string(), mode: z.string().nullable() } },
  async (a) => runDoc('set_variable_mode', a).then(ok, err),
);

server.registerTool(
  'create_style',
  { title: 'Create style', description: 'Create or update a colour (FILL), TEXT, EFFECT or GRID style from a layer and/or properties, and optionally apply it to layers.', inputSchema: { file: fileArg, name: z.string(), type: z.enum(['FILL', 'TEXT', 'EFFECT', 'GRID']), fromNodeId: z.string().optional(), props: z.record(z.string(), z.any()).optional(), applyTo: ids.optional() } },
  async (a) => runDoc('create_style', a).then(ok, err),
);

server.registerTool('apply_style', { title: 'Apply style', description: 'Apply a style (id or name) to layers.', inputSchema: { file: fileArg, ids, style: z.string() } }, async (a) => runDoc('apply_style', a).then(ok, err));

server.registerTool(
  'add_interaction',
  {
    title: 'Add prototype interaction',
    description: 'Add a prototype interaction. Navigate links between top-level frames also become real links in the HTML export.',
    inputSchema: {
      file: fileArg,
      id: z.string().describe('Layer that triggers it'),
      trigger: z.enum(['click', 'hover', 'press', 'mouse_enter', 'mouse_leave', 'after_delay', 'key']).optional(),
      action: z.enum(['navigate', 'change_to', 'open_overlay', 'swap_overlay', 'close_overlay', 'back', 'scroll_to', 'url', 'set_variable']).optional(),
      destination: z.string().optional().describe('Frame / variant / layer id or name'),
      url: z.string().optional(),
      newTab: z.boolean().optional(),
      transition: z.enum(['instant', 'dissolve', 'smart_animate', 'move_in', 'move_out', 'push', 'slide_in', 'slide_out']).optional(),
      direction: z.enum(['left', 'right', 'top', 'bottom']).optional(),
      duration: z.number().optional(),
      easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'spring']).optional(),
      delay: z.number().optional(),
      key: z.string().optional(),
      variable: z.string().optional(),
      value: z.union([z.string(), z.number(), z.boolean()]).optional(),
      overlayPosition: z.enum(['center', 'top', 'bottom', 'left', 'right']).optional(),
      replace: z.boolean().optional().describe('Remove the layer\'s other interactions first'),
    },
  },
  async (a) => runDoc('add_interaction', a).then(ok, err),
);

server.registerTool('clear_interactions', { title: 'Remove interactions', description: 'Remove all prototype interactions from layers.', inputSchema: { file: fileArg, ids } }, async (a) => runDoc('clear_interactions', a).then(ok, err));

// ---------- live-only tools ----------

server.registerTool(
  'screenshot',
  { title: 'Screenshot', description: 'Render a layer (default: the frame containing the selection, else the first frame on the page) as a PNG so you can check the design. Needs the live tab.', inputSchema: { nodeId: z.string().optional(), scale: z.number().optional(), maxSize: z.number().optional().describe('Longest side in pixels (default 1600)') } },
  async (a) => {
    try {
      const r = (await bridge.request('screenshot', a, 120000)) as { data: string; mimeType: string; name: string };
      return { content: [{ type: 'image' as const, data: r.data, mimeType: r.mimeType }, { type: 'text' as const, text: `Screenshot of "${r.name}"` }] };
    } catch (e) {
      return err(e);
    }
  },
);

server.registerTool(
  'select',
  { title: 'Select & zoom', description: 'Select layers in the PageForge tab (and zoom to them) so the user can see them, or switch page.', inputSchema: { ids: ids.optional(), pageId: z.string().optional(), zoom: z.boolean().optional() } },
  async (a) => bridge.request('select', a).then(ok, err),
);

server.registerTool('get_selection', { title: 'Get selection', description: 'Layers the user currently has selected in the PageForge tab.' }, async () => bridge.request('get_selection').then(ok, err));

server.registerTool(
  'history',
  { title: 'Undo / redo', description: 'Undo or redo in the PageForge tab.', inputSchema: { action: z.enum(['undo', 'redo']), steps: z.number().int().min(1).max(50).optional() } },
  async (a) => bridge.request('history', a).then(ok, err),
);

server.registerTool(
  'export_html',
  {
    title: 'Export HTML/CSS',
    description: 'Export frames as web pages (one .html + .css per frame, first frame = index.html, images in images/). With outDir the files are written to disk; without it the HTML and CSS are returned. Needs the live tab.',
    inputSchema: { frameIds: z.array(z.string()).optional().describe('Default: all frames on the current page'), outDir: z.string().optional(), fixedWidth: z.boolean().optional().describe('Fixed width centred instead of fluid'), inlineImages: z.boolean().optional() },
  },
  async (a) => {
    try {
      const r = (await bridge.request('export_html', a, 120000)) as { pages: { file: string; html: string; css: string }[]; images: Record<string, string> };
      if (!a.outDir) return ok(r.pages.map((p) => `===== ${p.file} =====\n${p.html}\n===== ${p.file.replace(/\.html$/, '.css')} =====\n${p.css}`).join('\n\n'));
      const dir = path.resolve(a.outDir);
      await fs.mkdir(path.join(dir, 'images'), { recursive: true });
      const written: string[] = [];
      for (const p of r.pages) {
        await fs.writeFile(path.join(dir, p.file), p.html);
        await fs.writeFile(path.join(dir, p.file.replace(/\.html$/, '.css')), p.css);
        written.push(p.file, p.file.replace(/\.html$/, '.css'));
      }
      for (const [rel, dataUrl] of Object.entries(r.images)) {
        await fs.writeFile(path.join(dir, rel), Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
        written.push(rel);
      }
      return ok({ outDir: dir, files: written });
    } catch (e) {
      return err(e);
    }
  },
);

server.registerTool(
  'export_image',
  { title: 'Export images', description: 'Export layers as PNG, JPG, WEBP, SVG or PDF files into a folder. Needs the live tab.', inputSchema: { nodeIds: z.array(z.string()).optional(), format: z.enum(['PNG', 'JPG', 'WEBP', 'SVG', 'PDF']).optional(), scale: z.number().optional(), outDir: z.string() } },
  async (a) => {
    try {
      const r = (await bridge.request('export_image', a, 180000)) as { name: string; format: string; data: string }[];
      const dir = path.resolve(a.outDir);
      await fs.mkdir(dir, { recursive: true });
      const files: string[] = [];
      for (const img of r) {
        const base = img.name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'layer';
        let f = path.join(dir, `${base}.${img.format.toLowerCase()}`);
        for (let i = 2; files.includes(f); i++) f = path.join(dir, `${base}-${i}.${img.format.toLowerCase()}`);
        await fs.writeFile(f, Buffer.from(img.data, 'base64'));
        files.push(f);
      }
      return ok({ files });
    } catch (e) {
      return err(e);
    }
  },
);

server.registerTool(
  'save_file',
  { title: 'Save tab to file', description: 'Save the document open in the PageForge tab to a .pageforge file on disk.', inputSchema: { path: z.string() } },
  async (a) => {
    try {
      const doc = (await bridge.request('get_doc_json', {}, 60000)) as DocData;
      const p = a.path.endsWith('.pageforge') ? a.path : `${a.path}.pageforge`;
      await writeDoc(p, doc);
      return ok({ saved: path.resolve(p) });
    } catch (e) {
      return err(e);
    }
  },
);

server.registerTool(
  'open_file',
  { title: 'Open file in tab', description: 'Open a .pageforge file from disk in the connected PageForge tab (it becomes a new file in the browser).', inputSchema: { path: z.string() } },
  async (a) => {
    try {
      const doc = await readDoc(a.path);
      return ok(await bridge.request('load_doc', { doc }, 60000));
    } catch (e) {
      return err(e);
    }
  },
);

server.registerTool(
  'new_file',
  {
    title: 'New design file',
    description: 'Create a new design. With "path" it is written to disk (file mode); otherwise it opens in the PageForge tab.',
    inputSchema: { name: z.string().optional(), template: z.enum(['blank', 'desktop', 'mobile', 'responsive']).optional(), path: z.string().optional() },
  },
  async (a) => {
    try {
      if (!a.path) return ok(await bridge.request('new_file', a, 60000));
      const doc = createDoc(a.name ?? path.basename(a.path).replace(/\.pageforge$/, ''));
      const page = doc.nodes[doc.pageIds[0]];
      const add = (name: string, x: number, w: number, h: number) => {
        const f = createNode('FRAME', { name, x, y: 0, width: w, height: h, fills: [solid('#FFFFFF')], parentId: page.id });
        doc.nodes[f.id] = f;
        page.children.push(f.id);
      };
      const t = a.template ?? 'blank';
      if (t === 'desktop' || t === 'responsive') add('Desktop', 0, 1440, 1024);
      if (t === 'responsive') add('Tablet', 1540, 768, 1024);
      if (t === 'mobile' || t === 'responsive') add('Mobile', t === 'responsive' ? 2408 : 0, 390, 844);
      doc.id = uid('f');
      const p = a.path.endsWith('.pageforge') ? a.path : `${a.path}.pageforge`;
      if (existsSync(p)) throw new Error(`${path.resolve(p)} already exists`);
      await writeDoc(p, doc);
      return ok({ created: path.resolve(p) });
    } catch (e) {
      return err(e);
    }
  },
);

async function main() {
  await bridge.ensure();
  await server.connect(new StdioServerTransport());
  log(`ready (pairing code ${CONFIG.code})`);
}

main().catch((e) => {
  log('fatal', e);
  process.exit(1);
});

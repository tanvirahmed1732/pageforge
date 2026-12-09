// Manual end-to-end check: starts the bundled server over stdio and calls tools.
// Usage: node mcp/test-client.mjs <scenario> [file]
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [, , scenario = 'file', file = 'test.pageforge'] = process.argv;
const client = new Client({ name: 'pageforge-test', version: '0.0.1' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ['mcp/dist/pageforge-mcp.mjs'], stderr: 'inherit' }));
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.map((c) => (c.type === 'text' ? c.text : `[${c.type} ${c.mimeType} ${c.data.length} b64 chars]`)).join('\n');
  console.log(`\n### ${name}${r.isError ? ' (ERROR)' : ''}\n${text.slice(0, 1800)}`);
  return r;
};

const tools = await client.listTools();
console.log('tools:', tools.tools.length, tools.tools.map((t) => t.name).join(', '));
await call('pageforge_status');

if (scenario === 'file') {
  await call('new_file', { path: file, name: 'MCP file test', template: 'blank' });
  await call('build', { file, nodes: [{ type: 'frame', name: 'Home', width: 1200, layout: 'column', padding: 40, gap: 16, children: [
    { type: 'text', text: 'Hello from MCP', fontSize: 48, fontWeight: 'bold' },
    { type: 'frame', name: 'Card', layout: 'row', gap: 12, padding: [16, 24], radius: 12, fill: 'linear-gradient(90deg, #EEF 0%, #FEE 100%)', shadow: { y: 4, blur: 12, color: 'rgba(0,0,0,.15)' }, children: [{ type: 'text', text: 'Card text', color: '#333' }] },
  ] }] });
  await call('define_variables', { file, collection: 'Theme', modes: ['Light', 'Dark'], variables: [{ name: 'color/brand', values: { Light: '#5B4CFF', Dark: '#A9A2FF' } }] });
  const found = await call('find_nodes', { file, name: 'Card' });
  const id = JSON.parse(found.content[0].text)[0].id;
  await call('bind_variable', { file, ids: id, property: 'fill', variable: 'color/brand' });
  await call('make_component', { file, id, name: 'Card' });
  await call('create_instance', { file, component: 'Card', textOverrides: { 'Card text': 'Overridden!' } });
  await call('get_tree', { file, depth: 3 });
  await call('update_nodes', { file, ids: 'nope', props: { x: 1 } });
}
if (scenario === 'live') {
  // wait for the browser tab to connect
  for (let i = 0; i < 90; i++) {
    const r = await client.callTool({ name: 'pageforge_status', arguments: {} });
    if (JSON.parse(r.content[0].text).connected) break;
    await new Promise((res) => setTimeout(res, 1000));
  }
  await call('pageforge_status');
  await call('build', { nodes: [{ type: 'frame', name: 'Landing', width: 1280, layout: 'column', fill: '#ffffff', children: [
    { type: 'frame', name: 'Nav', width: 'fill', layout: 'row', padding: [20, 64], align: 'space-between', crossAlign: 'center', htmlTag: 'nav', children: [
      { type: 'text', text: 'Acme', fontFamily: 'Poppins', fontSize: 24, fontWeight: 700 },
      { type: 'frame', name: 'Links', layout: 'row', gap: 32, children: ['Features', 'Pricing', 'Blog'].map((t) => ({ type: 'text', text: t, fontSize: 16, color: '#444' })) },
    ] },
    { type: 'frame', name: 'Hero', width: 'fill', layout: 'column', padding: [96, 64], gap: 24, crossAlign: 'center', fill: 'linear-gradient(180deg, #F3F0FF 0%, #FFFFFF 100%)', htmlTag: 'section', children: [
      { type: 'text', text: 'Ship pages faster', fontFamily: 'Poppins', fontSize: 64, fontWeight: 700, htmlTag: 'h1' },
      { type: 'text', text: 'Designed in PageForge, built by Claude over MCP.', fontSize: 20, color: '#555', width: 640, textAlign: 'center' },
      { type: 'frame', name: 'CTA', layout: 'row', padding: [14, 28], radius: 10, fill: '#5B4CFF', shadow: { y: 6, blur: 16, color: 'rgba(91,76,255,0.35)' }, children: [{ type: 'text', text: 'Get started', color: '#ffffff', fontWeight: 600 }] },
      { type: 'image', name: 'Hero shot', image: 'https://picsum.photos/id/1015/960/400', width: 960, height: 400, radius: 16 },
    ] },
  ] }] });
  await new Promise((res) => setTimeout(res, 1500));
  const shot = await call('screenshot', { maxSize: 900 });
  const img = shot.content.find((c) => c.type === 'image');
  if (img) (await import('node:fs')).writeFileSync(process.argv[4] ?? 'shot.png', Buffer.from(img.data, 'base64'));
  await call('export_html', { outDir: process.argv[5] ?? 'out' });
  await call('history', { action: 'undo' });
  await call('get_document');
}
await client.close();

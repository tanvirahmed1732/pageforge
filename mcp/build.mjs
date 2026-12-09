// Bundles the MCP server and its dependencies into one file: mcp/dist/pageforge-mcp.mjs
import { build } from 'esbuild';

await build({
  entryPoints: ['mcp/server.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  outfile: 'mcp/dist/pageforge-mcp.mjs',
  external: ['bufferutil', 'utf-8-validate'],
  // CommonJS dependencies (ws) call require(); give the ESM bundle one
  banner: { js: "import { createRequire as __pfCreateRequire } from 'node:module'; const require = __pfCreateRequire(import.meta.url);" },
  logLevel: 'warning',
});

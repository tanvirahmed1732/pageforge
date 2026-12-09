# PageForge MCP server

Lets Claude (Claude Code or Claude Desktop) read and edit PageForge designs.

- **Live mode:** Claude edits the file open in your PageForge browser tab. Every change appears immediately and can be undone with Ctrl+Z.
- **File mode:** Claude edits a `.pageforge` file on disk when you give it a path. The browser doesn't need to be open.

Everything runs on your computer. The bridge listens only on `127.0.0.1`, and a browser tab must enter your pairing code before it can connect.

## Setup

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/tanvirahmed1732/pageforge.git
```

The server is a single prebuilt file, `mcp/dist/pageforge-mcp.mjs`, so there's nothing to install or build.

### Claude Code

```bash
claude mcp add pageforge -s user -- node "/full/path/to/pageforge/mcp/dist/pageforge-mcp.mjs"
```

Then restart Claude Code. Run `/mcp` to check that `pageforge` is connected.

### Claude Desktop

Open **Settings → Developer → Edit Config** (this is `%APPDATA%\Claude\claude_desktop_config.json` on Windows, or `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS) and add:

```json
{
  "mcpServers": {
    "pageforge": {
      "command": "node",
      "args": ["C:/full/path/to/pageforge/mcp/dist/pageforge-mcp.mjs"]
    }
  }
}
```

Then fully quit and reopen Claude Desktop.

Claude Code and Claude Desktop can both be set up at once. The second one to start relays through the first, so they share one connection to your tab.

## Connect the browser tab

1. Open PageForge at https://tanvirahmed1732.github.io/pageforge/ and open a file.
2. Ask Claude: *"What's my PageForge pairing code?"* Claude runs `pageforge_status` and tells you. The code is also stored in `~/.pageforge/bridge.json`.
3. Click the **plug** button in the toolbar (or on the home screen), enter the code, and click **Connect**. The dot turns green.

The tab remembers the code and reconnects by itself. Chrome, Edge and Firefox are supported. Safari blocks connections from a website to localhost.

## What Claude can do

| Area | Tools |
| --- | --- |
| Read | `pageforge_status`, `get_document`, `get_tree`, `get_node`, `find_nodes`, `get_selection` |
| Build and edit | `build` (whole sections from one JSON spec), `update_nodes`, `delete_nodes`, `move_nodes`, `duplicate_nodes`, `wrap_nodes` (group, frame, auto layout, component, boolean), `ungroup` |
| Components | `make_component`, `combine_as_variants`, `create_instance`, `set_instance` |
| Design tokens | `define_variables`, `bind_variable`, `set_variable_mode`, `create_style`, `apply_style` |
| Prototype | `add_interaction`, `clear_interactions` |
| Pages and files | `manage_pages`, `new_file`, `open_file`, `save_file` |
| Live tab only | `screenshot`, `select`, `history` (undo/redo), `export_html`, `export_image` |

Examples of things to ask:

- *"Build a landing page for a coffee shop in PageForge: nav, hero, 3 feature cards, testimonials, footer."*
- *"Make the buttons a component with Primary and Secondary variants and use it everywhere."*
- *"Add light and dark colour variables and switch the Home frame to dark."*
- *"Take a screenshot and fix anything that looks off."*
- *"Export the site as HTML to C:/sites/coffee."*
- *"Edit C:/designs/shop.pageforge: rename the hero headline to 'Fresh every morning'."*

## Options

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `PAGEFORGE_PORT` | `7337` | Bridge port; change it in the tab's Connect dialog under Advanced too |
| `PAGEFORGE_ORIGINS` | none | Extra allowed website origins, comma-separated (for a fork hosted elsewhere) |

To get a new pairing code, delete `~/.pageforge/bridge.json` and restart Claude.

## Develop

```bash
npm install
npm run build:mcp                    # type-check and bundle to mcp/dist/pageforge-mcp.mjs
node mcp/test-client.mjs file x.pageforge   # file-mode smoke test
node mcp/test-client.mjs live        # waits for a tab to connect, then builds a page
```

The tools share one operations module (`src/agent/ops.ts`) between the browser tab and file mode, so both behave the same.

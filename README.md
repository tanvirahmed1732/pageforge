# PageForge

A browser-based design tool for building website pages, modelled on the Figma Design editor, that exports clean HTML and CSS.

**Open it:** https://tanvirahmed1732.github.io/pageforge/

No install and no account are needed. Your files are saved automatically in your browser. To share a design with a teammate, use **File → Save to computer** and send them the `.pageforge` file. They open it from the home screen with **Open .pageforge file**, or by dropping it on the page.

## What it does

### Canvas and tools
- Infinite canvas with zoom and pan (Ctrl+scroll, Space+drag, middle mouse, trackpad pinch)
- Multiple pages per file
- Tools: Move, Scale (K), Frame with device presets, Section, Slice, Rectangle, Line, Arrow, Ellipse (with arcs, rings and pie shapes), Polygon, Star, Pen, Pencil, Text, Hand, Comment, Place image
- Smart guides with snapping to edges, centres, layout grid columns and ruler guides
- Alt-hover distance measurement, rulers, draggable guides, pixel grid, outline mode

### Layers and editing
- Layers panel with nesting, drag to reorder or reparent, rename, lock, hide, and search
- Group, ungroup, frame selection, masks
- Booleans (union, subtract, intersect, exclude), flatten, and vector point editing
- Align, distribute, tidy up, bring forward or back, flip
- Copy and paste (including images and SVG from the clipboard), duplicate, Alt+drag to duplicate, undo/redo
- Copy as CSS, SVG or PNG

### Properties
- Position, size, rotation, independent corner radii, clip content
- Constraints (left, right, left and right, centre, scale), applied live when you resize a frame
- Fills: solid, linear, radial, angular and diamond gradients, and images (fill, fit, stretch, tile) with exposure, contrast, saturation and other adjustments; multiple fills and blend modes
- Strokes: inside, centre or outside; per-side weights; dashed or dotted; arrow and round caps
- Effects: drop shadow, inner shadow, layer blur, background blur
- Layer opacity and blend modes
- Text: Google Fonts, local fonts, weight, size, line height, letter and paragraph spacing, alignment, decoration, case, lists, auto width, auto height, fixed size, and truncation
- Selection colours: edit every colour used in a selection at once

### Layout
- Auto layout: vertical, horizontal, wrap and grid, with gap, auto gap, padding, alignment, hug, fill and fixed sizing, min and max sizes, absolute positioning, and stacking order
- Layout grids (columns, rows, grid)

### Design systems
- Components, instances, overrides, reset, detach, and go to main component
- Variants (component sets), plus boolean and text component properties
- Colour, text, effect and grid styles
- Variables (colour, number, string, boolean) with collections, modes such as light and dark, and aliases, bindable to fills, strokes, radius, gap, padding, size, opacity, font size, text and visibility
- Assets panel: drag components onto the canvas

### Prototyping
- Drag from a layer to a frame to link them, or build interactions in the Prototype panel
- Triggers: click, hover, press, mouse enter or leave, after delay, key press
- Actions: navigate, change to (interactive components), open, swap or close overlay, back, scroll to, open link, set variable
- Transitions: instant, dissolve, smart animate, move in or out, push, slide in or out, with easing and duration
- Present mode with fit-width, fit-screen and actual size; scrolling frames and sticky (fixed) layers

### Export and handoff
- **HTML + CSS**: each frame becomes a page in a .zip (`index.html`, one `.css` per page, and an `images/` folder). Auto layout becomes flexbox or CSS grid, constraints become responsive positioning, variables become CSS custom properties, and prototype links become real links between pages. You can choose fluid or fixed width and set the HTML tag, link, CSS class and alt text per layer.
- PNG, JPG, WEBP, SVG and PDF at any scale, per layer or in bulk
- Code panel: measurements, typography, colours, and CSS or HTML for any layer

### Collaboration (local)
- Comments pinned on the canvas with replies and resolve
- Version history with named versions and restore
- Autosave in the browser; save and open `.pageforge` files to share

## Use it with Claude (MCP)

PageForge includes an MCP server, so Claude Code or Claude Desktop can build and edit designs for you: live in your open tab, or directly in `.pageforge` files. Setup takes two minutes. See [mcp/README.md](mcp/README.md).

## Not built yet

These are honest gaps compared with Figma:
- Real-time multiplayer editing (the app has no server; files are shared by sending them)
- Mixed styles inside one text layer (each text layer has one style)
- Plugins and widgets, built-in AI features (Claude can edit designs through the MCP server instead), and Dev Mode's Code Connect
- Importing `.fig` or Sketch files
- Outline stroke, and true vector networks (paths are used instead)
- Conditional logic in prototypes
- SVG export of non-vector layers embeds HTML inside the SVG
- FigJam, Slides, Sites, Make, Buzz and Weave (only the Design editor was in scope)

See `docs/figma-feature-inventory.md` for the full research list.

## Keyboard shortcuts

Press **Ctrl+Shift+?** in the app, or open **Help → Keyboard shortcuts**.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173/pageforge/
npm run build      # type-check and build to dist/
npm run deploy     # build and publish dist/ to the gh-pages branch
```

Built with React, TypeScript, Vite, Zustand, Immer, paper.js (booleans), html-to-image, jsPDF and JSZip.

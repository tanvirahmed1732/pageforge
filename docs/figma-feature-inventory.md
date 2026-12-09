# Figma Feature Inventory (research, December 2026)

Figma is now a suite of products, not one editor. This inventory groups every
major capability so we can decide what to build and in what order.

Sources: figma.com/blog/config-2026-recap, help.figma.com "What's new from Config 2026",
figma.com/blog/config-2025-recap, figma.com/designers, figma.com/engineers,
Figma Learn help center categories.

---

## 1. Figma Design (the core editor)

### 1.1 Canvas and navigation
- Infinite canvas with pan (space+drag, scroll) and zoom (ctrl+scroll, Z, shift+0/1/2)
- Pages (multiple pages per file), page list
- Rulers, guides (drag from rulers), pixel grid, snap to pixel grid
- Smart guides / snapping to objects, distance measurement (hold Alt)
- Outline mode, pixel preview, multiplayer cursors
- Minimap-like "zoom to selection", "zoom to fit"

### 1.2 Tools
- Move / Scale (K) tool
- Frame (F) with device presets (iPhone, Android, Desktop, Tablet, Social, Paper)
- Section tool
- Shapes: Rectangle, Line, Arrow, Ellipse (with arc/ring/pie), Polygon, Star
- Pen tool (vector networks, not just paths), Pencil (freehand)
- Text tool (point text and fixed-size text boxes)
- Hand tool, Comment tool
- Image/video placement, Slice tool (export regions)
- Figma Draw (2025): brushes, variable-width strokes, lasso select, shape builder, vector texture/noise

### 1.3 Layers and selection
- Layers panel: tree, rename, reorder, lock, hide, collapse, search
- Groups, frames-in-frames, nesting, select matching layers, select all with same properties
- Boolean operations: Union, Subtract, Intersect, Exclude, Flatten
- Masks (alpha and vector), "use as mask"
- Align (6 directions), distribute, tidy up, smart selection (spacing handles)
- Copy/paste, duplicate, paste over selection, paste to replace, copy as CSS/SVG/PNG

### 1.4 Properties (right panel)
- Position X/Y, W/H, rotation, corner radius (independent corners, corner smoothing/squircle)
- Constraints (left/right/center/scale/top/bottom)
- Clip content
- Fills: solid, linear/radial/angular/diamond gradient, image (fill/fit/crop/tile), video, multiple fills, blend modes
- Strokes: inside/center/outside, per-side weights, dashes, caps, joins, multiple strokes
- Effects: drop shadow, inner shadow, layer blur, background blur, noise, texture, glass (2025-26)
- Layer opacity and blend modes
- Shaders (Config 2026): GPU shader fills/effects
- Image adjustments: exposure, contrast, saturation, temperature, tint, highlights, shadows

### 1.5 Layout
- Auto layout: horizontal, vertical, wrap, grid (2025), gap, padding, alignment,
  hug/fill/fixed sizing, min/max width/height, absolute position inside auto layout,
  canvas stacking order, baseline alignment, negative gap
- Layout grids: columns, rows, grid (on frames)
- Responsive resizing, breakpoints (Sites)

### 1.6 Text and typography
- Font family, weight, size, line height, letter spacing, paragraph spacing, indentation
- Alignment (horizontal/vertical), auto width / auto height / fixed / truncate with max lines
- Decoration, case, lists (bulleted/numbered), hyperlinks
- OpenType features, variable fonts, local fonts, Google Fonts
- Rich text with mixed styles in one layer

### 1.7 Components and design systems
- Components, instances, overrides, detach instance, reset overrides
- Variants and component sets, component properties (boolean, text, instance swap, variant)
- Slots (2025)
- Nested instances, "go to main component", instance swap
- Styles: color, text, effect, grid styles
- Variables: color, number, string, boolean; collections; modes (light/dark, brands);
  aliasing; scoping; variables bound to any property; expressions
- Libraries: publish, subscribe, update notifications, library analytics
- Assets panel with search

### 1.8 Prototyping
- Connections (noodles) between frames, flows and starting points
- Triggers: on click, on drag, while hovering, while pressing, key/gamepad, mouse enter/leave,
  after delay
- Actions: navigate to, change to (variant), open overlay, swap overlay, close overlay,
  back, scroll to, open link, set variable, conditional (if/else), multiple actions
- Animations: instant, dissolve, smart animate, move in/out, push, slide; easing curves, springs
- Overflow scrolling (horizontal/vertical/both), fixed position on scroll, sticky
- Interactive components (variant-to-variant interactions)
- Variables in prototypes, math expressions, conditional logic
- Video playback in prototypes
- Presentation/preview mode, device frames, prototype sharing, mobile app mirror

### 1.9 Motion (Config 2026, beta)
- Timeline with keyframes and presets on canvas layers
- Export to CSS, JSON, React, MP4, WebM, animated SVG, GIF

### 1.10 Export and import
- Export per layer/frame: PNG, JPG, SVG, PDF, WEBP; scales (0.5x-4x), suffixes
- Batch export, slices
- Import: images, SVG, PDF, Sketch files, .fig files

### 1.11 Collaboration
- Real-time multiplayer editing, live cursors, selection colors, follow user / spotlight
- Cursor chat, audio (calls), emoji reactions
- Comments: pinned on canvas, threads, mentions, resolve, reactions
- Sharing: link permissions (view/edit/dev), invite by email, teams, projects
- Version history: autosave, named versions, restore, compare
- Branching and merging, review requests
- Observation mode

### 1.12 Plugins, widgets, AI
- Plugin API (run JS against the document), plugin community, widgets on canvas
- Generative plugins built from prompts (Config 2026), custom AI skills
- Figma AI / Figma agent: generate designs, rename layers, replace content, make prototypes,
  remove image background, upscale, generate images, search by image, translate text
- Code Layers (Config 2026): executable code blocks on the canvas

---

## 2. Dev Mode (developer handoff)
- Inspect panel: spacing, measurements, colors, typography, effects
- Code snippets: CSS, iOS (SwiftUI/UIKit), Android (Compose/XML), Tailwind
- Variables/tokens shown with their names
- Ready-for-dev status, annotations, measurements, compare changes
- Asset export with one click
- Code Connect: map components to real codebase components
- VS Code extension, MCP server for AI coding agents

## 3. FigJam (whiteboard)
- Sticky notes, shapes with text, connectors, sections, stamps, emoji
- Marker/highlighter, tables, timers, voting, music, templates
- Diagram generation, FigJam AI / agent

## 4. Figma Slides
- Slide decks with grid view, templates, presenter notes, live polls/alignment scales
- Presenting with multiplayer, export to PDF/PPTX

## 5. Figma Sites (2025)
- Build and publish responsive websites from designs, breakpoints, CMS, interactions,
  custom domains

## 6. Figma Make (2025)
- Prompt-to-app: AI generates working code prototypes from a prompt or a design

## 7. Figma Buzz (2025)
- Brand-consistent marketing assets at scale, templates, bulk create from spreadsheets

## 8. Figma Weave (2026)
- AI media workflows (node-based image/video generation pipelines)

## 9. Platform
- Web app + desktop apps (Windows/macOS), mobile viewer app
- Accounts, teams, organizations, billing, SSO, admin, file browser with drafts/projects
- Offline support (desktop, limited), font helper for local fonts
- REST API, webhooks, embed

---

## Reality check

Figma is built by over a thousand engineers across more than ten years, and it runs on a custom
C++/WebAssembly rendering engine. A single build cannot match all of it at once. The sensible
path is to build the core editor (sections 1.1 to 1.10) to a high standard first, then add
collaboration, Dev Mode, prototyping, and the other products in phases.

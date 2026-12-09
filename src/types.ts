// PageForge document model. A document is a flat map of nodes; PAGE nodes are roots.

export type NodeType =
  | 'PAGE'
  | 'FRAME'
  | 'SECTION'
  | 'GROUP'
  | 'COMPONENT'
  | 'INSTANCE'
  | 'RECTANGLE'
  | 'ELLIPSE'
  | 'POLYGON'
  | 'STAR'
  | 'LINE'
  | 'TEXT'
  | 'VECTOR'
  | 'BOOLEAN'
  | 'SVG';

export type PaintType =
  | 'SOLID'
  | 'GRADIENT_LINEAR'
  | 'GRADIENT_RADIAL'
  | 'GRADIENT_ANGULAR'
  | 'GRADIENT_DIAMOND'
  | 'IMAGE';

export interface ColorStop {
  pos: number; // 0..1
  color: string; // #rrggbb
  opacity: number; // 0..1
}

export interface ImageFilters {
  exposure: number; // -100..100
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  highlights: number;
  shadows: number;
}

export interface Paint {
  id: string;
  type: PaintType;
  visible: boolean;
  opacity: number; // 0..1
  blendMode?: BlendMode;
  color?: string; // SOLID
  stops?: ColorStop[]; // gradients
  angle?: number; // gradient angle in degrees (linear/angular)
  imageId?: string; // IMAGE
  scaleMode?: 'FILL' | 'FIT' | 'TILE' | 'STRETCH';
  tileScale?: number; // percent for TILE
  filters?: ImageFilters;
}

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export type EffectType = 'DROP_SHADOW' | 'INNER_SHADOW' | 'LAYER_BLUR' | 'BACKGROUND_BLUR';

export interface Effect {
  id: string;
  type: EffectType;
  visible: boolean;
  color: string;
  opacity: number;
  x: number;
  y: number;
  blur: number;
  spread: number;
}

export interface LayoutGrid {
  id: string;
  type: 'COLUMNS' | 'ROWS' | 'GRID';
  visible: boolean;
  count: number;
  gutter: number;
  margin: number;
  size: number; // GRID cell size, or fixed column width when align != STRETCH
  align: 'STRETCH' | 'CENTER' | 'MIN' | 'MAX';
  color: string;
  opacity: number;
}

export type LayoutMode = 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID';

export interface AutoLayout {
  mode: LayoutMode;
  gap: number;
  rowGap: number; // wrap / grid cross gap
  wrap: boolean;
  padding: [number, number, number, number]; // top right bottom left
  alignMain: 'start' | 'center' | 'end' | 'space-between';
  alignCross: 'start' | 'center' | 'end' | 'stretch' | 'baseline';
  gridCols: number;
  gridRows: number;
  reverseZ: boolean; // first child on top
  autoGap?: boolean;
}

export type Sizing = 'FIXED' | 'HUG' | 'FILL';
export type HConstraint = 'LEFT' | 'RIGHT' | 'LEFT_RIGHT' | 'CENTER' | 'SCALE';
export type VConstraint = 'TOP' | 'BOTTOM' | 'TOP_BOTTOM' | 'CENTER' | 'SCALE';

export interface TextData {
  characters: string;
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  fontSize: number;
  lineHeight: { value: number; unit: 'AUTO' | 'PX' | 'PERCENT' };
  letterSpacing: { value: number; unit: 'PX' | 'PERCENT' };
  paragraphSpacing: number;
  align: 'left' | 'center' | 'right' | 'justify';
  valign: 'top' | 'middle' | 'bottom';
  decoration: 'none' | 'underline' | 'line-through';
  textCase: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  autoResize: 'WIDTH' | 'HEIGHT' | 'NONE' | 'TRUNCATE';
  maxLines: number;
  listType: 'none' | 'bullet' | 'number';
}

export interface VPoint {
  x: number;
  y: number;
  // bezier handles, absolute in node-local space
  in?: { x: number; y: number };
  out?: { x: number; y: number };
}

export interface VPath {
  closed: boolean;
  points: VPoint[];
}

export type TriggerType =
  | 'ON_CLICK'
  | 'ON_HOVER'
  | 'ON_PRESS'
  | 'MOUSE_ENTER'
  | 'MOUSE_LEAVE'
  | 'AFTER_TIMEOUT'
  | 'ON_KEY';

export type ActionType =
  | 'NAVIGATE'
  | 'CHANGE_TO'
  | 'OPEN_OVERLAY'
  | 'SWAP_OVERLAY'
  | 'CLOSE_OVERLAY'
  | 'BACK'
  | 'SCROLL_TO'
  | 'URL'
  | 'SET_VARIABLE';

export type TransitionType =
  | 'INSTANT'
  | 'DISSOLVE'
  | 'SMART_ANIMATE'
  | 'MOVE_IN'
  | 'MOVE_OUT'
  | 'PUSH'
  | 'SLIDE_IN'
  | 'SLIDE_OUT';

export interface Transition {
  type: TransitionType;
  direction: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';
  duration: number; // ms
  easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'spring';
}

export interface Reaction {
  id: string;
  trigger: TriggerType;
  delay: number; // ms, for AFTER_TIMEOUT
  key?: string; // for ON_KEY
  action: ActionType;
  destinationId?: string; // frame / variant component / scroll target
  url?: string;
  newTab?: boolean;
  overlayPosition?: 'CENTER' | 'TOP' | 'BOTTOM' | 'LEFT' | 'RIGHT';
  overlayCloseOnOutside?: boolean;
  overlayBackground?: string; // rgba css
  variableId?: string;
  variableValue?: string | number | boolean;
  transition: Transition;
}

export interface ExportSetting {
  id: string;
  format: 'PNG' | 'JPG' | 'SVG' | 'PDF' | 'WEBP';
  scale: number;
  suffix: string;
}

export interface ComponentProp {
  id: string;
  name: string;
  type: 'BOOLEAN' | 'TEXT';
  defaultValue: string | boolean;
}

export interface SceneNode {
  id: string;
  type: NodeType;
  name: string;
  parentId: string | null;
  children: string[];

  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  flipX?: boolean;
  flipY?: boolean;

  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;

  fills: Paint[];
  strokes: Paint[];
  strokeWeight: number;
  strokeAlign: 'INSIDE' | 'CENTER' | 'OUTSIDE';
  strokeStyle: 'solid' | 'dashed' | 'dotted';
  strokeSides?: [number, number, number, number] | null; // top right bottom left
  strokeCap?: 'NONE' | 'ROUND' | 'SQUARE' | 'ARROW' | 'TRIANGLE' | 'CIRCLE';
  strokeCapStart?: 'NONE' | 'ROUND' | 'SQUARE' | 'ARROW' | 'TRIANGLE' | 'CIRCLE';
  strokeJoin?: 'miter' | 'round' | 'bevel';
  effects: Effect[];

  radius: number;
  radii?: [number, number, number, number] | null; // tl tr br bl

  constraints: { h: HConstraint; v: VConstraint };

  // frame-like containers
  layout?: AutoLayout;
  clip?: boolean;
  layoutGrids?: LayoutGrid[];
  overflow?: 'NONE' | 'VERTICAL' | 'HORIZONTAL' | 'BOTH';
  fixedOnScroll?: boolean;

  // as a child of an auto layout parent
  sizingH: Sizing;
  sizingV: Sizing;
  minW?: number | null;
  maxW?: number | null;
  minH?: number | null;
  maxH?: number | null;
  absolute?: boolean;

  text?: TextData;

  // shapes
  pointCount?: number; // polygon / star
  innerRadius?: number; // star 0..1
  arc?: { start: number; sweep: number; inner: number } | null; // ellipse arc (degrees, 0..1)
  vector?: { paths: VPath[]; windingRule?: 'nonzero' | 'evenodd' };
  svg?: string; // raw svg markup for imported SVG
  booleanOp?: 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'EXCLUDE';
  isMask?: boolean;

  // components
  componentId?: string; // INSTANCE: main component id
  componentNodeId?: string; // descendant of instance: matching node in main component
  overrides?: string[]; // keys overridden on an instance descendant
  componentProps?: ComponentProp[]; // COMPONENT
  propRefs?: { visible?: string; characters?: string }; // nodes inside a component
  propValues?: Record<string, string | boolean>; // INSTANCE
  description?: string;
  variantSet?: boolean; // FRAME holding variant COMPONENTs

  // variables and styles
  bindings?: Record<string, string>; // property key -> variable id
  modes?: Record<string, string>; // collection id -> mode id
  styleRefs?: { fill?: string; stroke?: string; text?: string; effect?: string; grid?: string };

  // prototype
  reactions?: Reaction[];

  // export & web
  exportSettings: ExportSetting[];
  htmlTag?: string;
  htmlClass?: string;
  link?: string;
  altText?: string;

  // page only
  guides?: { axis: 'x' | 'y'; pos: number; id: string }[];
  flowStartId?: string | null;
}

export type VariableType = 'COLOR' | 'NUMBER' | 'STRING' | 'BOOLEAN';

export interface VariableCollection {
  id: string;
  name: string;
  modes: { id: string; name: string }[];
}

export interface Variable {
  id: string;
  name: string; // may contain "/" groups
  collectionId: string;
  type: VariableType;
  values: Record<string, string | number | boolean | { alias: string }>; // modeId -> value
}

export type StyleType = 'FILL' | 'TEXT' | 'EFFECT' | 'GRID';

export interface DocStyle {
  id: string;
  name: string;
  type: StyleType;
  description?: string;
  fills?: Paint[];
  text?: Partial<TextData>;
  effects?: Effect[];
  grids?: LayoutGrid[];
}

export interface CommentReply {
  id: string;
  author: string;
  text: string;
  at: number;
}

export interface DocComment {
  id: string;
  pageId: string;
  x: number;
  y: number;
  nodeId?: string | null;
  author: string;
  text: string;
  at: number;
  resolved: boolean;
  replies: CommentReply[];
}

export interface DocData {
  version: 1;
  id: string;
  name: string;
  pageIds: string[];
  nodes: Record<string, SceneNode>;
  images: Record<string, string>; // id -> data URL
  styles: DocStyle[];
  collections: VariableCollection[];
  variables: Variable[];
  comments: DocComment[];
  createdAt: number;
  updatedAt: number;
}

export type Tool =
  | 'MOVE'
  | 'SCALE'
  | 'FRAME'
  | 'SECTION'
  | 'SLICE'
  | 'RECTANGLE'
  | 'LINE'
  | 'ARROW'
  | 'ELLIPSE'
  | 'POLYGON'
  | 'STAR'
  | 'PEN'
  | 'PENCIL'
  | 'TEXT'
  | 'HAND'
  | 'COMMENT';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

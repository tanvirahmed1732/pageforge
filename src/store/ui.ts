import { create } from 'zustand';
import type { Rect } from '../types';

export interface SnapLine {
  axis: 'x' | 'y';
  pos: number; // canvas coord
  from: number;
  to: number;
}

export interface Measure {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
}

export interface UIState {
  marquee: Rect | null;
  snapLines: SnapLine[];
  dropIndicator: { x1: number; y1: number; x2: number; y2: number } | null;
  dropTarget: string | null;
  penPoints: { x: number; y: number; in?: { x: number; y: number }; out?: { x: number; y: number } }[];
  penCursor: { x: number; y: number } | null;
  pencil: { x: number; y: number }[];
  measures: Measure[];
  altDown: boolean;
  spaceDown: boolean;
  cursor: string | null;
  protoDrag: { fromId: string; x: number; y: number; targetId: string | null } | null;
  renamingFrame: string | null;
  draggingGuide: { axis: 'x' | 'y'; pos: number; id?: string } | null;
  composer: { x: number; y: number } | null;
}

export const useUI = create<UIState>(() => ({
  marquee: null,
  snapLines: [],
  dropIndicator: null,
  dropTarget: null,
  penPoints: [],
  penCursor: null,
  pencil: [],
  measures: [],
  altDown: false,
  spaceDown: false,
  cursor: null,
  protoDrag: null,
  renamingFrame: null,
  draggingGuide: null,
  composer: null,
}));

export const ui = () => useUI.getState();
export const setUI = (p: Partial<UIState>) => useUI.setState(p);

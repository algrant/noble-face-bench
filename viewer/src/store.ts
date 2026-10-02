// App state. Settings the user would expect to survive a reload (sheet, filters,
// per-piece designs, last polyhedron and step) persist to localStorage.
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { PieceConfig, Poly, Sheet } from './types';
import { decodeLink, type LinkState } from './urlState';

export type Stage = 0 | 1 | 2 | 3 | 4;
export type SolidShow = 'all' | 'touch' | 'hit';

export interface Filter { q: string; onlyX: boolean; xmin: string; xmax: string; sortX: boolean }

interface State {
  data: Poly[];
  name: string;
  design: number;
  stage: Stage;
  hover: number;
  pin: number;
  sheet: Sheet;
  filter: Filter;
  /** keyed by `${polyhedron}.${design name}` */
  configs: Record<string, PieceConfig>;
  solid: { on: boolean; show: SolidShow; xray: boolean };

  setData(data: Poly[]): void;
  /** apply a link: polyhedron, design, step, sheet, view and the piece design */
  applyLink(link: LinkState): void;
  select(name: string): void;
  setDesign(i: number): void;
  setStage(s: Stage): void;
  setHover(i: number): void;
  setPin(i: number): void;
  setSheet(s: Partial<Sheet>): void;
  setFilter(f: Partial<Filter>): void;
  setConfig(key: string, cfg: PieceConfig): void;
  setSolid(s: Partial<State['solid']>): void;
}

// storage can be missing or throw (private windows, blocked site data): carry on without it
const safeStorage: StateStorage = {
  getItem: k => { try { return localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { try { localStorage.setItem(k, v); } catch { /* not persisted */ } },
  removeItem: k => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

/** Default design: the largest group without slot clashes. */
export const defaultDesign = (p: Poly) => Math.max(0, p.designs.findIndex(D => !D.clashes));

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      data: [],
      name: 'sC-5.1',
      design: 0,
      stage: 0,
      hover: -1,
      pin: -1,
      sheet: { diam: 200, thick: 3, exact: 'middle' },
      filter: { q: '', onlyX: false, xmin: '', xmax: '', sortX: false },
      configs: {},
      solid: { on: false, show: 'all', xray: false },

      setData: data => {
        const name = data.some(p => p.name === get().name) ? get().name : data[0]?.name;
        const p = data.find(q => q.name === name);
        set({ data, name, design: p ? defaultDesign(p) : 0 });
        get().applyLink(decodeLink(location.hash));
      },
      applyLink: link => {
        const p = get().data.find(q => q.name === link.name);
        if (!p) return;
        const di = link.design ? p.designs.findIndex(D => D.name === link.design) : -1;
        const design = di >= 0 ? di : defaultDesign(p);
        const patch: Partial<State> = { name: p.name, design, hover: -1, pin: -1 };
        if (link.stage !== undefined) patch.stage = link.stage;
        if (link.sheet) patch.sheet = { ...get().sheet, ...link.sheet };
        patch.solid = link.solid ?? { ...get().solid, on: false };
        const key = `${p.name}.${p.designs[design].name}`;
        if (link.cfg) patch.configs = { ...get().configs, [key]: link.cfg };
        else if (link.full) { const { [key]: _, ...rest } = get().configs; patch.configs = rest; }
        set(patch);
      },
      select: name => {
        const p = get().data.find(q => q.name === name);
        if (!p) return;
        set({ name, design: defaultDesign(p), hover: -1, pin: -1 });
      },
      setDesign: design => set({ design, hover: -1, pin: -1 }),
      setStage: stage => set({ stage }),
      setHover: hover => set({ hover }),
      setPin: pin => set({ pin }),
      setSheet: s => set({ sheet: { ...get().sheet, ...s } }),
      setFilter: f => set({ filter: { ...get().filter, ...f } }),
      setConfig: (key, cfg) => set({ configs: { ...get().configs, [key]: cfg } }),
      setSolid: s => set({ solid: { ...get().solid, ...s } }),
    }),
    {
      name: 'nfb',
      version: 2,
      storage: createJSONStorage(() => safeStorage),
      partialize: s => ({ name: s.name, stage: s.stage, sheet: s.sheet, filter: s.filter, configs: s.configs }),
    },
  ),
);

export const usePoly = () => useStore(s => s.data.find(p => p.name === s.name));

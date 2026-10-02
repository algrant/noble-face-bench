// Theme colours for canvas and WebGL drawing, read from the CSS tokens and
// re-read when the theme changes.
import { useEffect, useState } from 'react';

const KEYS = ['bg', 'panel', 'sheet', 'sheet-edge', 'grid', 'grid-major', 'fg', 'muted', 'line', 'cut', 'score', 'rim', 'trace', 'accent', 'accent-2'] as const;
export type Colors = Record<(typeof KEYS)[number], string>;

const read = (): Colors => {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(KEYS.map(k => [k, cs.getPropertyValue('--' + k).trim()])) as Colors;
};

export function useColors(): Colors {
  const [colors, setColors] = useState(read);
  useEffect(() => {
    const update = () => setColors(read());
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', update);
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { mq.removeEventListener('change', update); mo.disconnect(); };
  }, []);
  return colors;
}

export const kindColor = (C: Colors, kind: string) => (kind === 'cross' ? C.cut : kind === 'edge' ? C.score : C.rim);

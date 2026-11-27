import React, { useEffect, useRef } from 'react';
import { Box, type BoxProps, type DOMElement } from 'ink';
import { mouse } from './mouse-stdin.js';

/**
 * Mouse click targets.
 *
 * The app renders in the alternate screen starting at row 0, so an element's
 * position in the Ink layout equals its position on screen. On each click the
 * registered targets are hit-tested; the one with the highest `layer` wins
 * (e.g. a row inside a panel beats the panel itself).
 */

interface Target {
  ref: React.RefObject<DOMElement>;
  handler: React.MutableRefObject<() => void>;
  layer: number;
}

const targets = new Set<Target>();

/** Absolute position of an element within the rendered frame (sum of yoga offsets). */
export function absoluteRect(el: DOMElement | null) {
  if (!el?.yogaNode) return null;
  const width = el.yogaNode.getComputedWidth();
  const height = el.yogaNode.getComputedHeight();
  let x = 0, y = 0;
  for (let n: DOMElement | undefined = el; n?.yogaNode; n = n.parentNode as DOMElement | undefined) {
    x += n.yogaNode.getComputedLeft();
    y += n.yogaNode.getComputedTop();
  }
  return { x, y, width, height };
}

mouse.on('click', (x: number, y: number) => {
  let best: Target | null = null;
  for (const t of targets) {
    const r = absoluteRect(t.ref.current);
    if (!r || x < r.x || x >= r.x + r.width || y < r.y || y >= r.y + r.height) continue;
    if (!best || t.layer > best.layer) best = t;
  }
  best?.handler.current();
});

/** A Box that calls `onClick` when left-clicked. */
export function Clickable({ onClick, layer = 1, ...props }: BoxProps & { onClick: () => void; layer?: number; children?: React.ReactNode }) {
  const ref = useRef<DOMElement>(null);
  const handler = useRef(onClick);
  handler.current = onClick;
  useEffect(() => {
    const t: Target = { ref, handler, layer };
    targets.add(t);
    return () => { targets.delete(t); };
  }, [layer]);
  return <Box ref={ref} {...props} />;
}

import { useEffect, useRef } from 'react';
import { mouse } from '../mouse-stdin.js';

type ScrollCallback = (direction: 'up' | 'down') => void;

/**
 * Enables terminal mouse reporting and calls `onScroll` on wheel/trackpad scroll.
 *
 * Uses button-event tracking (\x1b[?1000h, no motion reports) with SGR extended
 * coordinates (\x1b[?1006h). Parsing happens in mouse-stdin.ts, which also strips
 * the sequences from Ink's input. Restores normal mode on unmount.
 */
export function useMouseScroll(callback: ScrollCallback) {
  // Always call the latest callback (the listener below is registered once).
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    process.stdout.write('\x1b[?1000h\x1b[?1006h');
    const onScroll = (direction: 'up' | 'down') => callbackRef.current(direction);
    mouse.on('scroll', onScroll);

    return () => {
      process.stdout.write('\x1b[?1000l\x1b[?1006l');
      mouse.off('scroll', onScroll);
    };
  }, []);
}

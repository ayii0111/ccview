import { PassThrough } from 'stream';
import { EventEmitter } from 'events';
/**
 * Splits terminal mouse reports out of stdin.
 *
 * Ink reads from the returned `stdin` stream, which never contains mouse escape
 * sequences (otherwise they leak into TextInput as text, e.g. "[<35;42;14M").
 * Wheel events are emitted on `mouse` as 'scroll' with 'up' | 'down';
 * left clicks as 'click' with 0-based (x, y) screen coordinates.
 */
export const mouse = new EventEmitter();

// SGR: ESC [ < btn ; col ; row (M|m)   X10: ESC [ M + 3 raw bytes
const MOUSE_SEQ = /\x1b\[<(\d+);(\d+);(\d+)([Mm])|\x1b\[M([\s\S])[\s\S]{2}/g;
// An incomplete SGR mouse sequence at the end of a chunk (finished in the next chunk)
const PARTIAL_TAIL = /\x1b\[<[\d;]*$/;

function emitButton(btn: number) {
  if (btn === 64) mouse.emit('scroll', 'up');
  if (btn === 65) mouse.emit('scroll', 'down');
}

export function createFilteredStdin(source: NodeJS.ReadStream = process.stdin): NodeJS.ReadStream {
  const out = new PassThrough() as unknown as NodeJS.ReadStream & PassThrough;
  let pending = '';

  // Ink checks/uses these TTY APIs on its stdin
  Object.assign(out, {
    isTTY: source.isTTY,
    setRawMode: (mode: boolean) => { source.setRawMode?.(mode); return out; },
    ref: () => { source.ref(); return out; },
    unref: () => { source.unref(); return out; },
  });

  source.on('data', (chunk: Buffer | string) => {
    let str = pending + (typeof chunk === 'string' ? chunk : chunk.toString('utf8'));    pending = '';

    const tail = str.match(PARTIAL_TAIL);
    if (tail) {
      pending = tail[0];
      str = str.slice(0, tail.index);
    }

    const cleaned = str.replace(MOUSE_SEQ, (_m, sgrBtn?: string, col?: string, row?: string, kind?: string, x10Byte?: string) => {
      if (sgrBtn !== undefined) {
        const btn = parseInt(sgrBtn, 10);
        emitButton(btn);
        // Left-button press: 0-based screen coordinates
        if (btn === 0 && kind === 'M') mouse.emit('click', parseInt(col!, 10) - 1, parseInt(row!, 10) - 1);
      }
      else if (x10Byte !== undefined) emitButton(x10Byte.charCodeAt(0) - 32);
      return '';
    });

    if (cleaned) out.write(cleaned);
  });

  return out;
}

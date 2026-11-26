/**
 * Reduces flicker of Ink's re-renders.
 *
 * Ink's log-update writes `eraseLines(n) + output`: it blanks every previous line
 * first, then redraws. When a large frame is split across several pty reads, the
 * terminal can paint the blanked state in between — a visible flash.
 *
 * This rewrites such frames to: cursor up to the frame's first line, then for each
 * line clear-and-write in place, then clear anything left below. No intermediate
 * blank screen. Each frame is also wrapped in synchronized output (DEC mode 2026),
 * which supporting terminals paint atomically and others ignore.
 */

// eraseLines(n) from ansi-escapes: ("\x1b[2K\x1b[1A" × (n-1)) + "\x1b[2K" + "\x1b[G"
const ERASE_LINES = /^((?:\x1b\[2K\x1b\[1A)*)\x1b\[2K\x1b\[G/;
const SYNC_START = '\x1b[?2026h';
const SYNC_END = '\x1b[?2026l';

function rewriteFrame(str: string): string | null {
  const m = str.match(ERASE_LINES);
  if (!m) return null;
  const up = m[1].length / '\x1b[2K\x1b[1A'.length;
  const body = str.slice(m[0].length);
  // log-update output always ends with '\n', so after writing the cursor sits at
  // column 0 of the next line and "erase below" can't clip the last character.
  const lines = body.split('\n');
  const last = lines.pop() ?? '';
  const redrawn = lines.map(line => '\x1b[2K' + line).join('\n') + '\n' + last;
  return (up > 0 ? `\x1b[${up}A` : '') + '\r' + redrawn + '\x1b[J';
}

export function installFlickerFreeStdout(stream: NodeJS.WriteStream = process.stdout) {
  const originalWrite = stream.write.bind(stream) as (...args: unknown[]) => boolean;

  stream.write = ((chunk: unknown, ...rest: unknown[]) => {
    if (typeof chunk === 'string') {
      const frame = rewriteFrame(chunk);
      if (frame !== null) return originalWrite(SYNC_START + frame + SYNC_END, ...rest);
    }
    return originalWrite(chunk, ...rest);
  }) as typeof stream.write;
}

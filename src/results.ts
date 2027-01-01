import { LogRecord } from './logReader';

const MAX_CHARS_PER_LINE = 256 * 1024;

export interface LineOutput {
  text: string;
  /** Printed lines trimmed from the front once `text` hit the size cap. */
  dropped: number;
}

/** Accumulated output per source file and 1-based line. */
export class Results {
  private byFile = new Map<string, Map<number, LineOutput>>();

  add(records: LogRecord[], resolve: (file: string) => string): void {
    for (const r of records) {
      const file = resolve(r.file);
      let lines = this.byFile.get(file);
      if (!lines) {
        lines = new Map();
        this.byFile.set(file, lines);
      }
      const prev = lines.get(r.line) ?? { text: '', dropped: 0 };
      let text = prev.text + r.text;
      let dropped = prev.dropped;
      // Cutting is slow, so it happens once in a while and not for every print.
      if (text.length > 2 * MAX_CHARS_PER_LINE) {
        // Trim whole printed lines so iteration numbers in the hover stay right.
        const cut = text.indexOf('\n', text.length - MAX_CHARS_PER_LINE);
        if (cut >= 0) {
          dropped += (text.slice(0, cut + 1).match(/\n/g) ?? []).length;
          text = text.slice(cut + 1);
        }
      }
      lines.set(r.line, { text, dropped });
    }
  }

  lines(file: string): Map<number, LineOutput> | undefined {
    return this.byFile.get(file);
  }

  /**
   * Moves results so they stay beside their code after an edit. Changes use
   * 0-based positions from the document before the edit, like VS Code's.
   */
  shift(file: string, changes: readonly TextChange[]): void {
    const lines = this.byFile.get(file);
    if (!lines) {
      return;
    }
    // Bottom-up, so each change's positions are still valid when it is applied.
    const ordered = [...changes].sort((a, b) => b.startLine - a.startLine || b.startChar - a.startChar);
    let current = lines;
    for (const c of ordered) {
      const start = c.startLine + 1;
      const end = c.endLine + 1;
      const delta = (c.text.match(/\n/g)?.length ?? 0) - (end - start);
      const next = new Map<number, LineOutput>();
      for (const [line, text] of current) {
        if (line < start) {
          next.set(line, text);
        } else if (line > end || (line === end && c.endChar === 0)) {
          // Everything on this line sits after the edit (Enter at column 0,
          // deleting the lines above it), so it moves with the edit.
          next.set(line + delta, text);
        } else if (line === start && (c.startChar > 0 || start === end)) {
          // Edit begins mid-line (Enter at the end or in the middle): stays put.
          next.set(line, text);
        }
        // Otherwise the line was deleted; drop its output.
      }
      current = next;
    }
    this.byFile.set(file, current);
  }

  delete(file: string): boolean {
    return this.byFile.delete(file);
  }

  clear(): void {
    this.byFile.clear();
  }
}

export interface TextChange {
  startLine: number;
  startChar: number;
  endLine: number;
  endChar: number;
  text: string;
}

export interface Summary {
  last: string;
  /** Total printed lines, including any trimmed from the front. */
  count: number;
  /** Printed lines still held, oldest first. */
  all: string[];
  dropped: number;
}

/** Splits a line's raw output into printed lines; `last` is what shows inline. */
export function summarize({ text, dropped }: LineOutput): Summary {
  const all = text.replace(/\r/g, '').split('\n');
  if (all.length > 1 && all[all.length - 1] === '') {
    all.pop();
  }
  return { last: all[all.length - 1] ?? '', count: all.length + dropped, all, dropped };
}

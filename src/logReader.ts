import * as fs from 'fs';

export interface LogRecord {
  /** Absolute path, path relative to the plan's baseDir, or "-" for the run file. */
  file: string;
  line: number;
  text: string;
}

/** The most read at once, so that a program that prints without end cannot hold up the editor. */
const MOST = 1 << 20;

const HEADER = /^IL (\d+) (\d+) (.*)$/;

/**
 * Incrementally parses the log written by the runtime hooks. Each record is a
 * header line `IL <line> <byte-len> <file>` followed by exactly byte-len bytes.
 * Safe to call while the program is still writing; partial records wait.
 */
export class LogReader {
  private offset = 0;
  private pending = Buffer.alloc(0);

  constructor(private readonly logPath: string) {}

  /** Bytes the program has recorded, as last seen. */
  size = 0;

  /** There was more than one read takes. */
  get behind(): boolean {
    return this.offset < this.size;
  }

  read(): LogRecord[] {
    let fd: number;
    try {
      fd = fs.openSync(this.logPath, 'r');
    } catch {
      return [];
    }
    try {
      this.size = fs.fstatSync(fd).size;
      if (this.behind) {
        const chunk = Buffer.allocUnsafe(Math.min(this.size - this.offset, MOST));
        const got = fs.readSync(fd, chunk, 0, chunk.length, this.offset);
        this.offset += got;
        this.pending = Buffer.concat([this.pending, chunk.subarray(0, got)]);
      }
    } finally {
      fs.closeSync(fd);
    }

    const records: LogRecord[] = [];
    let at = 0;
    for (;;) {
      const nl = this.pending.indexOf(0x0a, at);
      if (nl < 0) {
        break;
      }
      const m = HEADER.exec(this.pending.toString('utf8', at, nl));
      if (!m) {
        at = nl + 1;
        continue;
      }
      const end = nl + 1 + Number(m[2]);
      if (this.pending.length < end) {
        break;
      }
      records.push({ file: m[3], line: Number(m[1]), text: this.pending.toString('utf8', nl + 1, end) });
      at = end;
    }
    this.pending = this.pending.subarray(at);
    return records;
  }
}

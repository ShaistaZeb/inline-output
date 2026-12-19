import * as fs from 'fs';

export interface LogRecord {
  /** Absolute path, path relative to the plan's baseDir, or "-" for the run file. */
  file: string;
  line: number;
  text: string;
}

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

  read(): LogRecord[] {
    let fd: number;
    try {
      fd = fs.openSync(this.logPath, 'r');
    } catch {
      return [];
    }
    try {
      const size = fs.fstatSync(fd).size;
      if (size > this.offset) {
        const chunk = Buffer.alloc(size - this.offset);
        fs.readSync(fd, chunk, 0, chunk.length, this.offset);
        this.offset = size;
        this.pending = Buffer.concat([this.pending, chunk]);
      }
    } finally {
      fs.closeSync(fd);
    }

    const records: LogRecord[] = [];
    for (;;) {
      const nl = this.pending.indexOf(0x0a);
      if (nl < 0) {
        break;
      }
      const m = HEADER.exec(this.pending.toString('utf8', 0, nl));
      if (!m) {
        this.pending = this.pending.subarray(nl + 1);
        continue;
      }
      const end = nl + 1 + Number(m[2]);
      if (this.pending.length < end) {
        break;
      }
      records.push({ file: m[3], line: Number(m[1]), text: this.pending.toString('utf8', nl + 1, end) });
      this.pending = this.pending.subarray(end);
    }
    return records;
  }
}

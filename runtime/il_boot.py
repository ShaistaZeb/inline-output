"""Inline Output bootstrap: runs a script with sys.stdout wrapped so every
write is also recorded against the user source line that produced it.

Usage: python il_boot.py script.py [args...]
Record format (see src/logReader.ts): b"IL <line> <byte-len> <file>\\n" + bytes
"""
import atexit
import os
import runpy
import sys
import threading
import time

_LOG_PATH = os.environ.get("INLINE_OUTPUT_LOG")
_BASE = os.path.abspath(os.environ.get("INLINE_OUTPUT_BASE", "."))
_SELF = os.path.abspath(__file__)
_SCRIPT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else None
_log = open(_LOG_PATH, "ab") if _LOG_PATH else None
_is_user = {}
_lock = threading.RLock()
# What each thread has printed of a line that is not finished: [file, line number, text, since when].
# print writes its words one by one. Recording each at once would let threads mix them up.
_open = {}


def _record(thread):
    name, line, data, _ = _open.pop(thread)
    _log.write(b"IL %d %d %s\n%s" % (line, len(data), name, data))


def _finish():
    with _lock:
        for thread in list(_open):
            _record(thread)
        _log.flush()


if _log is not None:
    atexit.register(_finish)
    if hasattr(os, "register_at_fork"):
        os.register_at_fork(before=_finish)  # or both would write it


def _user_file(name):
    hit = _is_user.get(name)
    if hit is None:
        full = os.path.abspath(name)
        hit = full == _SCRIPT or (
            full != _SELF
            and full.startswith(_BASE + os.sep)
            and "site-packages" not in full
        )
        _is_user[name] = hit
    return hit


class _Tee:
    def __init__(self, inner):
        self._inner = inner

    def write(self, s):
        n = self._inner.write(s)
        if s.endswith("\n"):
            self._inner.flush()
        if _log is not None and s:
            frame = sys._getframe(1)
            while frame is not None and not _user_file(frame.f_code.co_filename):
                frame = frame.f_back
            if frame is not None:
                data = s.encode("utf-8", "replace")
                name = os.path.abspath(frame.f_code.co_filename).encode("utf-8")
                me = threading.get_ident()
                with _lock:
                    part = _open.get(me)
                    if part and part[:2] != [name, frame.f_lineno]:
                        _record(me)
                        part = None
                    if part:
                        part[2] += data
                    else:
                        part = _open[me] = [name, frame.f_lineno, data, time.monotonic()]
                    if s.endswith("\n") or time.monotonic() - part[3] > 0.1:
                        _record(me)
                        _log.flush()
        return n

    def flush(self):
        self._inner.flush()
        if _log is not None:
            _finish()

    def __getattr__(self, name):
        return getattr(self._inner, name)


def _main():
    script = _SCRIPT
    sys.argv = sys.argv[1:]
    # The script may be a temp copy; imports should still see its real folder.
    sys.path[0] = os.environ.get("INLINE_OUTPUT_SRCDIR") or os.path.dirname(script)
    sys.stdout = _Tee(sys.stdout)
    runpy.run_path(script, run_name="__main__")


_main()

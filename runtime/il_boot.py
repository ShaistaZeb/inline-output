"""Inline Output bootstrap: runs a script with sys.stdout wrapped so every
write is also recorded against the user source line that produced it.

Usage: python il_boot.py script.py [args...]
Record format (see src/logReader.ts): b"IL <line> <byte-len> <file>\\n" + bytes
"""
import os
import runpy
import sys

_LOG_PATH = os.environ.get("INLINE_OUTPUT_LOG")
_BASE = os.path.abspath(os.environ.get("INLINE_OUTPUT_BASE", "."))
_SELF = os.path.abspath(__file__)
_SCRIPT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else None
_log = open(_LOG_PATH, "ab") if _LOG_PATH else None
_is_user = {}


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
        if _log is not None and s:
            frame = sys._getframe(1)
            while frame is not None and not _user_file(frame.f_code.co_filename):
                frame = frame.f_back
            if frame is not None:
                data = s.encode("utf-8", "replace")
                name = os.path.abspath(frame.f_code.co_filename).encode("utf-8")
                _log.write(b"IL %d %d %s\n" % (frame.f_lineno, len(data), name))
                _log.write(data)
                _log.flush()
        return n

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

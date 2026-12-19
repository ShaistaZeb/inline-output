/*
 * Inline Output shim, injected with `-include` (gcc/clang). The user's source
 * is not modified: printf, puts and (in C++) std::cout are redirected through
 * wrappers that print as usual and also record __FILE__ / __LINE__.
 *
 * Record format (see src/logReader.ts): "IL <line> <byte-len> <file>\n" + bytes
 */
#ifndef INLINE_OUTPUT_H
#define INLINE_OUTPUT_H

#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static inline FILE *__il_log(void) {
    static FILE *f = NULL;
    static int opened = 0;
    if (!opened) {
        const char *p = getenv("INLINE_OUTPUT_LOG");
        opened = 1;
        if (p) f = fopen(p, "ab");
    }
    return f;
}

static inline void __il_record(const char *file, int line, const char *buf, size_t n) {
    FILE *f = __il_log();
    if (!f || n == 0) return;
    fprintf(f, "IL %d %lu %s\n", line, (unsigned long)n, file);
    fwrite(buf, 1, n, f);
    fflush(f);
}

static inline int __il_printf(const char *file, int line, const char *fmt, ...) {
    va_list ap, ap2;
    va_start(ap, fmt);
    va_copy(ap2, ap);
    int n = vsnprintf(NULL, 0, fmt, ap);
    va_end(ap);
    char *buf = n < 0 ? NULL : (char *)malloc((size_t)n + 1);
    if (!buf) {
        n = vprintf(fmt, ap2);
        va_end(ap2);
        return n;
    }
    vsnprintf(buf, (size_t)n + 1, fmt, ap2);
    va_end(ap2);
    fwrite(buf, 1, (size_t)n, stdout);
    __il_record(file, line, buf, (size_t)n);
    free(buf);
    return n;
}

static inline int __il_puts(const char *file, int line, const char *s) {
    int r = puts(s);
    __il_record(file, line, s, strlen(s));
    __il_record(file, line, "\n", 1);
    return r;
}

#ifdef __cplusplus
#include <iostream>
#include <sstream>
#include <string>

namespace std {
using ::__il_printf;
using ::__il_puts;

/* Lives for one full expression (`std::cout << a << b;`), mirroring every
   insertion into a buffer that is recorded when the statement ends. */
struct __il_cout_proxy {
    const char *file;
    int line;
    ostringstream buf;

    __il_cout_proxy(const char *f, int l) : file(f), line(l) { buf.copyfmt(cout); }
    ~__il_cout_proxy() {
        string s = buf.str();
        __il_record(file, line, s.data(), s.size());
    }

    template <class T> __il_cout_proxy &operator<<(const T &v) {
        cout << v;
        buf << v;
        return *this;
    }
    __il_cout_proxy &operator<<(ostream &(*m)(ostream &)) {
        m(cout);
        m(buf);
        return *this;
    }
    __il_cout_proxy &operator<<(ios_base &(*m)(ios_base &)) {
        m(cout);
        m(buf);
        return *this;
    }

    __il_cout_proxy &flush() {
        cout.flush();
        return *this;
    }
    streamsize precision(streamsize p) { buf.precision(p); return cout.precision(p); }
    streamsize precision() const { return cout.precision(); }
    streamsize width(streamsize w) { return cout.width(w); }
    ios_base::fmtflags setf(ios_base::fmtflags f) { buf.setf(f); return cout.setf(f); }
    ios_base::fmtflags setf(ios_base::fmtflags f, ios_base::fmtflags m) { buf.setf(f, m); return cout.setf(f, m); }
    void unsetf(ios_base::fmtflags f) { buf.unsetf(f); cout.unsetf(f); }
    operator ostream &() { return cout; }
};

inline __il_cout_proxy __il_cout(const char *f, int l) { return __il_cout_proxy(f, l); }
} // namespace std

#define cout __il_cout(__FILE__, __LINE__)
#endif /* __cplusplus */

#define printf(...) __il_printf(__FILE__, __LINE__, __VA_ARGS__)
#define puts(s) __il_puts(__FILE__, __LINE__, s)

#endif /* INLINE_OUTPUT_H */

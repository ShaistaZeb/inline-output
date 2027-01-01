import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Optional;

/**
 * Inline Output launcher: swaps System.out for a stream that also records each
 * write against the user stack frame that produced it, then invokes the real main.
 *
 * Usage: java InlineOutputLauncher fully.qualified.Main [args...]
 * Record format (see src/logReader.ts): "IL <line> <byte-len> <pkg/path/File.java>\n" + bytes
 */
public final class InlineOutputLauncher {
    private static OutputStream log;

    public static void main(String[] args) throws Throwable {
        String logPath = System.getenv("INLINE_OUTPUT_LOG");
        if (logPath != null) {
            log = new FileOutputStream(logPath, true);
        }
        System.setOut(new PrintStream(new Tee(System.out), true, StandardCharsets.UTF_8));

        Method main = Class.forName(args[0]).getMethod("main", String[].class);
        main.setAccessible(true); // its class need not be public
        try {
            main.invoke(null, (Object) Arrays.copyOfRange(args, 1, args.length));
        } catch (InvocationTargetException e) {
            throw e.getCause();
        } finally {
            System.out.flush();
        }
    }

    private static boolean skip(String cls) {
        return cls.startsWith("java.") || cls.startsWith("jdk.") || cls.startsWith("sun.")
                || cls.startsWith("InlineOutputLauncher");
    }

    private static synchronized void record(byte[] b, int off, int len) throws IOException {
        Optional<StackWalker.StackFrame> found = StackWalker.getInstance()
                .walk(s -> s.filter(f -> !skip(f.getClassName())).findFirst());
        if (found.isEmpty()) {
            return;
        }
        StackWalker.StackFrame frame = found.get();
        if (frame.getFileName() == null || frame.getLineNumber() < 0) {
            return;
        }
        String cls = frame.getClassName();
        int dot = cls.lastIndexOf('.');
        String path = (dot < 0 ? "" : cls.substring(0, dot).replace('.', '/') + "/") + frame.getFileName();
        log.write(("IL " + frame.getLineNumber() + " " + len + " " + path + "\n").getBytes(StandardCharsets.UTF_8));
        log.write(b, off, len);
        log.flush();
    }

    private static final class Tee extends OutputStream {
        private final OutputStream out;

        Tee(OutputStream out) {
            this.out = out;
        }

        @Override
        public void write(int b) throws IOException {
            write(new byte[] {(byte) b}, 0, 1);
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            out.write(b, off, len);
            if (log != null && len > 0) {
                record(b, off, len);
            }
        }

        @Override
        public void flush() throws IOException {
            out.flush();
        }
    }
}

# Inline Output

Shows what each print statement printed, right next to the line that printed it.

```python
for i in range(3):
    print("square", i * i)      square 4  ×3
```

Hover a result to see every line it printed (last 50).

| Language | Captured | How |
|---|---|---|
| Python | anything written to `sys.stdout` (`print`, `sys.stdout.write`) | bootstrap wraps `sys.stdout`, walks the stack to the first frame inside your workspace |
| JavaScript / TypeScript | anything written to `process.stdout` (`console.log`, `console.info`, ...) | `--import` preload wraps `process.stdout.write` and reads the call site from the stack; a module load hook serves the unsaved editor text. TypeScript uses Node's built-in type stripping (Node 22.6+) |
| Ruby | anything written to `$stdout` (`puts`, `print`, `p`) | bootstrap prepends a `write` hook and uses `caller_locations` |
| Perl | `print`, `printf`, `say` to STDOUT | bootstrap ties STDOUT and uses `caller`; the code runs under a `#line` directive |
| Lua | `print`, `io.write` | bootstrap wraps both and reads `debug.getinfo` |
| Java | anything written to `System.out` | launcher wraps `System.out`, uses `StackWalker` to find the caller |
| Kotlin | `println`, `print` (anything on `System.out`) | compiled with `kotlinc`, run through the same launcher as Java |
| C | `printf`, `puts` | header injected with `-include` redirects them to recording wrappers |
| C++ | `std::cout <<`, `printf`, `puts` | same header; `cout` becomes a per-statement proxy |
| Go | `fmt.Print`, `fmt.Println`, `fmt.Printf` | temp copy with calls swapped for helpers that read `runtime.Caller` |
| Rust | `print!`, `println!` | temp copy with shadowing macros that record `line!()` |
| Swift | `print` | temp copy with calls renamed to a helper that takes `#line` |

Tested on macOS: Python, JavaScript, TypeScript, Ruby, Perl, Java, C, C++ and Swift. Lua, Kotlin, Go and Rust are written but not yet run against a real toolchain.

Your source files are never modified. Rewrites happen in a temp dir and the line numbers stay the same.

## Use

- **Run:** the play icon in the editor title bar, `Cmd+Alt+O` / `Ctrl+Alt+O`, or `Inline Output: Run File with Inline Output`. Running the file yourself in a terminal (`python3 hello.py`, Code Runner, the Python extension's Run button) counts too, if terminal shell integration is on.
- **Live after the first run:** once you've run a file, it reruns about 400 ms after you stop typing, unsaved edits included. Output moves with your edits until the rerun replaces it, and failed half-typed code keeps the last good output. Click **Live** in the status bar or press `Cmd+Alt+L` to switch it off or on. Set `inlineOutput.live: true` to make files live from the moment you open them (trusted workspaces only).
- **Stop / Clear:** `Inline Output: Stop`, `Inline Output: Clear`.

Program output and errors go to the **Inline Output** panel, which only opens when you ask (the Show Output button on a failure).

## Settings

`inlineOutput.python`, `node`, `ruby`, `perl`, `lua`, `javac`, `java`, `kotlinc`, `cc`, `cxx`, `go`, `rustc`, `swift` set the tool paths. `color` overrides the output color (the default follows your theme's inlay hint colors). `cFlags` / `cxxFlags` add extra compiler arguments. `maxLength` sets how many characters show inline.

## Limitations (v0.1)

- Runs a single file: no Cargo, Go modules, Maven or Gradle, CMake or multi-file C builds. Java does compile other classes it finds under the source root.
- Programs get no stdin; reads hit EOF straight away.
- C/C++ needs gcc or clang (MSVC has no `-include`). C++ needs C++17 or later. `fprintf(stdout, ...)`, `putchar` and `std::cerr` are not captured.
- Go: only `package main`. Aliased `fmt` imports are not rewritten.
- Go and Swift rewrite calls by text, so a literal `fmt.Println(` or `print(` inside a string gets renamed too.
- Rust: a `#![...]` inner attribute that spans several lines breaks the prelude insertion.

## Develop

```sh
npm install
npm run smoke        # runs test/fixtures through every installed toolchain
```

Press F5 in VS Code to start an Extension Development Host with `samples/` open.

If the C++ smoke test can't find `<iostream>` on macOS (a broken Command Line Tools install), run:
`SMOKE_CXXFLAGS="-isystem $(xcrun --show-sdk-path)/usr/include/c++/v1" npm run smoke`

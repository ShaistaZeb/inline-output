# Inline Output

See what your code prints, right next to the line that printed it. Change the code and the output changes with it.

![Running a Python file, changing a number and watching the output change](docs/live.gif)

## How to use it

[Install it from the Marketplace](https://marketplace.visualstudio.com/items?itemName=zeb.inline-output). Then open a file and press the play button at the top right, or `Cmd+Alt+O` (`Ctrl+Alt+O` on Windows and Linux). Each print shows its output at the end of the line, after a `❯`.

From then on the file runs again whenever you stop typing. You don't have to save. If the code is only half typed and doesn't run, the last good output stays where it is.

A line inside a loop shows its first two values and the last one, with a count. Hover over it to see them all.

Click **Live** in the bottom bar to turn this off for a file. `Cmd+Alt+L` does the same.

## Before you use it on real scripts

Your code really runs, every time. That's fine for most things, but if a script sends emails or deletes files, it will do that again after each edit. Turn **Live** off for those.

Nothing runs until you run it yourself. If you run a file in the terminal, you're asked once if you want its output in the editor as well. That means a second run, so say no if you'd rather not. You can change your answer later under `inlineOutput.followTerminal`.

If a program runs away, it's stopped: after 5 seconds in live mode, and always once it has printed more than 50 MB.

## Languages

You need the language itself installed. These 13 work:

| Language | What shows up | Needs |
|---|---|---|
| Python | `print`, `sys.stdout.write` | Python 3 |
| JavaScript | `console.log`, `process.stdout.write` | Node 22.6 or newer |
| TypeScript | the same as JavaScript | Node 22.6 or newer |
| Ruby | `puts`, `print`, `p` | |
| Perl | `print`, `printf`, `say` | |
| Lua | `print`, `io.write` | |
| Java | `System.out` | JDK 11 or newer |
| Kotlin | `println`, `print` | `kotlinc` and a JDK, on Mac or Linux |
| C | `printf`, `puts` | gcc or clang |
| C++ | `std::cout`, `printf`, `puts` | gcc or clang, C++17 |
| Go | `fmt.Print`, `fmt.Println`, `fmt.Printf` | Go 1.18 or newer |
| Rust | `print!`, `println!` | `rustc` |
| Swift | `print` | |

## Settings

| Setting | What it does |
|---|---|
| `inlineOutput.live` | Run files as soon as you open them, if you trust the folder. Off unless you turn it on |
| `inlineOutput.followTerminal` | Ask, always or never show output for files you run in the terminal |
| `inlineOutput.liveDelay` | How long to wait after you stop typing |
| `inlineOutput.liveTimeout` | When to stop a live run that takes too long |
| `inlineOutput.maxInlineValues` | How many values of a loop to show |
| `inlineOutput.maxLength` | How much text to show on a line |
| `inlineOutput.color` | The color of the output |

If a language is installed somewhere unusual, there's a setting for its path too, like `inlineOutput.python`.

## Good to know

- This extension never goes online, and nothing about your code leaves your computer. What your own program does is up to your program.
- It runs a copy of your file from a temp folder and clears that afterwards. Your own files are never changed.
- In a folder you haven't marked as trusted, nothing runs by itself, and the folder can't choose which programs get started.
- It does nothing in the background while you aren't running a file.

## What it can't do yet

- It runs one file, not a whole project. Cargo, Go modules, Maven, Gradle and CMake aren't used.
- Programs can't ask you for input.
- Error output doesn't show beside the code. It's in the **Inline Output** panel, along with everything the program printed.
- If your program starts other processes, what those print isn't shown beside the code.

## Help

Found a bug or missing a language? [Tell me on GitHub](https://github.com/ShaistaZeb/inline-output/issues). The [code is there too](https://github.com/ShaistaZeb/inline-output), and [the changelog](CHANGELOG.md) says what's new.

To work on it yourself, run `npm install`, then press F5 in VS Code. `npm test` tries every language you have.

MIT License.

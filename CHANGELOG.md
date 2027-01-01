# Changelog

## 0.2.1

- The publisher is now called Zeb. Nothing else has changed

## 0.2.0

- First version on the Marketplace
- A new look: output is gold in dark themes and blue in light ones, with a `❯` before each value and no box around it
- Lua, Kotlin, Go and Rust are now tested too
- When you run a file in the terminal, you're asked once whether its output should show in the editor as well
- Commands that only name a file, like `git add hello.py`, no longer start it
- Stopping a program also stops everything it started
- If a language isn't installed, the message says so and takes you to its setting
- A program that prints without end is stopped at 50 MB and no longer slows the editor down
- JavaScript in folders with brackets in their name, TypeScript with `enum`, Ruby's `DATA`, Perl's `__DATA__` and Swift files that start with `#!` now work
- Python threads that print at the same time no longer mix up each other's words
- An older version of a file that Git shows, or a notebook cell, is never run

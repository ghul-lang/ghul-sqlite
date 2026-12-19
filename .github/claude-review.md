# Cloud code review brief

What this repository is, and what to watch for in it. Everything else - what PR
context is available, how to post a review, what makes a finding worth raising,
comment hygiene, PR-description shape, the versioning mechanism - comes from the
review workflow's runtime notes. Don't restate it here: this file is read first,
so a stale copy would silently override the current text.

## What this repo is

`ghul-sqlite` is a ghūl source library: SQLite databases. A project names this
repository in its `ghul-project.json`, and `ghul` compiles the library's sources
into the program. There is no package. A release is a git tag.

It has two sides behind one API: `src/sqlite_native.ghul` calls the system's
libsqlite3 on the llvm target, and `src/sqlite_wasm.ghul` calls `host/sqlite.mjs`,
which is written over Node.js's `node:sqlite`, on the wasm target.

## What to watch for here

- **The two sides do the same thing.** A member added to one `_SQLITE` class goes
  in the other, and a conversion, a default or an error code that node:sqlite does
  differently from SQLite's C API is put right in `host/sqlite.mjs`.
- **No .NET.** No `System.*`, no `DllImport`, nothing that only a .NET build has.
- **Calls into C.** SQLite copies a bound value during the call, because the
  array that holds it is good for the call only. Text and blobs are copied out
  by length before the statement moves on. A null handle must not reach a
  function that doesn't check for one, such as `sqlite3_changes`.
- **Values are bound.** Nothing in the library, its example or its README puts a
  value into SQL text.
- **No handle or result code in the public API**, except the code in
  `Error.OTHER`.
- **Tests run on both targets**, against databases in memory or a temporary file.
- **The README stays true.**

## Versioning

Major means a consumer's existing program stops compiling. Minor means
additions. Patch is a fix that a correct program can't tell apart.

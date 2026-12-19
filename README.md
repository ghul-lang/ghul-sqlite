# ghul-sqlite

SQLite databases for [ghūl](https://ghul.dev) programs.

A program that uses it runs on Linux as a native executable, with the system's
`libsqlite3.so.0`, or as WebAssembly under Node.js 24 or later, with the SQLite
that Node.js has built in. It doesn't work in a browser.

## using it

`ghul-sqlite` is a source library: the `ghul` command fetches it and compiles it
into your program. Name it in your `ghul-project.json`. For a native program,
also link dynamically, so that the program can use the system's SQLite:

```json
{
    "name": "greetings",
    "targets": ["llvm", "wasm"],
    "sources": ["*.ghul"],
    "dependencies": {
        "ghul-runtime": { "version": ">=63.11.0" },
        "ghul-sqlite": {
            "git": "https://github.com/ghul-lang/ghul-sqlite",
            "version": ">=0.1.0"
        }
    },
    "llvm": { "link-mode": "dynamic" }
}
```

```ghul
use default
use Sqlite

let use db = open("greetings.db")!

db.execute("create table if not exists greetings (name text, count integer)")!

let use add = db.prepare("insert into greetings values (?, ?)")!

add.bind(1, "alice").bind(2, 3).run()!
add.bind(1, "bob").bind(2, 1).run()!

let use select = db.prepare("select name, count from greetings where count > ?")!

for row in select.bind(1, 2).rows do
    write_line("{row.text(0)} {row.integer(1)}")
od
```

[examples/stock](examples/stock) is a longer program. To run it, run
`ghul run --target llvm` or `ghul run --target wasm` in that directory.

## databases

`open(path)` opens a database file, and creates it if it doesn't exist. To open a
database held in memory, pass `:memory:` as the path. The result is a
`Connection`:

| member | what it does |
|--------|--------------|
| `execute(sql)` | runs one or more statements that don't return rows |
| `prepare(sql)` | compiles one statement, and returns a `Statement` |
| `changes` | how many rows the last `insert`, `update` or `delete` changed |
| `dispose()` | closes the database |

`let use` disposes of a connection or a statement for you at the end of the
block. Use a connection, and everything that comes from it, from one thread at a
time.

## statements

Put a `?` in the SQL for each value, and give the values with `bind`. Places
count from 1. Don't build SQL from text that comes from somewhere else: SQLite
never reads a value that you bind as SQL.

`bind(index, value)` takes an `int`, a `long`, a `double`, a `bool`, a `string`
or a `ubyte[]`. SQLite stores a `bool` as 1 or 0. To bind an SQL `null`, use
`bind_null(index)`, or bind a `string?` that is null.

Then call `run()` if the statement doesn't return rows, or read `rows` if it
does. You can run a statement again with other values. The values that you don't
bind again stay as they were.

## rows

Columns count from 0.

| member | what it is |
|--------|------------|
| `integer(index)` | the value as a `long` |
| `real(index)` | the value as a `double` |
| `boolean(index)` | whether the value is a number other than 0 |
| `text(index)` | the value as a `string`, or null for an SQL `null` |
| `blob(index)` | the value as a `ubyte[]`, or null for an SQL `null` |
| `is_null(index)` | whether the value is an SQL `null` |
| `kind(index)` | how SQLite stores the value: `INTEGER`, `REAL`, `TEXT`, `BLOB` or `NULL` |
| `name(index)` | the column's name |
| `count` | how many columns there are |

SQLite converts a value if you ask for it as another kind, so `text` works for a
number too.

You can read a row only until you read the next one. To keep values for later,
take them from each row as you reach it:

```ghul
let names = select.rows |> map(row => row.text(0)) |> LIST()
```

## errors

`open`, `execute`, `prepare` and `run` return a `Result`, which holds an `Error`
if they fail:

| error | when |
|-------|------|
| `CANNOT_OPEN` | the file can't be opened, or isn't a database |
| `CONSTRAINT` | a value breaks a rule such as `unique`, `not null` or `check` |
| `BUSY` | another connection is using the database |
| `OTHER` | anything else, such as a mistake in the SQL |

An error's `message` is SQLite's description of it. If a `bind` fails, the next
`run` returns the error. `rows` doesn't return a `Result`: if a statement fails
while you read its rows, reading throws a `Ghul.ErrorException`.

## tests

Run `ghul test --target llvm` and `ghul test --target wasm` in `tests`.

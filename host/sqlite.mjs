// The functions that src/sqlite_wasm.ghul declares, over Node.js's own
// node:sqlite. Only numbers, BigInts and strings cross, so each database and
// statement is a number that this module keeps a table of. node:sqlite runs a
// statement or iterates over its rows, where the library steps through them
// as SQLite's C API does, and converts a value as SQLite would.
import { DatabaseSync } from "node:sqlite";

const OK = 0, ERROR = 1, MISUSE = 21, RANGE = 25, ROW = 100, DONE = 101;
const INTEGER = 1, REAL = 2, TEXT = 3, BLOB = 4, NULL = 5;

const entries = new Map();
let next_handle = 1;
let open_error = null;
let opened = 0;
let prepared = 0;

function keep(entry) {
    const handle = next_handle++;
    entries.set(handle, entry);
    return handle;
}

const entry = handle => entries.get(Number(handle));

// SQLite's primary result code for an error. node:sqlite gives the extended
// one, which holds it in its low byte.
const code_of = error => error.errcode === undefined ? ERROR : error.errcode & 0xff;

function failed(db, error) {
    db.error = error.message;
    return code_of(error);
}

export function sqlite_open(path) {
    try {
        // As SQLite's C API opens one: node:sqlite's own defaults differ.
        const database = new DatabaseSync(path, {
            enableForeignKeyConstraints: false,
            enableDoubleQuotedStringLiterals: true,
        });
        opened = keep({ database, error: null });
        return OK;
    } catch (error) {
        opened = 0;
        open_error = error.message;
        return code_of(error);
    }
}

export const sqlite_opened = () => BigInt(opened);

export function sqlite_close(db) {
    entry(db)?.database.close();
    entries.delete(Number(db));
    return OK;
}

export const sqlite_error_message = db => {
    const open = entry(db);
    return open ? open.error : open_error;
};

export function sqlite_execute(db, sql) {
    const open = entry(db);
    try {
        open.database.exec(sql);
        return OK;
    } catch (error) {
        return failed(open, error);
    }
}

export const sqlite_changes = db =>
    entry(db).database.prepare("select changes() as n").get().n;

export function sqlite_prepare(db, sql) {
    const open = entry(db);
    prepared = 0;
    try {
        const statement = open.database.prepare(sql);
        statement.setReadBigInts(true);
        statement.setReturnArrays(true);
        prepared = keep({
            db: open, sql, statement, columns: statement.columns(),
            values: [], places: 0, rows: null, row: null, done: false,
        });
        return OK;
    } catch (error) {
        // Without an SQLite code, there was no statement in the text.
        return error.errcode === undefined ? OK : failed(open, error);
    }
}

export const sqlite_prepared = () => BigInt(prepared);

// Whether a statement has a place for a value numbered `index`. node:sqlite
// doesn't say how many there are, but refuses too many values, and an
// `explain` of the statement takes the same ones without running it.
function has_place(s, index) {
    if (index < 1) return false;
    if (index <= s.places) return true;
    try {
        s.db.database.prepare(`explain ${s.sql}`).get(...new Array(index).fill(null));
    } catch (error) {
        if (code_of(error) === RANGE) {
            s.db.error = error.message;
            return false;
        }
    }
    s.places = index;
    return true;
}

function bind(handle, index, value) {
    const s = entry(handle);
    if (!has_place(s, index)) return RANGE;
    s.values[index - 1] = value;
    return OK;
}

export const sqlite_bind_integer = bind;
export const sqlite_bind_real = bind;
export const sqlite_bind_text = bind;
export const sqlite_bind_null = (handle, index) => bind(handle, index, null);
export const sqlite_bind_blob = (handle, index, hex) =>
    bind(handle, index, new Uint8Array(Buffer.from(hex, "hex")));

export function sqlite_step(handle) {
    const s = entry(handle);
    const values = Array.from(s.values, value => value ?? null);
    try {
        if (s.columns.length === 0) {
            if (s.done) return MISUSE;
            s.statement.run(...values);
            s.done = true;
            return DONE;
        }
        s.rows ??= s.statement.iterate(...values);
        const next = s.rows.next();
        s.row = next.done ? null : next.value;
        return next.done ? DONE : ROW;
    } catch (error) {
        return failed(s.db, error);
    }
}

export function sqlite_reset(handle) {
    const s = entry(handle);
    s.rows?.return?.();
    s.rows = null;
    s.row = null;
    s.done = false;
    return OK;
}

export function sqlite_finalize(handle) {
    entries.delete(Number(handle));
    return OK;
}

export const sqlite_column_count = handle => entry(handle).columns.length;
export const sqlite_column_name = (handle, index) => entry(handle).columns[index]?.name ?? null;

const value_at = (handle, index) => entry(handle).row?.[index] ?? null;

function kind_of(value) {
    if (value === null) return NULL;
    if (typeof value === "bigint") return INTEGER;
    if (typeof value === "number") return REAL;
    return typeof value === "string" ? TEXT : BLOB;
}

export const sqlite_column_kind = (handle, index) => kind_of(value_at(handle, index));

// A floating-point number as SQLite writes it: to 15 digits, and always with
// a point.
function real_text(value) {
    if (!Number.isFinite(value)) return value > 0 ? "Inf" : "-Inf";
    const text = String(Number(value.toPrecision(15)));
    return text.includes(".") ? text : text.replace(/^-?\d+/, "$&.0");
}

function text_of(value) {
    switch (kind_of(value)) {
        case NULL: return null;
        case INTEGER: return String(value);
        case REAL: return real_text(value);
        case TEXT: return value;
        default: return Buffer.from(value).toString("utf8");
    }
}

const LEAST = -(2n ** 63n), GREATEST = 2n ** 63n - 1n;
const clamp = value => value < LEAST ? LEAST : value > GREATEST ? GREATEST : value;

export function sqlite_column_integer(handle, index) {
    const value = value_at(handle, index);
    switch (kind_of(value)) {
        case NULL: return 0n;
        case INTEGER: return value;
        case REAL: return Number.isFinite(value) ? clamp(BigInt(Math.trunc(value))) : value > 0 ? GREATEST : LEAST;
        default: return clamp(BigInt(text_of(value).match(/^\s*\+?(-?\d+)/)?.[1] ?? 0));
    }
}

export function sqlite_column_real(handle, index) {
    const value = value_at(handle, index);
    switch (kind_of(value)) {
        case NULL: return 0;
        case INTEGER: return Number(value);
        case REAL: return value;
        default: return Number(text_of(value).match(/^\s*([-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?)/)?.[1] ?? 0);
    }
}

export const sqlite_column_text = (handle, index) => text_of(value_at(handle, index));

export function sqlite_column_blob(handle, index) {
    const value = value_at(handle, index);
    switch (kind_of(value)) {
        case NULL: return null;
        case BLOB: return Buffer.from(value).toString("hex");
        default: return Buffer.from(text_of(value), "utf8").toString("hex");
    }
}

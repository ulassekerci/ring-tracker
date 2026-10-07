import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** A `data/` file that can't be loaded. The message names the file and what is wrong. */
export class DataError extends Error {
  constructor(file: string, problem: string) {
    super(`${file}: ${problem}`)
    this.name = 'DataError'
  }
}

/** A value read from a `data/` file, which knows where it sits, so that a wrong one can be named. */
export class Value {
  readonly file: string
  /** Where the value sits in its file, such as `temporary[2].start`. Empty for the whole file. */
  readonly path: string
  readonly raw: unknown

  constructor(file: string, path: string, raw: unknown) {
    this.file = file
    this.path = path
    this.raw = raw
  }

  /** Fails the load, naming this value. */
  fail(problem: string): never {
    throw new DataError(this.file, this.path ? `${this.path}: ${problem}` : problem)
  }

  /** Fails the load, saying what this value should have been and what it is. */
  expected(what: string): never {
    return this.fail(`expected ${what}, found ${found(this.raw)}`)
  }

  text(): string {
    if (typeof this.raw !== 'string' || this.raw === '') this.expected('text')
    return this.raw
  }

  number(): number {
    if (typeof this.raw !== 'number' || !Number.isFinite(this.raw)) this.expected('a number')
    return this.raw
  }

  list(): Value[] {
    if (!Array.isArray(this.raw)) this.expected('a list')
    return this.raw.map((item, i) => new Value(this.file, `${this.path}[${i}]`, item))
  }

  /** The fields of an object, by name. */
  fields(): Record<string, Value> {
    const raw = this.raw
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) this.expected('an object')
    return Object.fromEntries(Object.entries(raw).map(([name, value]) => [name, this.field(name, value)]))
  }

  /** One field of an object. A missing one is a value that holds nothing, and fails when it is read. */
  get(name: string): Value {
    const fields = this.fields()
    return Object.hasOwn(fields, name) ? fields[name] : this.field(name, undefined)
  }

  has(name: string): boolean {
    return Object.hasOwn(this.fields(), name)
  }

  private field(name: string, raw: unknown): Value {
    return new Value(this.file, this.path ? `${this.path}.${name}` : name, raw)
  }
}

function found(raw: unknown): string {
  if (raw === undefined) return 'nothing'
  if (Array.isArray(raw)) return 'a list'
  if (typeof raw === 'object' && raw !== null) return 'an object'
  return JSON.stringify(raw)
}

/** Reads one JSON file of `dir`. `file` is its path inside `dir`, and is what a failure names. */
export function readJson(dir: string, file: string): Value {
  const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
  let text: string
  try {
    text = readFileSync(join(dir, file), 'utf8')
  } catch (error) {
    const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT'
    throw new DataError(file, missing ? 'the file is missing' : `can't be read: ${message(error)}`)
  }
  try {
    return new Value(file, '', JSON.parse(text))
  } catch (error) {
    throw new DataError(file, `not valid JSON: ${message(error)}`)
  }
}

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { applySqlFiles } from './apply.ts'
import { createEmptyDatabase } from './empty-database.ts'
import type { TestDatabase } from './empty-database.ts'

let db: TestDatabase
let dir: string

beforeEach(async () => {
  db = await createEmptyDatabase()
  dir = await mkdtemp(join(tmpdir(), 'ring-sql-files-'))
})

afterEach(async () => {
  await db.drop()
  await rm(dir, { recursive: true })
})

const file = (name: string, text: string) => writeFile(join(dir, name), text)

test('on an empty database, every numbered file is applied in the numeric order of its prefix', async () => {
  await file('401_pages.sql', 'alter table books add column pages int not null')
  await file('10_books.sql', 'create table books (id int primary key, shelf int not null references shelves)')
  await file('9_shelves.sql', 'create table shelves (id int primary key)')

  const applied = await applySqlFiles(db.sql, dir)

  expect(applied).toEqual(['9_shelves.sql', '10_books.sql', '401_pages.sql'])
  await db.sql`insert into shelves values (1)`
  await db.sql`insert into books values (7, 1, 200)`
  expect(await db.sql`select * from books`).toEqual([{ id: 7, shelf: 1, pages: 200 }])
})

test('files with the same number are applied in the order of their names', async () => {
  const names = ['7_f.sql', '7_b.sql', '7_e.sql', '7_a.sql', '7_d.sql', '7_c.sql']
  for (const name of names) await file(name, 'select 1')

  const applied = await applySqlFiles(db.sql, dir)

  expect(applied).toEqual(['7_a.sql', '7_b.sql', '7_c.sql', '7_d.sql', '7_e.sql', '7_f.sql'])
})

test('run again, it applies nothing', async () => {
  await file('1_shelves.sql', 'create table shelves (id int primary key)')
  await applySqlFiles(db.sql, dir)

  const applied = await applySqlFiles(db.sql, dir)

  expect(applied).toEqual([])
})

test('with one file added, it applies only that file', async () => {
  await file('1_shelves.sql', 'create table shelves (id int primary key)')
  await applySqlFiles(db.sql, dir)
  await file('2_books.sql', 'create table books (id int primary key)')

  const applied = await applySqlFiles(db.sql, dir)

  expect(applied).toEqual(['2_books.sql'])
  expect(await db.sql`select * from books`).toEqual([])
})

test('a file that arrives with a lower number than one already applied is still applied', async () => {
  await file('401_shelves.sql', 'create table shelves (id int primary key)')
  await file('471_books.sql', 'create table books (id int primary key)')
  await applySqlFiles(db.sql, dir)
  await file('381_readers.sql', 'create table readers (id int primary key)')

  const applied = await applySqlFiles(db.sql, dir)

  expect(applied).toEqual(['381_readers.sql'])
  expect(await db.sql`select * from readers`).toEqual([])
})

test('a file whose name has no number in front is left alone', async () => {
  await file('1_shelves.sql', 'create table shelves (id int primary key)')
  await file('books.sql', 'create table books (id int primary key)')
  await file('2_readers.txt', 'not SQL')
  await file('package.json', '{}')

  const applied = await applySqlFiles(db.sql, dir)

  expect(applied).toEqual(['1_shelves.sql'])
})

test('a file that fails is named, leaves nothing behind, and the next run carries on from it', async () => {
  await file('1_shelves.sql', 'create table shelves (id int primary key)')
  await file('2_books.sql', 'create table books (id int primary key); create table books (id int)')
  await file('3_readers.sql', 'create table readers (id int primary key)')

  await expect(applySqlFiles(db.sql, dir)).rejects.toThrow('2_books.sql: relation "books" already exists')

  await file('2_books.sql', 'create table books (id int primary key)')
  expect(await applySqlFiles(db.sql, dir)).toEqual(['2_books.sql', '3_readers.sql'])
})

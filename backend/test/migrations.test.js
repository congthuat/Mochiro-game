// The migration files and db/ensure.js describe the same schema: if a statement is added to one
// and not the other, this fails.
const { test, expect } = require('bun:test')
const fs = require('node:fs')
const path = require('node:path')
const { STATEMENTS } = require('../db/ensure')

const norm = (sql) => sql.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()
const dir = path.join(__dirname, '..', 'db', 'migrations')

test('every statement of db/ensure.js is in a migration file', () => {
  const sql = fs
    .readdirSync(dir)
    .filter((f) => /^(?!000).*\.sql$/.test(f))
    .map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/^--.*$/gm, ''))
    .join('\n')
  const have = new Set(sql.split(';').map(norm).filter(Boolean))
  const missing = STATEMENTS.filter((s) => !have.has(norm(s))).map((s) => norm(s).slice(0, 70))
  expect(missing).toEqual([])
})

test('migration files are numbered without gaps', () => {
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort()
  files.forEach((f, i) => expect(Number(f.split('_')[0])).toBe(i))
})

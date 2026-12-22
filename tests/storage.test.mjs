import test from 'node:test'
import assert from 'node:assert/strict'
import { database } from './db.mjs'

test('one invalid foreign key rolls back the entire batch', async t => {
  const db = database()
  t.after(() => db.close())
  await assert.rejects(db.batch([
    db.prepare('INSERT INTO users(id,telegram_user_id) VALUES(1,1)'),
    db.prepare('INSERT INTO applications(user_id, internship_id) VALUES(1,1)')
  ]), /FOREIGN KEY/)
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM users').first('n'), 0)
})

test('URL and status transitions are recorded, unchanged refreshes are silent', async t => {
  const db = database()
  t.after(() => db.close())
  await db.exec(`
    INSERT INTO internships (source,source_id,company,title,application_url,status)
      VALUES ('fixture','x','Example','Intern','https://example.test/a','VERIFIED_ACTIVE');
    UPDATE internships SET status='CLOSED';
    UPDATE internships SET status='CLOSED';
    UPDATE internships SET application_url='https://example.test/b';
  `)
  const { results } = await db.prepare('SELECT * FROM changes ORDER BY id').all()
  assert.equal(results.length, 2)
  assert.equal(results[0].old_status, 'VERIFIED_ACTIVE')
  assert.equal(results[0].new_status, 'CLOSED')
  assert.equal(results[1].old_url, 'https://example.test/a')
  assert.equal(results[1].new_url, 'https://example.test/b')
})

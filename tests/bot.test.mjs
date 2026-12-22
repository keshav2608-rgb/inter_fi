import test from 'node:test'
import assert from 'node:assert/strict'
import { handle, query } from '../bot/index.mjs'
import { database, update, callback } from './db.mjs'

const now = '2026-06-11T19:00:00Z' // 00:30 the following day in India

async function setup(t) {
  const db = database()
  t.after(() => db.close())
  for (const [id, company, batch, amount, status, date] of [
    [1, 'Zulu', '2027, 2028', 20000, 'VERIFIED_ACTIVE', '2026-06-11T18:45:00Z'],
    [2, 'Alpha', '2029', 50000, 'UNVERIFIED', '2026-06-11T17:00:00Z'],
    [3, 'Beta', null, null, 'CLOSED', null],
    [4, 'Gamma', '2027', 30000, 'VERIFIED_ACTIVE', null]
  ]) {
    const url = 'https://example.test/' + id
    await db.prepare(`
      INSERT INTO internships(id,source,source_id,company,title,role_category,
      location,work_mode,eligible_batches,stipend_amount,required_skills,status,
      application_url,posting_date,first_seen_at,last_verified_at,deadline,duration_months)
      VALUES (?,'fixture',?,?,'Backend Intern','Backend Engineering',
      'Bengaluru, India','Hybrid',?,?,'SQL, Python',?,?,?,?,?,?,4)`
    ).bind(id, String(id), company, batch, amount, status, url, date,
      date || now, status === 'VERIFIED_ACTIVE' ? now : null,
      id === 4 ? '2026-06-10T00:00:00Z' : id === 1 ? '2098-01-01T00:00:00Z' : null).run()
  }
  async function find(prefs, zone='Asia/Kolkata') {
    const { sql, params } = query(prefs, now, zone)
    const { results } = await db.prepare(sql).bind(...params).all()
    return results.map(row => row.id)
  }
  return { db, find }
}

test('combined preferences constrain all results before scoring', async t => {
  const { find } = await setup(t)
  const prefs = {
    roles: ['Backend'], locations: ['Bangalore'], work_modes: ['Hybrid'],
    skills: ['Go', 'Python'], batches: ['2027'], minimum_stipend: 19000,
    duration: '3-6', status: 'VERIFIED_ACTIVE'
  }
  assert.deepEqual(await find(prefs), [1])
  assert.deepEqual(await find({ ...prefs, batches: ['2029'] }), [])
  assert.deepEqual(await find({ ...prefs, minimum_stipend: 21000 }), [])
  assert.deepEqual(await find({ status: 'EXPIRED' }), [4])
  assert.deepEqual(await find({ status: 'CLOSED' }), [3])
  assert.deepEqual(await find({ search: "' OR 1=1; --" }), [])
})

test('date filters honor local midnight and distinguish missing deadlines', async t => {
  const { find } = await setup(t)
  assert.deepEqual(await find({ posted: 'today' }), [1])
  assert.deepEqual(await find({ posted: 'today' }, 'UTC'), [1, 2])
  assert.deepEqual(await find({ deadline: 'unknown' }), [2])
})

test('every requested ordering is stable, with nulls last', async t => {
  const { find } = await setup(t)
  for (const sort of ['newest', 'deadline', 'relevance', 'verified', 'stipend', 'company']) {
    const expected = ['company', 'stipend'].includes(sort) ? [2, 1] : [1, 2]
    assert.deepEqual(await find({ sort }), expected, sort)
  }
})

test('private preferences, bookmarks and application status survive concurrent sessions', async t => {
  const { db } = await setup(t)
  const send = (cmd, id = 7) => handle(db, update(cmd, id))
  await Promise.all([send('/help'), send('/help', 8)])
  await send('/filter batches 2027')
  await send('/filter batches 2029', 8)
  assert.match((await send('/latest')).text, /Zulu/)
  assert.match((await send('/latest', 8)).text, /Alpha/)
  await handle(db, callback('/save 1', 7))
  await send('/save 1')
  await handle(db, callback('/status 1 applied', 7))
  assert.equal(await db.prepare('SELECT count(*) AS n FROM saved_internships').first('n'), 1)
  for (const command of ['/saved', '/applied']) {
    assert.match((await send(command)).text, /Zulu/)
    assert.doesNotMatch((await send(command, 8)).text, /Zulu/)
  }
  await send('/filter reset')
  assert.match((await send('/search alpha')).text, /Alpha/)
  assert.doesNotMatch((await send('/active')).text, /Alpha/)
})

test('onboarding allows optional fields to be skipped', async t => {
  const { db } = await setup(t)
  let reply = await handle(db, update('/start', 7))
  for (let i = 0; i < 7; i++) {
    const skip = reply.reply_markup.inline_keyboard.flat().find(item => item.text === 'Skip')
    reply = await handle(db, callback(skip.callback_data, 7, i + 1))
  }
  assert.match(reply.text, /preferences saved/i)
  assert.deepEqual(JSON.parse(await db.prepare('SELECT state FROM users WHERE id=7').first('state') || '{}'), {})
})

test('onboarding persists typed choices and rejects a repeated skip', async t => {
  const { db } = await setup(t)
  await handle(db, update('/start', 7))
  for (const text of ['Backend', '2027', 'Bangalore', 'Hybrid', '18000', 'SQL, Python', 'both']) {
    await handle(db, update(text, 7))
    if (text === 'Backend') await handle(db, callback('/skip 0', 7))
  }
  const prefs = JSON.parse(await db.prepare('SELECT prefs FROM user_preferences WHERE user_id=7').first('prefs'))
  assert.deepEqual(prefs.batches, ['2027'])
  assert.deepEqual(prefs.skills, ['SQL', 'Python'])
  assert.equal(prefs.minimum_stipend, 18000)
  assert.equal(prefs.notification_frequency, 'both')
  await db.prepare("UPDATE internships SET last_verified_at='2001-01-01T00:00:00Z' WHERE id=1").run()
  assert.doesNotMatch((await handle(db, update('/active', 7))).text, /Zulu/)
  await db.prepare("UPDATE internships SET last_verified_at=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id=1").run()
  assert.match((await handle(db, update('/active', 7))).text, /Zulu/)
})

test('inline pagination preserves the search and returns to the original listing', async t => {
  const { db } = await setup(t)
  const first = await handle(db, update('/search Python', 7))
  const press = (msg, label) => handle(db, callback(
    msg.reply_markup.inline_keyboard.flat().find(button => button.text === label).callback_data, 7))
  const next = await press(first, 'Next')
  assert.notEqual(first.text, next.text)
  assert.equal((await press(next, 'Previous')).text, first.text)
  assert.match(next.text, /Not disclosed/)
})

test('commands produce nonempty private responses within Telegram limits', async t => {
  const { db } = await setup(t)
  for (const command of ['help','latest','active','today','search Python','filter','roles',
    'location','deadline','saved','save 1','applied','status 1 applied','digest','settings','stats']) {
    const reply = await handle(db, update('/' + command, 7))
    assert.equal(reply.chat_id, 7, command)
    assert.ok(reply.text.length > 0 && reply.text.length <= 4096, command)
    for (const button of reply.reply_markup?.inline_keyboard.flat() || []) {
      if (button.callback_data) assert.ok(Buffer.byteLength(button.callback_data) <= 64)
    }
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../cloudflare/worker.mjs'
import { database, update } from './db.mjs'

function setup(t) {
  const env = {
    DB: database(),
    TELEGRAM_BOT_TOKEN: 'mock',
    TELEGRAM_WEBHOOK_SECRET: 'local-test'
  }
  t.after(() => env.DB.close())
  const messages = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), 'https://api.telegram.org/botmock/sendMessage')
    messages.push(JSON.parse(init.body))
    return Response.json({ ok: true, result: { message_id: 9 } })
  })
  const send = (body, secret = 'local-test') => worker.fetch(
    new Request('https://example.test/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': secret
      },
      body: JSON.stringify(body)
    }), env
  )
  return { env, messages, send }
}

test('health probes exercise the database and do not expose secrets', async t => {
  const { env } = setup(t)
  const probe = () => worker.fetch(new Request('https://example.test/health'), env)
  const response = await probe()
  assert.equal(response.status, 200)
  assert.doesNotMatch(await response.text(), /local-test|mock/)
  t.mock.method(env.DB, 'prepare', () => { throw Error('private diagnostic') })
  const down = await probe()
  assert.ok(down.status >= 500)
  assert.doesNotMatch(await down.text(), /private diagnostic/)
})

test('invalid webhook authentication has no side effects', async t => {
  const { env, send, messages } = setup(t)
  for (const secret of ['', 'local-tesT']) {
    assert.ok([401, 403].includes((await send(update('/start'), secret)).status))
  }
  assert.equal(await env.DB.prepare('SELECT count(*) AS n FROM users').first('n'), 0)
  assert.equal(messages.length, 0)
})

test('duplicate webhook deliveries produce exactly one welcome', async t => {
  const { env, send, messages } = setup(t)
  const body = update('/start')
  const responses = await Promise.all([send(body), send(body)])
  assert.ok(responses.some(response => response.ok))
  assert.ok((await send(body)).ok)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].chat_id, body.message.chat.id)
  assert.equal(await env.DB.prepare('SELECT count(*) AS n FROM users').first('n'), 1)
})

test('webhook is retryable after database outage', async t => {
  const { env, send, messages } = setup(t)
  const body = update('/help')
  const broken = t.mock.method(env.DB, 'prepare', () => { throw Error('offline') })
  assert.ok((await send(body)).status >= 500)
  broken.mock.restore()
  assert.ok((await send(body)).ok)
  assert.equal(messages.length, 1)
})

test('failed Telegram call reuses the stored reply and clears it after success', async t => {
  const { env, send, messages } = setup(t)
  const body = update('/start')
  globalThis.fetch.mock.mockImplementationOnce(async () => Response.json({
    ok: false, error_code: 500
  }, { status: 500 }))
  assert.ok((await send(body)).status >= 500)
  const read = () => env.DB.prepare('SELECT response,sent FROM updates WHERE id=?')
    .bind(body.update_id).first()
  const pending = JSON.parse((await read()).response)
  assert.ok((await send(body)).ok)
  assert.equal(messages[0].text, pending.text)
  assert.equal((await read()).response, null)
  assert.equal((await read()).sent, 1)
})

test('malformed update IDs are rejected and mismatched callback owners ignored', async t => {
  const { send, messages } = setup(t)
  const bad = update('/help')
  bad.update_id = 'not a number'
  assert.equal((await send(bad)).status, 400)
  await send({ update_id: 2, callback_query: {
    id: '8', from: { id: 77 }, message: update('', 9).message, data: '/saved'
  } })
  assert.equal(messages.length, 0)
})

test('private commands in group chats cannot register a group or leak personal data', async t => {
  const { env, send, messages } = setup(t)
  const body = update('/saved')
  body.message.chat = { id: -42, type: 'supergroup' }
  await send(body)
  assert.equal(messages.length, 0)
  assert.equal(await env.DB.prepare('SELECT count(*) AS n FROM users').first('n'), 0)
})

// Runs the Trackr Webhook Client's sandboxed JS against stubbed sGTM APIs.
// Usage: node test/harness.mjs
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const here = dirname(fileURLToPath(import.meta.url))
const tpl = readFileSync(join(here, '..', 'template.tpl'), 'utf-8')

/** The text of a ___SECTION___ in a GTM template file. */
function section(name) {
  const m = tpl.match(new RegExp(`___${name}___\\r?\\n([\\s\\S]*?)(?=\\r?\\n___[A-Z_]+___|$)`))
  assert.ok(m, `section ${name} missing`)
  return m[1].trim()
}

const code = section('SANDBOXED_JS_FOR_SERVER')

/** Run the client once for a request; returns what it did. */
function run({ method = 'POST', path = '/trackr/wp', body = '', headers = {}, data = { path: '/trackr/wp' } } = {}) {
  const seen = { claimed: false, events: [], status: null, body: null, headers: {}, returned: false }
  const apis = {
    claimRequest: () => { seen.claimed = true },
    getRequestPath: () => path,
    getRequestMethod: () => method,
    getRequestBody: () => body,
    getRequestHeader: name => headers[name.toLowerCase()],
    getType: v => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v),
    JSON: { parse: s => { try { return JSON.parse(s) } catch { return undefined } }, stringify: JSON.stringify },
    runContainer: (event, onComplete) => { seen.events.push(event); onComplete() },
    returnResponse: () => { seen.returned = true },
    setResponseBody: b => { seen.body = b },
    setResponseStatus: s => { seen.status = s },
    setResponseHeader: (k, v) => { seen.headers[k] = v },
  }
  const required = new Set()
  const req = (name) => {
    required.add(name)
    if (!(name in apis)) throw new Error(`require('${name}') is not stubbed`)
    return apis[name]
  }
  new Function('require', 'data', code)(req, data)
  return { ...seen, required }
}

const purchaseBody = {
  event: 'purchase',
  event_id: 'purchase_1234',
  ecommerce: {
    transaction_id: '1234', value: 2440, currency: 'BDT', tax: 0, shipping: 60,
    items: [{ item_id: '15', item_name: 'Panjabi', price: 2380, quantity: 1 }],
  },
  user_data: {
    billing_email: 'buyer@example.com', billing_phone: '8801711000000',
    billing_first_name: 'Rahim', billing_last_name: 'Uddin', billing_city: 'Dhaka',
    billing_postcode: '1207', billing_country: 'BD',
  },
  cookies: { _fbp: 'fb.1.1700000000000.123', _fbc: 'fb.1.1700000000000.abc', _ga: 'GA1.1.111.222' },
  client_id: '111.222',
  user_agent: 'Mozilla/5.0 (test)',
  ip: '103.4.145.2',
  page_location: 'https://shop.example.com/checkout/order-received/1234/',
}

const cases = {
  'a purchase body maps to one purchase event and answers 200 ok'() {
    const r = run({ body: JSON.stringify(purchaseBody) })
    assert.equal(r.claimed, true)
    assert.equal(r.events.length, 1)
    const e = r.events[0]
    assert.equal(e.event_name, 'purchase')
    assert.equal(e.event_id, 'purchase_1234')
    assert.equal(e.transaction_id, '1234')
    assert.equal(e.value, 2440)
    assert.equal(e.currency, 'BDT')
    assert.deepEqual(e.items, purchaseBody.ecommerce.items)
    assert.equal(e.shipping, 60)
    assert.equal(e.user_data.email_address, 'buyer@example.com')
    assert.equal(e.user_data.phone_number, '8801711000000')
    assert.deepEqual(e.user_data.address, { first_name: 'Rahim', last_name: 'Uddin', city: 'Dhaka', postal_code: '1207', country: 'BD' })
    assert.equal(e['x-fb-ck-fbp'], 'fb.1.1700000000000.123')
    assert.equal(e['x-fb-ck-fbc'], 'fb.1.1700000000000.abc')
    assert.equal(e.ip_override, '103.4.145.2')
    assert.equal(e.user_agent, 'Mozilla/5.0 (test)')
    assert.equal(e.client_id, '111.222')
    assert.equal(e.page_location, purchaseBody.page_location)
    assert.equal(r.status, 200)
    assert.equal(r.body, '{"ok":true}')
    assert.equal(r.returned, true)
  },
  'plain email and phone keys are read when billing_ keys are missing'() {
    const body = { ...purchaseBody, user_data: { email: 'a@example.com', phone: '8801811000000', first_name: 'A' } }
    const e = run({ body: JSON.stringify(body) }).events[0]
    assert.equal(e.user_data.email_address, 'a@example.com')
    assert.equal(e.user_data.phone_number, '8801811000000')
    assert.equal(e.user_data.address.first_name, 'A')
  },
  'a GET on the path is not claimed'() {
    const r = run({ method: 'GET', body: JSON.stringify(purchaseBody) })
    assert.equal(r.claimed, false)
    assert.equal(r.events.length, 0)
    assert.equal(r.returned, false)
  },
  'a POST on another path is not claimed'() {
    const r = run({ path: '/g/collect', body: JSON.stringify(purchaseBody) })
    assert.equal(r.claimed, false)
    assert.equal(r.events.length, 0)
  },
  'the path parameter is respected'() {
    const r = run({ path: '/hooks/wc', data: { path: '/hooks/wc' }, body: JSON.stringify(purchaseBody) })
    assert.equal(r.claimed, true)
    assert.equal(r.events.length, 1)
  },
  'invalid JSON answers 400 and runs nothing'() {
    const r = run({ body: '{not json' })
    assert.equal(r.claimed, true)
    assert.equal(r.events.length, 0)
    assert.equal(r.status, 400)
    assert.equal(r.returned, true)
  },
  'a body without an event answers 400'() {
    const r = run({ body: JSON.stringify({ ecommerce: {} }) })
    assert.equal(r.status, 400)
    assert.equal(r.events.length, 0)
  },
  'order_completed and order_paid map to purchase'() {
    for (const event of ['order_completed', 'order_paid']) {
      const e = run({ body: JSON.stringify({ ...purchaseBody, event }) }).events[0]
      assert.equal(e.event_name, 'purchase', event)
      assert.equal(e.trackr_wp_event, event)
    }
  },
  'a refund stays a refund'() {
    const e = run({ body: JSON.stringify({ ...purchaseBody, event: 'refund', event_id: 'refund_1234' }) }).events[0]
    assert.equal(e.event_name, 'refund')
    assert.equal(e.event_id, 'refund_1234')
  },
  'every API the code requires has a server permission'() {
    const r = run({ body: JSON.stringify(purchaseBody) })
    const perms = JSON.parse(section('SERVER_PERMISSIONS')).map(p => p.instance.key.publicId)
    const needs = {
      claimRequest: 'read_request', getRequestPath: 'read_request', getRequestMethod: 'read_request',
      getRequestBody: 'read_request', getRequestHeader: 'read_request', runContainer: 'run_container',
      returnResponse: 'return_response', setResponseBody: 'access_response',
      setResponseStatus: 'access_response', setResponseHeader: 'access_response',
    }
    for (const api of r.required) if (needs[api]) assert.ok(perms.includes(needs[api]), `${api} needs ${needs[api]}`)
  },
  'the template file has its sections and a path parameter defaulting to /trackr/wp'() {
    const info = JSON.parse(section('INFO'))
    assert.equal(info.type, 'CLIENT')
    assert.deepEqual(info.containerContexts, ['SERVER'])
    const params = JSON.parse(section('TEMPLATE_PARAMETERS'))
    assert.equal(params.find(p => p.name === 'path')?.defaultValue, '/trackr/wp')
    assert.ok(section('TESTS').includes('scenarios'))
  },
}

let failed = 0
for (const [name, fn] of Object.entries(cases)) {
  try { fn(); console.log(`ok   ${name}`) } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split('\n')[0]}`) }
}
console.log(`${Object.keys(cases).length - failed}/${Object.keys(cases).length} passed`)
process.exit(failed ? 1 : 0)

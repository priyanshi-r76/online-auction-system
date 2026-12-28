const { test } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/app');

test('register, sell, bid and protect maximums', async t => {
  const app = await createApp(':memory:');
  const server = app.listen(0);
  t.after(() => { server.close(); app.close(); });
  const call = async (url, body, cookie = '') => {
    const res = await fetch(`http://localhost:${server.address().port}/api${url}`, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-requested-with': 'auction', cookie } });
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
  };
  const join = async name => (await call('/register', { name, email: `${name}@x.test`, password: 'password123' })).cookie;
  const seller = await join('seller'), asha = await join('asha'), ravi = await join('ravi');
  const item = { title: 'Vase', start: 100000, step: 10000, hours: 1 };
  assert.equal((await call('/auctions', item)).status, 401);
  assert.equal((await call('/auctions', item, seller)).status, 201);
  assert.equal((await call('/auctions/1/bids', { max: 200000 }, seller)).status, 403);
  await call('/auctions/1/bids', { max: 300000 }, asha);
  const second = await call('/auctions/1/bids', { max: 200000 }, ravi);
  assert.equal(second.data.price, 210000);
  assert.equal(second.data.leading, false);
  assert.ok(!JSON.stringify(second.data).includes('300000'));
  assert.deepEqual((await call('/log/verify')).data, { ok: true, count: 2 });
  app.db.exec('UPDATE bids SET max = max + 1 WHERE id = 1');
  assert.equal((await call('/log/verify')).data.brokenAt, 1);
  for (let i = 0; i < 5; i++) await call('/login', { email: 'asha@x.test', password: 'wrong' });
  assert.equal((await call('/login', { email: 'asha@x.test', password: 'password123' })).status, 429);
});

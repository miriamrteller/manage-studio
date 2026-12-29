/**
 * The slow line in front of the timed builds: a page's files must all arrive, whole and in order,
 * only later. Chrome's own "slow network" sometimes lost some, and a page stayed blank.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import { test } from 'node:test';
import { slowLine } from './speed-compare.mjs';

const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));

test('many connections at once each get everything, after the distance and at the speed', async () => {
  const sent = randomBytes(300_000);
  const site = net.createServer({ allowHalfOpen: true }, (s) => { s.resume(); s.on('end', () => s.end(sent)); });
  const line = slowLine(await listen(site), { away: 20, down: 1000, up: 500 });
  const port = await listen(line);
  const visit = () =>
    new Promise((done, fail) => {
      const from = Date.now();
      const got = [];
      let first;
      const visitor = net.connect({ host: '127.0.0.1', port, allowHalfOpen: true });
      visitor.on('data', (d) => { first ??= Date.now() - from; got.push(d); });
      visitor.on('end', () => done({ got: Buffer.concat(got), first, all: Date.now() - from }));
      visitor.on('error', fail);
      visitor.end('hello');
    });
  const visits = await Promise.all(Array.from({ length: 20 }, visit));
  for (const { got, first, all } of visits) {
    assert.ok(got.equals(sent));
    assert.ok(first >= 38, `first bytes after ${first} ms`);
    assert.ok(all >= 330, `all of it after ${all} ms`);
  }
  site.close();
  line.close();
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const helperPath = path.join(__dirname, '..', 'native', 'SysHelper.exe');

test('SysHelper snapshot exposes the expected monitoring shape', { skip: process.platform !== 'win32' }, () => {
  const stdout = execFileSync(helperPath, ['snapshot'], {
    timeout: 8_000,
    encoding: 'utf8',
    windowsHide: true,
  });
  const line = String(stdout).trim().split(/\r?\n/).filter(Boolean).pop();
  const snapshot = JSON.parse(line);

  assert.equal(typeof snapshot.now, 'number');
  assert.ok(snapshot.memory && Number.isFinite(snapshot.memory.total) && snapshot.memory.total > 0);
  assert.ok(Number.isFinite(snapshot.memory.percent));
  assert.ok(snapshot.disk && snapshot.disk.root && Number.isFinite(snapshot.disk.percent));
  assert.ok(Array.isArray(snapshot.windows));
  assert.ok(Array.isArray(snapshot.running));
  assert.ok(Number.isFinite(Number(snapshot.cpu)));
  assert.ok(Number.isFinite(Number(snapshot.idleMs)));
  if (snapshot.active) {
    assert.equal(typeof snapshot.active.name, 'string');
    assert.equal(typeof snapshot.active.title, 'string');
  }
});

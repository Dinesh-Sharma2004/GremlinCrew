import test from 'node:test';
import assert from 'node:assert/strict';
import dispatch from '../src/dispatch.js';

test('morning collection', () => assert.equal(dispatch(10), 'today'));
test('closed desk', () => assert.equal(dispatch(19), 'tomorrow'));

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { preview } from '../client/preview.ts';

test('AC-02 distinguishes preview, empty fields, zero and invalid operands', () => {
  assert.equal(preview('cartons', '2', '3', 12), 27);
  assert.equal(preview('cartons', '', '', 12), null);
  assert.equal(preview('cartons', '0', '', 12), 0);
  assert.equal(preview('cartons', '-1', '', 12), null);
  assert.equal(preview('cartons', '1.5', '', 12), null);
});

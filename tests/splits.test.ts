import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan_split_changes } from '../lib/split-utils'

test('existing splits are updated in place, never recreated', () => {
  assert.deepEqual(
    plan_split_changes(['a', 'b'], [{ id: 'a', name: 'Sam ', amount: '12.5' }, { id: 'b', name: 'Alex', amount: '3' }]),
    { remove: [], insert: [], update: [
      { id: 'a', person_name: 'Sam', amount_owed: 12.5 },
      { id: 'b', person_name: 'Alex', amount_owed: 3 },
    ] }
  )
})

test('added people are inserted; removed or blank ones are deleted', () => {
  assert.deepEqual(
    plan_split_changes(['a', 'b'], [{ id: 'a', name: ' ', amount: '5' }, { name: 'New', amount: '7' }, { name: '', amount: '' }]),
    { remove: ['a', 'b'], update: [], insert: [{ person_name: 'New', amount_owed: 7 }] }
  )
})

test('a missing amount is rejected before anything is saved', () => {
  assert.throws(() => plan_split_changes([], [{ name: 'Sam', amount: '' }]), /amount for Sam/)
})

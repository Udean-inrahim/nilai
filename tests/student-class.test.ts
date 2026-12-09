import assert from 'node:assert/strict'
import test from 'node:test'
import { findClassByName, gradeLevelForClass } from '../src/lib/student-class.ts'

test('matches class names without case or surrounding-space differences', () => {
  assert.equal(findClassByName([{ id: '1', name: 'X-2' }], ' x-2 ')?.id, '1')
})

test('uses leading roman grade for new class and defaults when absent', () => {
  assert.equal(gradeLevelForClass('XI IPA 1'), 'XI')
  assert.equal(gradeLevelForClass('Kelas Sore'), 'X')
})

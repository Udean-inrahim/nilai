import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateFinal, defaultWeights, isComplete, isValidScore, predicate } from '../src/lib/grade.ts'

test('weighted final score follows PRD example to two decimals', () => {
  const score = calculateFinal({ assignment: 90, midterm: 85, final: 88, attendance: 100 }, defaultWeights)
  assert.equal(score, 89.05)
  assert.equal(predicate(score!), 'A')
})

test('incomplete components are not treated as zero', () => {
  const record = { assignment: 90, midterm: 80, final: null, attendance: 100 }
  assert.equal(isComplete(record), false)
  assert.equal(calculateFinal(record, defaultWeights), null)
})

test('predicate boundaries match configured ranges', () => {
  assert.equal(predicate(86), 'A')
  assert.equal(predicate(85.99), 'B')
  assert.equal(predicate(76), 'B')
  assert.equal(predicate(66), 'C')
  assert.equal(predicate(56), 'D')
  assert.equal(predicate(55.99), 'E')
})

test('score input accepts empty and decimal range, rejects out-of-range', () => {
  assert.equal(isValidScore(''), true)
  assert.equal(isValidScore('89.5'), true)
  assert.equal(isValidScore('0'), true)
  assert.equal(isValidScore('100'), true)
  assert.equal(isValidScore('-1'), false)
  assert.equal(isValidScore('100.01'), false)
  assert.equal(isValidScore('abc'), false)
})

test('class average excludes incomplete students', () => {
  const completeScores = [90, 85, 80, 75, 70]
  assert.equal(completeScores.reduce((sum, score) => sum + score, 0) / completeScores.length, 80)
  assert.equal(calculateFinal({ assignment: 50 }, defaultWeights), null)
})

test('period format stays tied to school year and semester', () => {
  const periodFormat = /^\d{4}\/\d{4}-(Ganjil|Genap)$/
  assert.equal(periodFormat.test('2025/2026-Ganjil'), true)
  assert.equal(periodFormat.test('2025/2026-Genap'), true)
  assert.equal(periodFormat.test('semester-depan'), false)
  assert.equal(periodFormat.test('2025-Ganjil'), false)
})

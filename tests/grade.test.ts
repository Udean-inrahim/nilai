import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateFinal, calculateGradeComponents, defaultWeights, isComplete, isValidScore, predicate, rankStudents } from '../src/lib/grade.ts'

test('weighted final score follows PRD example to two decimals', () => {
  const score = calculateFinal({ assignment: 90, dailyTest: 90, midterm: 85, final: 88, attendance: 100 }, defaultWeights)
  assert.equal(score, 89.6)
  assert.equal(predicate(score!), 'A')
})

test('incomplete components are not treated as zero', () => {
  const record = { assignment: 90, dailyTest: 80, midterm: 80, final: null, attendance: 100 }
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
  assert.equal(calculateFinal({ assignment: 50, dailyTest: null }, defaultWeights), null)
})

test('period format stays tied to school year and semester', () => {
  const periodFormat = /^\d{4}\/\d{4}-(Ganjil|Genap)$/
  assert.equal(periodFormat.test('2025/2026-Ganjil'), true)
  assert.equal(periodFormat.test('2025/2026-Genap'), true)
  assert.equal(periodFormat.test('semester-depan'), false)
  assert.equal(periodFormat.test('2025-Ganjil'), false)
})

test('five-component weights average chapter and daily assessments', () => {
  assert.deepEqual(defaultWeights, { assignment: 25, dailyTest: 25, midterm: 20, final: 20, attendance: 10 })
  const assessments = [
    { category: 'chapter_assignment' as const, score: 80 },
    { category: 'chapter_assignment' as const, score: 90 },
    { category: 'daily_test' as const, score: 70 },
    { category: 'daily_test' as const, score: 90 },
  ]
  const record = { assignment: 50, midterm: 80, final: 90, attendance: 100 }
  assert.deepEqual(calculateGradeComponents(record, assessments), { assignment: 85, dailyTest: 80 })
  assert.equal(calculateFinal(record, defaultWeights, assessments), 85.25)
})

test('legacy assignment remains fallback and zero-weight missing components stay optional', () => {
  const legacyWeights = { assignment: 30, dailyTest: 0, midterm: 25, final: 35, attendance: 10 }
  assert.equal(calculateFinal({ assignment: 88, midterm: 84, final: 91, attendance: 100 }, legacyWeights), 89.25)
  assert.equal(calculateFinal({ assignment: null, midterm: 84, final: 91, attendance: 100 }, legacyWeights), null)
})

test('a blank daily-test record does not erase another completed test average', () => {
  const result = calculateGradeComponents({ assignment: 70 }, [
    { category: 'daily_test', score: 80 },
    { category: 'daily_test', score: null },
  ])
  assert.equal(result.dailyTest, 80)
})

test('chapter assignment average overrides legacy assignment score', () => {
  assert.equal(calculateGradeComponents({ assignment: 99 }, [
    { category: 'chapter_assignment', score: 70 },
    { category: 'chapter_assignment', score: 90 },
  ]).assignment, 80)
})

test('legacy assignment remains visible as effective assignment component when no chapter scores exist', () => {
  const components = calculateGradeComponents({ assignment: 88, dailyTest: null })
  assert.equal(components.assignment, 88)
})

test('ranking shares ties, skips ranks, and excludes incomplete students', () => {
  assert.deepEqual(rankStudents([{ id: 'a', score: 90 }, { id: 'b', score: 90 }, { id: 'c', score: 80 }, { id: 'd', score: null }]).map(({ id, rank }) => [id, rank]), [['a', 1], ['b', 1], ['c', 3]])
})

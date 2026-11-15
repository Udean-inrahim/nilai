import type { GradeRecord, ScoreKey, Weights } from '../types'

export const scoreKeys: ScoreKey[] = ['assignment', 'midterm', 'final', 'attendance']

export const defaultWeights: Weights = {
  assignment: 30,
  midterm: 25,
  final: 35,
  attendance: 10,
}

export function isComplete(record: GradeRecord): boolean {
  return scoreKeys.every((key) => {
    const score = record[key]
    return score !== null && score !== undefined && Number.isFinite(score)
  })
}

export function calculateFinal(record: GradeRecord, weights: Weights): number | null {
  if (!isComplete(record)) return null
  const weightedTotal = scoreKeys.reduce(
    (sum, key) => sum + (record[key] as number) * weights[key],
    0,
  )
  return Math.round(weightedTotal) / 100
}

export function predicate(score: number): 'A' | 'B' | 'C' | 'D' | 'E' {
  if (score >= 86) return 'A'
  if (score >= 76) return 'B'
  if (score >= 66) return 'C'
  if (score >= 56) return 'D'
  return 'E'
}

export function formatScore(value: number | null): string {
  if (value === null) return '-'
  return value.toLocaleString('id-ID', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })
}

export function isValidScore(value: string): boolean {
  if (value.trim() === '') return true
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number <= 100
}

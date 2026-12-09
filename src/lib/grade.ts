import type { AssessmentCategory, AssessmentRecord, GradeRecord, ScoreKey, Weights } from '../types'

export const scoreKeys: ScoreKey[] = ['assignment', 'dailyTest', 'midterm', 'final', 'attendance']

export const defaultWeights: Weights = {
  assignment: 25,
  dailyTest: 25,
  midterm: 20,
  final: 20,
  attendance: 10,
}

export function calculateGradeComponents(record: GradeRecord, assessments: Pick<AssessmentRecord, 'category' | 'score'>[] = []): Pick<GradeRecord, 'assignment' | 'dailyTest'> {
  const average = (category: AssessmentCategory) => {
    const scores = assessments.filter((item) => item.category === category && item.score !== null).map((item) => item.score as number)
    return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null
  }
  return { assignment: average('chapter_assignment') ?? record.assignment ?? null, dailyTest: average('daily_test') ?? record.dailyTest ?? null }
}

export function rankStudents<T extends { id: string; score: number | null }>(students: T[]): (T & { rank: number })[] {
  const ranked = students.filter((student): student is T & { score: number } => student.score !== null).sort((a, b) => b.score - a.score)
  let previousScore: number | null = null
  let previousRank = 0
  return ranked.map((student, index) => {
    const rank = student.score === previousScore ? previousRank : index + 1
    previousScore = student.score
    previousRank = rank
    return { ...student, rank }
  })
}

export function isComplete(record: GradeRecord, weights: Weights = defaultWeights): boolean {
  return scoreKeys.every((key) => {
    const score = record[key]
    if (weights[key] === 0) return score === null || score === undefined || Number.isFinite(score)
    return score !== null && score !== undefined && Number.isFinite(score)
  })
}

export function calculateFinal(record: GradeRecord, weights: Weights, assessments: Pick<AssessmentRecord, 'category' | 'score'>[] = []): number | null {
  const components: GradeRecord = { dailyTest: null, ...record, ...calculateGradeComponents(record, assessments) }
  if (weights.assignment === 0 && components.assignment == null) components.assignment = 0
  if (weights.dailyTest === 0 && (components.dailyTest === null || components.dailyTest === undefined)) components.dailyTest = 0
  if (weights.midterm === 0 && components.midterm == null) components.midterm = 0
  if (weights.final === 0 && components.final == null) components.final = 0
  if (weights.attendance === 0 && components.attendance == null) components.attendance = 0
  if (!isComplete(components, weights)) return null
  const weightedTotal = scoreKeys.reduce(
    (sum, key) => sum + (components[key] ?? 0) * weights[key],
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
  if (value === null || value === undefined) return '-'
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

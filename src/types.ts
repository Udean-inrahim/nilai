export type Page = 'dashboard' | 'nilai' | 'siswa' | 'kelas' | 'laporan'
export type ScoreKey = 'assignment' | 'dailyTest' | 'midterm' | 'final' | 'attendance'
export type Weights = Record<ScoreKey, number>
export type GradeRecord = Partial<Record<ScoreKey, number | null>>
export type AssessmentCategory = 'chapter_assignment' | 'daily_test'
export interface AssessmentRecord {
  id: string
  studentId: string
  subjectId: string
  period: string
  category: AssessmentCategory
  label: string
  score: number | null
}

export interface SchoolClass {
  id: string
  name: string
  grade: string
  year: string
}

export interface Subject {
  id: string
  name: string
  classId: string
  weights: Weights
}

export interface Student {
  id: string
  nis: string
  name: string
  gender: string
  classId: string
  status: string
}

export interface Store {
  classes: SchoolClass[]
  subjects: Subject[]
  students: Student[]
  grades: Record<string, GradeRecord>
  assessments: AssessmentRecord[]
}

export interface AuthUser {
  id: string
  name: string
  email: string
}

export interface AuthSession {
  token: string
  user: AuthUser
}

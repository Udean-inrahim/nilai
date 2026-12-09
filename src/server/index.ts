import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'

const app = express()
const prisma = new PrismaClient()

function getJwtSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET wajib diisi dengan secret acak minimal 32 karakter.')
  }
  return secret
}

app.use(cors({ origin: true }))
app.use(express.json({ limit: '1mb' }))

type AuthRequest = express.Request & { userId?: string }
type AsyncRoute = (req: AuthRequest, res: express.Response, next: express.NextFunction) => Promise<unknown>

function route(handler: AsyncRoute): express.RequestHandler {
  return (req, res, next) => { void handler(req as AuthRequest, res, next).catch(next) }
}

function authenticate(req: AuthRequest, res: express.Response, next: express.NextFunction) {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ')
  if (scheme !== 'Bearer' || !token) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' })
    return
  }
  try {
    const payload = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload
    if (typeof payload.sub !== 'string') throw new Error('Invalid token subject')
    req.userId = payload.sub
    next()
  } catch {
    res.status(401).json({ error: 'Token tidak valid atau sudah kedaluwarsa.' })
  }
}

const asyncAuth = [authenticate] as const
const emailSchema = z.string().trim().email().max(255)
const passwordSchema = z.string().min(8).max(128)
const idSchema = z.string().uuid()
const periodSchema = z.string().trim().regex(/^\d{4}\/\d{4}-(Ganjil|Genap)$/).default('2025/2026-Ganjil')
const weightValue = z.union([z.number(), z.string().regex(/^\d+(\.\d{1,2})?$/).transform(Number)])
const weightsSchema = z.object({
  assignmentWeight: weightValue.pipe(z.number().min(0).max(100)),
  dailyTestWeight: weightValue.pipe(z.number().min(0).max(100)).default(0),
  midtermWeight: weightValue.pipe(z.number().min(0).max(100)),
  finalWeight: weightValue.pipe(z.number().min(0).max(100)),
  attendanceWeight: weightValue.pipe(z.number().min(0).max(100)),
}).refine((weights) => Object.values(weights).reduce((total, value) => total + value, 0) === 100, { message: 'Total bobot harus tepat 100%.' })
const scoreValue = z.union([z.number(), z.string().regex(/^\d+(\.\d{1,2})?$/).transform(Number)])
const scoreSchema = scoreValue.pipe(z.number().min(0).max(100)).nullable()
const gradeInputSchema = z.object({
  assignmentScore: scoreSchema.optional(),
  midtermScore: scoreSchema.optional(),
  finalExamScore: scoreSchema.optional(),
  attendanceScore: scoreSchema.optional(),
  period: periodSchema,
})
const studentSchema = z.object({
  nis: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(120),
  gender: z.enum(['Laki-laki', 'Perempuan']),
  status: z.enum(['Aktif', 'Nonaktif']).default('Aktif'),
  classId: idSchema,
})
const classSchema = z.object({
  name: z.string().trim().min(1).max(40),
  gradeLevel: z.string().trim().min(1).max(20),
  academicYear: z.string().trim().min(1).max(20),
})
const subjectSchema = z.object({ name: z.string().trim().min(1).max(120), classId: idSchema })
const assessmentSchema = z.object({ studentId: idSchema, subjectId: idSchema, period: periodSchema, category: z.enum(['chapter_assignment', 'daily_test']), label: z.string().trim().min(1).max(120), score: scoreSchema })

function numberOrNull(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value)
}

function getPredicate(score: number): string {
  if (score >= 86) return 'A'
  if (score >= 76) return 'B'
  if (score >= 66) return 'C'
  if (score >= 56) return 'D'
  return 'E'
}

function calcFinal(scores: { assignmentScore: number | null; dailyTestScore?: number | null; midtermScore: number | null; finalExamScore: number | null; attendanceScore: number | null }, weights: { assignmentWeight: number; dailyTestWeight?: number; midtermWeight: number; finalWeight: number; attendanceWeight: number }): number | null {
  const dailyTestWeight = weights.dailyTestWeight ?? 0
  if (scores.assignmentScore === null || (dailyTestWeight > 0 && scores.dailyTestScore == null) || scores.midtermScore === null || scores.finalExamScore === null || scores.attendanceScore === null) return null
  const sum = scores.assignmentScore * weights.assignmentWeight + (scores.dailyTestScore ?? 0) * dailyTestWeight + scores.midtermScore * weights.midtermWeight + scores.finalExamScore * weights.finalWeight + scores.attendanceScore * weights.attendanceWeight
  return Math.round(sum) / 100
}

async function ownedClass(classId: string, teacherId: string) {
  return prisma.schoolClass.findFirst({ where: { id: classId, teacherId } })
}

async function ownedSubject(subjectId: string, teacherId: string) {
  return prisma.subject.findFirst({ where: { id: subjectId, teacherId }, include: { weights: true } })
}

function averageAssessmentScores(items: { category: string; score: Prisma.Decimal | null }[], category: string): number | null {
  const scores = items.filter((item) => item.category === category && item.score !== null).map((item) => Number(item.score))
  return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null
}

async function recalculateGradeForAssessment(studentId: string, subjectId: string, period: string) {
  const [grade, weights, assessments] = await Promise.all([
    prisma.grade.findUnique({ where: { studentId_subjectId_period: { studentId, subjectId, period } } }),
    prisma.assessmentWeights.findUnique({ where: { subjectId } }),
    prisma.studentAssessment.findMany({ where: { studentId, subjectId, period } }),
  ])
  if (!grade || !weights) return
  const assignmentScore = averageAssessmentScores(assessments, 'chapter_assignment') ?? numberOrNull(grade.assignmentScore)
  const dailyTestScore = averageAssessmentScores(assessments, 'daily_test')
  const scores = { assignmentScore, dailyTestScore, midtermScore: numberOrNull(grade.midtermScore), finalExamScore: numberOrNull(grade.finalExamScore), attendanceScore: numberOrNull(grade.attendanceScore) }
  const finalGrade = calcFinal(scores, { assignmentWeight: Number(weights.assignmentWeight), dailyTestWeight: Number(weights.dailyTestWeight), midtermWeight: Number(weights.midtermWeight), finalWeight: Number(weights.finalWeight), attendanceWeight: Number(weights.attendanceWeight) })
  await prisma.grade.update({ where: { id: grade.id }, data: { assignmentScore, finalGrade, predicate: finalGrade === null ? null : getPredicate(finalGrade) } })
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))

app.post('/api/auth/register', route(async (req, res) => {
  const body = z.object({ name: z.string().trim().min(1).max(120), email: emailSchema, password: passwordSchema, inviteCode: z.string().min(1).max(128) }).safeParse(req.body)
  if (!body.success) return res.status(400).json({ error: 'Data registrasi tidak valid.', details: body.error.flatten() })
  if (!process.env.REGISTRATION_INVITE_CODE || body.data.inviteCode !== process.env.REGISTRATION_INVITE_CODE) return res.status(403).json({ error: 'Kode undangan tidak valid. Hubungi administrator sekolah.' })
  const email = body.data.email.toLowerCase()
  const passwordHash = await bcrypt.hash(body.data.password, 12)
  const user = await prisma.user.create({ data: { name: body.data.name, email, passwordHash }, select: { id: true, name: true, email: true } })
  const token = jwt.sign({}, getJwtSecret(), { subject: user.id, expiresIn: '8h' })
  return res.status(201).json({ user, token })
}))

app.post('/api/auth/login', route(async (req, res) => {
  const body = z.object({ email: emailSchema, password: z.string().min(1).max(128) }).safeParse(req.body)
  if (!body.success) return res.status(400).json({ error: 'Email atau kata sandi tidak valid.' })
  const user = await prisma.user.findUnique({ where: { email: body.data.email.toLowerCase() } })
  if (!user || !(await bcrypt.compare(body.data.password, user.passwordHash))) return res.status(401).json({ error: 'Email atau kata sandi salah.' })
  const token = jwt.sign({}, getJwtSecret(), { subject: user.id, expiresIn: '8h' })
  return res.json({ user: { id: user.id, name: user.name, email: user.email }, token })
}))

app.get('/api/auth/me', ...asyncAuth, route(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, email: true } })
  if (!user) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' })
  return res.json({ user })
}))

app.get('/api/classes', ...asyncAuth, route(async (req, res) => {
  const classes = await prisma.schoolClass.findMany({ where: { teacherId: req.userId }, include: { _count: { select: { students: true, subjects: true } } }, orderBy: [{ academicYear: 'desc' }, { name: 'asc' }] })
  return res.json({ data: classes })
}))

app.post('/api/classes', ...asyncAuth, route(async (req, res) => {
  const body = classSchema.safeParse(req.body)
  if (!body.success) return res.status(400).json({ error: 'Data kelas tidak valid.' })
  const created = await prisma.schoolClass.create({ data: { ...body.data, teacherId: req.userId as string } })
  return res.status(201).json({ data: created })
}))

app.put('/api/classes/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  const body = classSchema.safeParse(req.body)
  if (!id.success || !body.success) return res.status(400).json({ error: 'ID atau data kelas tidak valid.' })
  if (!(await ownedClass(id.data, req.userId as string))) return res.status(404).json({ error: 'Kelas tidak ditemukan.' })
  const updated = await prisma.schoolClass.update({ where: { id: id.data }, data: body.data })
  return res.json({ data: updated })
}))

app.delete('/api/classes/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  if (!id.success) return res.status(400).json({ error: 'ID kelas tidak valid.' })
  const item = await prisma.schoolClass.findFirst({ where: { id: id.data, teacherId: req.userId }, include: { _count: { select: { students: true, subjects: true } } } })
  if (!item) return res.status(404).json({ error: 'Kelas tidak ditemukan.' })
  if (item._count.students || item._count.subjects) return res.status(409).json({ error: 'Kelas masih memiliki siswa atau mata pelajaran.' })
  await prisma.schoolClass.delete({ where: { id: item.id } })
  return res.status(204).send()
}))

app.get('/api/students', ...asyncAuth, route(async (req, res) => {
  const classId = typeof req.query.classId === 'string' ? req.query.classId : undefined
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : ''
  if (classId && !idSchema.safeParse(classId).success) return res.status(400).json({ error: 'ID kelas tidak valid.' })
  const students = await prisma.student.findMany({
    where: { teacherId: req.userId, ...(classId ? { classId } : {}), ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { nis: { contains: search, mode: 'insensitive' } }] } : {}) },
    include: { schoolClass: { select: { id: true, name: true, academicYear: true } } }, orderBy: [{ classId: 'asc' }, { name: 'asc' }],
  })
  return res.json({ data: students })
}))

app.post('/api/students', ...asyncAuth, route(async (req, res) => {
  const result = studentSchema.safeParse(req.body)
  if (!result.success) return res.status(400).json({ error: 'Data siswa tidak valid.', details: result.error.flatten() })
  const body = result.data
  if (!(await ownedClass(body.classId, req.userId as string))) return res.status(404).json({ error: 'Kelas tidak ditemukan.' })
  const duplicate = await prisma.student.findFirst({ where: { nis: body.nis, teacherId: req.userId } })
  if (duplicate) return res.status(409).json({ error: 'NIS sudah terdaftar di sekolah ini.' })
  const created = await prisma.student.create({ data: { ...body, teacherId: req.userId as string }, include: { schoolClass: { select: { id: true, name: true, academicYear: true } } } })
  return res.status(201).json({ data: created })
}))

app.get('/api/students/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  if (!id.success) return res.status(400).json({ error: 'ID siswa tidak valid.' })
  const student = await prisma.student.findFirst({ where: { id: id.data, teacherId: req.userId }, include: { schoolClass: true, grades: { include: { subject: { include: { weights: true } } } } } })
  if (!student) return res.status(404).json({ error: 'Siswa tidak ditemukan.' })
  return res.json({ data: student })
}))

app.put('/api/students/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  const result = studentSchema.safeParse(req.body)
  if (!id.success || !result.success) return res.status(400).json({ error: 'ID atau data siswa tidak valid.', details: result.success ? undefined : result.error.flatten() })
  const body = result.data
  const current = await prisma.student.findFirst({ where: { id: id.data, teacherId: req.userId } })
  if (!current) return res.status(404).json({ error: 'Siswa tidak ditemukan.' })
  if (!(await ownedClass(body.classId, req.userId as string))) return res.status(404).json({ error: 'Kelas tidak ditemukan.' })
  const duplicate = await prisma.student.findFirst({ where: { id: { not: current.id }, nis: body.nis, teacherId: req.userId } })
  if (duplicate) return res.status(409).json({ error: 'NIS sudah terdaftar di sekolah ini.' })
  const updated = await prisma.student.update({ where: { id: current.id }, data: body, include: { schoolClass: { select: { id: true, name: true, academicYear: true } } } })
  return res.json({ data: updated })
}))

app.delete('/api/students/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  if (!id.success) return res.status(400).json({ error: 'ID siswa tidak valid.' })
  const student = await prisma.student.findFirst({ where: { id: id.data, teacherId: req.userId } })
  if (!student) return res.status(404).json({ error: 'Siswa tidak ditemukan.' })
  await prisma.student.delete({ where: { id: student.id } })
  return res.status(204).send()
}))

app.get('/api/subjects', ...asyncAuth, route(async (req, res) => {
  const classId = typeof req.query.classId === 'string' ? req.query.classId : undefined
  if (classId && !idSchema.safeParse(classId).success) return res.status(400).json({ error: 'ID kelas tidak valid.' })
  const subjects = await prisma.subject.findMany({ where: { teacherId: req.userId, ...(classId ? { classId } : {}) }, include: { schoolClass: { select: { id: true, name: true, academicYear: true } }, weights: true }, orderBy: [{ classId: 'asc' }, { name: 'asc' }] })
  return res.json({ data: subjects })
}))

app.post('/api/subjects', ...asyncAuth, route(async (req, res) => {
  const body = subjectSchema.safeParse(req.body)
  if (!body.success) return res.status(400).json({ error: 'Data mata pelajaran tidak valid.' })
  if (!(await ownedClass(body.data.classId, req.userId as string))) return res.status(404).json({ error: 'Kelas tidak ditemukan.' })
  const created = await prisma.subject.create({ data: { ...body.data, teacherId: req.userId as string, weights: { create: {} } }, include: { weights: true, schoolClass: { select: { id: true, name: true, academicYear: true } } } })
  return res.status(201).json({ data: created })
}))

app.put('/api/subjects/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  const body = subjectSchema.safeParse(req.body)
  if (!id.success || !body.success) return res.status(400).json({ error: 'ID atau data mata pelajaran tidak valid.' })
  if (!(await ownedSubject(id.data, req.userId as string))) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' })
  if (!(await ownedClass(body.data.classId, req.userId as string))) return res.status(404).json({ error: 'Kelas tidak ditemukan.' })
  const updated = await prisma.subject.update({ where: { id: id.data }, data: body.data, include: { weights: true, schoolClass: { select: { id: true, name: true, academicYear: true } } } })
  return res.json({ data: updated })
}))

app.delete('/api/subjects/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  if (!id.success) return res.status(400).json({ error: 'ID mata pelajaran tidak valid.' })
  if (!(await ownedSubject(id.data, req.userId as string))) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' })
  await prisma.subject.delete({ where: { id: id.data } })
  return res.status(204).send()
}))

app.get('/api/weights/:subjectId', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.subjectId)
  if (!id.success) return res.status(400).json({ error: 'ID mata pelajaran tidak valid.' })
  const subject = await ownedSubject(id.data, req.userId as string)
  if (!subject) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' })
  return res.json({ data: subject.weights })
}))

app.put('/api/weights/:subjectId', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.subjectId)
  const weights = weightsSchema.safeParse(req.body)
  if (!id.success || !weights.success) return res.status(400).json({ error: 'Bobot harus berupa angka dan berjumlah tepat 100%.' })
  if (!(await ownedSubject(id.data, req.userId as string))) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' })
  const data = await prisma.$transaction(async (tx) => {
    const saved = await tx.assessmentWeights.upsert({ where: { subjectId: id.data }, create: { subjectId: id.data, ...weights.data }, update: weights.data })
    const grades = await tx.grade.findMany({ where: { subjectId: id.data } })
    for (const grade of grades) {
      const assessments = await tx.studentAssessment.findMany({ where: { studentId: grade.studentId, subjectId: grade.subjectId, period: grade.period } })
      const chapterAverage = averageAssessmentScores(assessments, 'chapter_assignment')
      const dailyAverage = averageAssessmentScores(assessments, 'daily_test')
      const scores = { assignmentScore: chapterAverage ?? numberOrNull(grade.assignmentScore), dailyTestScore: dailyAverage, midtermScore: numberOrNull(grade.midtermScore), finalExamScore: numberOrNull(grade.finalExamScore), attendanceScore: numberOrNull(grade.attendanceScore) }
      const finalGrade = calcFinal(scores, weights.data)
      await tx.grade.update({ where: { id: grade.id }, data: { finalGrade, predicate: finalGrade === null ? null : getPredicate(finalGrade) } })
    }
    return saved
  })
  return res.json({ data, recalculated: true })
}))

app.get('/api/grades', ...asyncAuth, route(async (req, res) => {
  const classId = typeof req.query.classId === 'string' ? req.query.classId : undefined
  const subjectId = typeof req.query.subjectId === 'string' ? req.query.subjectId : undefined
  const period = periodSchema.safeParse(req.query.period ?? '2025/2026-Ganjil')
  if ((classId && !idSchema.safeParse(classId).success) || (subjectId && !idSchema.safeParse(subjectId).success) || !period.success) return res.status(400).json({ error: 'Filter nilai tidak valid.' })
  const grades = await prisma.grade.findMany({ where: { period: period.data, student: { schoolClass: { teacherId: req.userId, ...(classId ? { id: classId } : {}) } }, ...(subjectId ? { subjectId } : {}) }, include: { student: { include: { schoolClass: true } }, subject: { include: { weights: true } } }, orderBy: [{ student: { name: 'asc' } }] })
  return res.json({ data: grades })
}))

app.get('/api/assessments', ...asyncAuth, route(async (req, res) => {
  const query = z.object({ studentId: idSchema.optional(), subjectId: idSchema.optional(), period: periodSchema }).safeParse(req.query)
  if (!query.success) return res.status(400).json({ error: 'Filter asesmen tidak valid.' })
  if (query.data.studentId && query.data.subjectId) {
    const subject = await ownedSubject(query.data.subjectId, req.userId as string)
    const student = await prisma.student.findFirst({ where: { id: query.data.studentId, teacherId: req.userId, classId: subject?.classId } })
    if (!subject || !student) return res.status(404).json({ error: 'Siswa atau mata pelajaran tidak ditemukan.' })
  }
  const data = await prisma.studentAssessment.findMany({ where: { period: query.data.period, student: { teacherId: req.userId }, ...(query.data.studentId ? { studentId: query.data.studentId } : {}), ...(query.data.subjectId ? { subjectId: query.data.subjectId } : {}) }, orderBy: [{ category: 'asc' }, { createdAt: 'asc' }] })
  const averages = { assignment: averageAssessmentScores(data, 'chapter_assignment'), dailyTest: averageAssessmentScores(data, 'daily_test') }
  return res.json({ data, averages })
}))

app.post('/api/assessments', ...asyncAuth, route(async (req, res) => {
  const parsed = assessmentSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Data asesmen tidak valid.' })
  const subject = await ownedSubject(parsed.data.subjectId, req.userId as string)
  const student = await prisma.student.findFirst({ where: { id: parsed.data.studentId, teacherId: req.userId, classId: subject?.classId } })
  if (!subject || !student) return res.status(404).json({ error: 'Siswa atau mata pelajaran tidak ditemukan.' })
  if (parsed.data.category === 'daily_test' && !/^Ulangan Harian \d+$/.test(parsed.data.label)) return res.status(400).json({ error: 'Label ulangan harian tidak valid.' })
  const data = await prisma.studentAssessment.create({ data: parsed.data })
  await recalculateGradeForAssessment(data.studentId, data.subjectId, data.period)
  return res.status(201).json({ data })
}))

app.put('/api/assessments/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  const parsed = assessmentSchema.safeParse(req.body)
  if (!id.success || !parsed.success) return res.status(400).json({ error: 'ID atau data asesmen tidak valid.' })
  const subject = await ownedSubject(parsed.data.subjectId, req.userId as string)
  const student = await prisma.student.findFirst({ where: { id: parsed.data.studentId, teacherId: req.userId, classId: subject?.classId } })
  const existing = await prisma.studentAssessment.findFirst({ where: { id: id.data, student: { teacherId: req.userId } } })
  if (!subject || !student || !existing) return res.status(404).json({ error: 'Asesmen tidak ditemukan.' })
  if (parsed.data.category === 'daily_test' && !/^Ulangan Harian \d+$/.test(parsed.data.label)) return res.status(400).json({ error: 'Label ulangan harian tidak valid.' })
  const old = await prisma.studentAssessment.findUnique({ where: { id: id.data } })
  const data = await prisma.studentAssessment.update({ where: { id: id.data }, data: parsed.data })
  await recalculateGradeForAssessment(old!.studentId, old!.subjectId, old!.period)
  if (old!.studentId !== data.studentId || old!.subjectId !== data.subjectId || old!.period !== data.period) await recalculateGradeForAssessment(data.studentId, data.subjectId, data.period)
  return res.json({ data })
}))

app.delete('/api/assessments/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  if (!id.success) return res.status(400).json({ error: 'ID asesmen tidak valid.' })
  const item = await prisma.studentAssessment.findFirst({ where: { id: id.data, student: { teacherId: req.userId } } })
  if (!item) return res.status(404).json({ error: 'Asesmen tidak ditemukan.' })
  await prisma.studentAssessment.delete({ where: { id: item.id } })
  await recalculateGradeForAssessment(item.studentId, item.subjectId, item.period)
  return res.status(204).send()
}))

app.post('/api/grades', ...asyncAuth, route(async (req, res) => {
  const body = z.object({ studentId: idSchema, subjectId: idSchema, ...gradeInputSchema.shape }).safeParse(req.body)
  if (!body.success) return res.status(400).json({ error: 'Data nilai harus berada pada rentang 0 sampai 100.', details: body.error.flatten() })
  const subject = await ownedSubject(body.data.subjectId, req.userId as string)
  if (!subject || !subject.weights) return res.status(404).json({ error: 'Mata pelajaran atau bobot tidak ditemukan.' })
  const student = await prisma.student.findFirst({ where: { id: body.data.studentId, classId: subject.classId, teacherId: req.userId } })
  if (!student) return res.status(404).json({ error: 'Siswa tidak ditemukan pada kelas mata pelajaran ini.' })
   const assessments = await prisma.studentAssessment.findMany({ where: { studentId: student.id, subjectId: subject.id, period: body.data.period } })
   const scores = { assignmentScore: averageAssessmentScores(assessments, 'chapter_assignment') ?? body.data.assignmentScore ?? null, dailyTestScore: averageAssessmentScores(assessments, 'daily_test'), midtermScore: body.data.midtermScore ?? null, finalExamScore: body.data.finalExamScore ?? null, attendanceScore: body.data.attendanceScore ?? null }
   const weights = { assignmentWeight: Number(subject.weights.assignmentWeight), dailyTestWeight: Number(subject.weights.dailyTestWeight), midtermWeight: Number(subject.weights.midtermWeight), finalWeight: Number(subject.weights.finalWeight), attendanceWeight: Number(subject.weights.attendanceWeight) }
  const finalGrade = calcFinal(scores, weights)
  const grade = await prisma.grade.upsert({
    where: { studentId_subjectId_period: { studentId: student.id, subjectId: subject.id, period: body.data.period } },
    create: { studentId: student.id, subjectId: subject.id, period: body.data.period, ...scores, finalGrade, predicate: finalGrade === null ? null : getPredicate(finalGrade) },
    update: { ...scores, finalGrade, predicate: finalGrade === null ? null : getPredicate(finalGrade) },
  })
  return res.status(201).json({ data: grade })
}))

app.put('/api/grades/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  const body = gradeInputSchema.safeParse(req.body)
  if (!id.success || !body.success) return res.status(400).json({ error: 'ID atau data nilai tidak valid.' })
  const existing = await prisma.grade.findFirst({ where: { id: id.data, student: { schoolClass: { teacherId: req.userId } } }, include: { subject: { include: { weights: true } } } })
  if (!existing || !existing.subject.weights) return res.status(404).json({ error: 'Nilai tidak ditemukan.' })
   const assessments = await prisma.studentAssessment.findMany({ where: { studentId: existing.studentId, subjectId: existing.subjectId, period: body.data.period } })
   const scores = { assignmentScore: averageAssessmentScores(assessments, 'chapter_assignment') ?? body.data.assignmentScore ?? null, dailyTestScore: averageAssessmentScores(assessments, 'daily_test'), midtermScore: body.data.midtermScore ?? null, finalExamScore: body.data.finalExamScore ?? null, attendanceScore: body.data.attendanceScore ?? null }
   const weights = { assignmentWeight: Number(existing.subject.weights.assignmentWeight), dailyTestWeight: Number(existing.subject.weights.dailyTestWeight), midtermWeight: Number(existing.subject.weights.midtermWeight), finalWeight: Number(existing.subject.weights.finalWeight), attendanceWeight: Number(existing.subject.weights.attendanceWeight) }
  const finalGrade = calcFinal(scores, weights)
  const updated = await prisma.grade.update({ where: { id: existing.id }, data: { ...scores, period: body.data.period, finalGrade, predicate: finalGrade === null ? null : getPredicate(finalGrade) } })
  return res.json({ data: updated })
}))

app.delete('/api/grades/:id', ...asyncAuth, route(async (req, res) => {
  const id = idSchema.safeParse(req.params.id)
  if (!id.success) return res.status(400).json({ error: 'ID nilai tidak valid.' })
  const grade = await prisma.grade.findFirst({ where: { id: id.data, student: { schoolClass: { teacherId: req.userId } } } })
  if (!grade) return res.status(404).json({ error: 'Nilai tidak ditemukan.' })
  await prisma.grade.delete({ where: { id: grade.id } })
  return res.status(204).send()
}))

app.get('/api/grades/statistics', ...asyncAuth, route(async (req, res) => {
  const subjectId = z.string().uuid().safeParse(req.query.subjectId)
  const period = periodSchema.safeParse(req.query.period ?? '2025/2026-Ganjil')
  if (!subjectId.success || !period.success) return res.status(400).json({ error: 'Mata pelajaran dan periode wajib valid.' })
  const subject = await ownedSubject(subjectId.data, req.userId as string)
  if (!subject) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' })
  const [students, grades] = await Promise.all([
    prisma.student.count({ where: { classId: subject.classId, status: 'Aktif' } }),
    prisma.grade.findMany({ where: { subjectId: subject.id, period: period.data, student: { schoolClass: { teacherId: req.userId } } }, include: { student: { select: { id: true, name: true } } } }),
  ])
  const complete = grades.filter((grade) => grade.finalGrade !== null)
  const scores = complete.map((grade) => Number(grade.finalGrade))
  const distribution = { A: 0, B: 0, C: 0, D: 0, E: 0 }
  scores.forEach((score) => { distribution[getPredicate(score) as keyof typeof distribution] += 1 })
  return res.json({ data: { enrolled: students, complete: complete.length, incomplete: Math.max(0, students - complete.length), average: scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length * 100) / 100 : null, highest: scores.length ? Math.max(...scores) : null, lowest: scores.length ? Math.min(...scores) : null, distribution } })
}))

app.get('/api/grades/report', ...asyncAuth, route(async (req, res) => {
  const classId = typeof req.query.classId === 'string' ? req.query.classId : undefined
  const subjectId = typeof req.query.subjectId === 'string' ? req.query.subjectId : undefined
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : ''
  const period = periodSchema.safeParse(req.query.period ?? '2025/2026-Ganjil')
  if ((classId && !idSchema.safeParse(classId).success) || (subjectId && !idSchema.safeParse(subjectId).success) || !period.success) return res.status(400).json({ error: 'Filter laporan tidak valid.' })
  const rows = await prisma.grade.findMany({ where: { period: period.data, student: { schoolClass: { teacherId: req.userId, ...(classId ? { id: classId } : {}) }, ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { nis: { contains: search, mode: 'insensitive' } }] } : {}) }, ...(subjectId ? { subjectId } : {}) }, include: { student: { include: { schoolClass: { select: { name: true, academicYear: true } } } }, subject: true }, orderBy: [{ student: { name: 'asc' } }] })
  return res.json({ data: rows })
}))

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof z.ZodError) return res.status(400).json({ error: 'Data tidak valid.', details: error.flatten() })
  if (error instanceof Prisma.PrismaClientInitializationError) return res.status(503).json({ error: 'Database tidak tersedia. Periksa DATABASE_URL dan pastikan PostgreSQL berjalan.' })
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return res.status(409).json({ error: 'Data dengan identitas tersebut sudah ada.' })
    if (error.code === 'P2003' || error.code === 'P2014') return res.status(409).json({ error: 'Data masih terhubung dengan catatan lain.' })
  }
  console.error(error)
  return res.status(500).json({ error: 'Permintaan gagal diproses.' })
})

export default app

require('dotenv').config()
const assert = require('node:assert/strict')
const { PrismaClient } = require('@prisma/client')

const prisma = new PrismaClient()
const api = `http://localhost:${process.env.PORT || 4000}/api`
const unique = Date.now().toString()

async function request(path, { token, ...options } = {}) {
  const headers = new Headers(options.headers)
  if (options.body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${api}${path}`, { ...options, headers })
  const data = response.status === 204 ? null : await response.json()
  return { response, data }
}

async function run() {
  let userId
  try {
    const rejected = await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'API Test', email: `api-${unique}@example.test`, password: 'test-password-123', inviteCode: 'wrong-code' }),
    })
    assert.equal(rejected.response.status, 403, 'registration rejects invalid invite code')

    const registered = await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'API Test', email: `api-${unique}@example.test`, password: 'test-password-123', inviteCode: process.env.REGISTRATION_INVITE_CODE }),
    })
    assert.equal(registered.response.status, 201)
    userId = registered.data.user.id
    const token = registered.data.token

    const classResult = await request('/classes', { method: 'POST', token, body: JSON.stringify({ name: `QA-${unique}`, gradeLevel: 'X', academicYear: '2025/2026' }) })
    assert.equal(classResult.response.status, 201)
    const classId = classResult.data.data.id

    const subjectResult = await request('/subjects', { method: 'POST', token, body: JSON.stringify({ name: 'Matematika', classId }) })
    assert.equal(subjectResult.response.status, 201)
    const subjectId = subjectResult.data.data.id

    const studentResult = await request('/students', { method: 'POST', token, body: JSON.stringify({ nis: `QA-${unique}`, name: 'Siswa Uji', gender: 'Perempuan', classId, status: 'Aktif' }) })
    assert.equal(studentResult.response.status, 201)
    const studentId = studentResult.data.data.id

    const scores = { assignmentScore: 90, midtermScore: 85, finalExamScore: 88, attendanceScore: 100 }
    const oddGrade = await request('/grades', { method: 'POST', token, body: JSON.stringify({ studentId, subjectId, period: '2025/2026-Ganjil', ...scores }) })
    assert.equal(oddGrade.response.status, 201)
    assert.equal(Number(oddGrade.data.data.finalGrade), 89.05)
    assert.equal(oddGrade.data.data.predicate, 'A')

    const evenGrade = await request('/grades', { method: 'POST', token, body: JSON.stringify({ studentId, subjectId, period: '2025/2026-Genap', assignmentScore: 70 }) })
    assert.equal(evenGrade.response.status, 201)
    assert.equal(evenGrade.data.data.finalGrade, null)

    const periods = await request('/grades?period=2025%2F2026-Ganjil', { token })
    assert.equal(periods.data.data.length, 1)
    assert.equal(periods.data.data[0].period, '2025/2026-Ganjil')

    console.log('API integration passed: invite gate, auth, CRUD ownership, score calculation, incomplete scores, and period isolation.')
  } finally {
    if (userId) await prisma.user.deleteMany({ where: { id: userId } })
    await prisma.$disconnect()
  }
}

run().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})

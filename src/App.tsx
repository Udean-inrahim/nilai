import { useEffect, useMemo, useRef, useState } from 'react'
import { calculateFinal, calculateGradeComponents, defaultWeights, formatScore, isValidScore, predicate, rankStudents, scoreKeys } from './lib/grade'
import { findClassByName, gradeLevelForClass } from './lib/student-class'
import { apiRequest, getSession, saveSession } from './lib/api'
import type { AssessmentRecord, AuthSession, GradeRecord, Page, ScoreKey, Store, Subject, Weights } from './types'

const storageKey = 'edugrade-demo-v1'
const apiEnabled = import.meta.env.VITE_API_ENABLED === 'true'
type StudentDraft = { id: string; name: string; nis: string; classId: string; gender: string; status: string }
const seed: Store = {
  classes: [
    { id: 'c10a', name: 'X-A', grade: 'X', year: '2025/2026' },
    { id: 'c10b', name: 'X-B', grade: 'X', year: '2025/2026' },
    { id: 'c11a', name: 'XI-A', grade: 'XI', year: '2025/2026' },
  ],
  subjects: [
    { id: 'sub-math', name: 'Matematika', classId: 'c10a', weights: { ...defaultWeights } },
    { id: 'sub-bio', name: 'Biologi', classId: 'c10a', weights: { ...defaultWeights } },
    { id: 'sub-ind', name: 'Bahasa Indonesia', classId: 'c10b', weights: { ...defaultWeights } },
    { id: 'sub-his', name: 'Sejarah', classId: 'c11a', weights: { ...defaultWeights } },
  ],
  students: [
    { id: 's1', nis: '251001', name: 'Aditya Pranata', gender: 'Laki-laki', classId: 'c10a', status: 'Aktif' },
    { id: 's2', nis: '251002', name: 'Anisa Putri', gender: 'Perempuan', classId: 'c10a', status: 'Aktif' },
    { id: 's3', nis: '251003', name: 'Bagas Mahendra', gender: 'Laki-laki', classId: 'c10a', status: 'Aktif' },
    { id: 's4', nis: '251004', name: 'Citra Lestari', gender: 'Perempuan', classId: 'c10a', status: 'Aktif' },
    { id: 's5', nis: '251005', name: 'Dimas Saputra', gender: 'Laki-laki', classId: 'c10a', status: 'Aktif' },
    { id: 's6', nis: '251006', name: 'Fajar Ramadhan', gender: 'Laki-laki', classId: 'c10b', status: 'Aktif' },
    { id: 's7', nis: '251007', name: 'Intan Permata', gender: 'Perempuan', classId: 'c10b', status: 'Aktif' },
    { id: 's8', nis: '251008', name: 'Nadia Safitri', gender: 'Perempuan', classId: 'c11a', status: 'Aktif' },
  ],
  grades: {
    's1:sub-math:2025/2026-Ganjil': { assignment: 88, midterm: 84, final: 91, attendance: 100 },
    's2:sub-math:2025/2026-Ganjil': { assignment: 96, midterm: 89, final: 93, attendance: 98 },
    's3:sub-math:2025/2026-Ganjil': { assignment: 73, midterm: 68, final: 75, attendance: 90 },
    's4:sub-math:2025/2026-Ganjil': { assignment: 82, midterm: 78, final: 86, attendance: 100 },
    's5:sub-math:2025/2026-Ganjil': { assignment: 61, midterm: 57, final: null, attendance: 80 },
    's6:sub-ind:2025/2026-Ganjil': { assignment: 85, midterm: 87, final: 83, attendance: 96 },
    's7:sub-ind:2025/2026-Ganjil': { assignment: 93, midterm: null, final: null, attendance: 100 },
    's8:sub-his:2025/2026-Ganjil': { assignment: 77, midterm: 82, final: 80, attendance: 94 },
  },
  assessments: [],
}

function loadStore(): Store {
  try {
    const saved = localStorage.getItem(storageKey)
    if (!saved) return structuredClone(seed)
    const parsed = JSON.parse(saved) as Store
    if (!Array.isArray(parsed.classes) || !Array.isArray(parsed.subjects) || !Array.isArray(parsed.students) || !parsed.grades) return structuredClone(seed)
    const migratedGrades: Store['grades'] = {}
    Object.entries(parsed.grades).forEach(([key, value]) => {
      const parts = key.split(':')
      migratedGrades[parts.length === 2 ? `${key}:2025/2026-Ganjil` : key] = value
    })
    parsed.grades = migratedGrades
    parsed.assessments = Array.isArray(parsed.assessments) ? parsed.assessments : []
    const subjects = parsed.subjects.map((subject) => ({ ...subject, weights: { ...subject.weights, dailyTest: subject.weights?.dailyTest ?? 0 } }))
    return { ...parsed, subjects, assessments: Array.isArray(parsed.assessments) ? parsed.assessments : [] }
  } catch {
    return structuredClone(seed)
  }
}

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
}

function gradeKey(studentId: string, subjectId: string, period = '2025/2026-Ganjil') {
  return `${studentId}:${subjectId}:${period}`
}

function App() {
  const [store, setStore] = useState<Store>(loadStore)
  const [assessmentLoading, setAssessmentLoading] = useState(false)
  const [session, setSession] = useState<AuthSession | null>(getSession)
  const [authBusy, setAuthBusy] = useState(false)
  const [authMessage, setAuthMessage] = useState('')
  const [apiLoading, setApiLoading] = useState(apiEnabled && Boolean(getSession()))
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [page, setPage] = useState<Page>((location.hash.slice(1) as Page) || 'dashboard')
  const [classId, setClassId] = useState('c10a')
  const [subjectId, setSubjectId] = useState('sub-math')
  const [period, setPeriod] = useState('2025/2026-Ganjil')
  const [reportClass, setReportClass] = useState('all')
  const [reportSubject, setReportSubject] = useState('all')
  const [query, setQuery] = useState('')
  const [toast, setToast] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [weightOpen, setWeightOpen] = useState(false)
  const [weightDraft, setWeightDraft] = useState<Weights>({ ...defaultWeights })
  const [studentDialog, setStudentDialog] = useState(false)
  const [assessmentStudentId, setAssessmentStudentId] = useState<string | null>(null)
  const [studentDraft, setStudentDraft] = useState<StudentDraft>({ id: '', name: '', nis: '', classId: '', gender: 'Perempuan', status: 'Aktif' })
  const gradeSaveTimers = useRef<Record<string, number>>({})

  useEffect(() => {
    if (apiEnabled && session) return
    try { localStorage.setItem(storageKey, JSON.stringify(store)) }
    catch { setToast('Perubahan gagal disimpan di browser.') }
  }, [store, session])

  useEffect(() => {
    if (!apiEnabled || !session) return
    let cancelled = false
    async function loadRemoteData() {
      setApiLoading(true)
      try {
        await apiRequest('/auth/me')
        const [classesResponse, subjectsResponse, studentsResponse, gradesResponse, assessmentsResponse] = await Promise.all([
          apiRequest<{ data: { id: string; name: string; gradeLevel: string; academicYear: string }[] }>('/classes'),
          apiRequest<{ data: { id: string; name: string; classId: string; weights: { assignmentWeight: number; dailyTestWeight?: number; midtermWeight: number; finalWeight: number; attendanceWeight: number } | null }[] }>('/subjects'),
          apiRequest<{ data: { id: string; nis: string; name: string; gender: string; status: string; classId: string }[] }>('/students'),
          apiRequest<{ data: { studentId: string; subjectId: string; period: string; assignmentScore: number | null; midtermScore: number | null; finalExamScore: number | null; attendanceScore: number | null }[] }>(`/grades?period=${encodeURIComponent(period)}`),
          apiRequest<{ data: AssessmentRecord[] }>(`/assessments?period=${encodeURIComponent(period)}`),
        ])
        if (cancelled) return
        const remoteGrades: Store['grades'] = {}
        gradesResponse.data.forEach((grade) => {
          remoteGrades[gradeKey(grade.studentId, grade.subjectId, grade.period)] = {
            assignment: grade.assignmentScore === null ? null : Number(grade.assignmentScore),
            midterm: grade.midtermScore === null ? null : Number(grade.midtermScore),
            final: grade.finalExamScore === null ? null : Number(grade.finalExamScore),
            attendance: grade.attendanceScore === null ? null : Number(grade.attendanceScore),
          }
        })
        setStore({
          classes: classesResponse.data.map((item) => ({ id: item.id, name: item.name, grade: item.gradeLevel, year: item.academicYear })),
          subjects: subjectsResponse.data.map((item) => ({ id: item.id, name: item.name, classId: item.classId, weights: item.weights ? { assignment: Number(item.weights.assignmentWeight), dailyTest: Number(item.weights.dailyTestWeight ?? 0), midterm: Number(item.weights.midtermWeight), final: Number(item.weights.finalWeight), attendance: Number(item.weights.attendanceWeight) } : { ...defaultWeights } })),
          students: studentsResponse.data,
          grades: remoteGrades,
          assessments: assessmentsResponse.data,
        })
        const firstClass = classesResponse.data[0]
        if (firstClass) {
          setClassId(firstClass.id)
          const firstSubject = subjectsResponse.data.find((subject) => subject.classId === firstClass.id)
          setSubjectId(firstSubject?.id ?? '')
        }
      } catch (error) {
        if (!cancelled) {
          setAuthMessage(error instanceof Error ? error.message : 'Gagal memuat data API.')
          if (error instanceof Error && error.message.includes('Token')) { saveSession(null); setSession(null) }
        }
      } finally {
        if (!cancelled) setApiLoading(false)
      }
    }
    void loadRemoteData()
    return () => { cancelled = true }
  }, [session, period])

  useEffect(() => {
    if (!apiEnabled || !session || !subjectId) return
    let cancelled = false
    setAssessmentLoading(true)
    apiRequest<{ data: AssessmentRecord[] }>(`/assessments?subjectId=${encodeURIComponent(subjectId)}&period=${encodeURIComponent(period)}`)
      .then(({ data }) => { if (!cancelled) setStore((current) => ({ ...current, assessments: [...current.assessments.filter((item) => item.subjectId !== subjectId || item.period !== period), ...data] })) })
      .catch((error) => { if (!cancelled) setToast(error instanceof Error ? error.message : 'Asesmen gagal dimuat.') })
      .finally(() => { if (!cancelled) setAssessmentLoading(false) })
    return () => { cancelled = true }
  }, [session, subjectId, period])

  useEffect(() => {
    if (!store.classes.length) return
    const selectedClass = store.classes.find((item) => item.id === classId) ?? store.classes[0]
    if (selectedClass.id !== classId) setClassId(selectedClass.id)
    const subjectsForClass = store.subjects.filter((subject) => subject.classId === selectedClass.id)
    if (subjectsForClass.length && !subjectsForClass.some((subject) => subject.id === subjectId)) setSubjectId(subjectsForClass[0].id)
    if (!subjectsForClass.length && subjectId) setSubjectId('')
  }, [store.classes, store.subjects, classId, subjectId])

  useEffect(() => {
    const onHash = () => {
      const next = location.hash.slice(1) as Page
      if (['dashboard', 'nilai', 'siswa', 'kelas', 'laporan'].includes(next)) setPage(next)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 2800)
    return () => window.clearTimeout(timer)
  }, [toast])

  const activeSubject = store.subjects.find((subject) => subject.id === subjectId)
  const classSubjects = store.subjects.filter((subject) => subject.classId === classId)
  const studentsInClass = (id: string) => store.students.filter((student) => student.classId === id)
  const className = (id: string) => store.classes.find((item) => item.id === id)?.name ?? 'Kelas dihapus'
  const recordFor = (studentId: string, subject: Subject): GradeRecord => store.grades[gradeKey(studentId, subject.id, period)] ?? {}

  const dashboardSubject = store.subjects.find((subject) => subject.id === subjectId && subject.classId === classId) ?? classSubjects[0]
  const dashboardRows = dashboardSubject ? studentsInClass(classId).map((student) => { const record = recordFor(student.id, dashboardSubject); const assessments = store.assessments.filter((item) => item.studentId === student.id && item.subjectId === dashboardSubject.id && item.period === period); return { student, record, score: calculateFinal(record, dashboardSubject.weights, assessments) } }) : []
  const completeRows = dashboardRows.filter((row) => row.score !== null)
  const classRankings = store.students.filter((student) => student.classId === classId).map((student) => {
    const scores = classSubjects.map((subject) => {
      const record = recordFor(student.id, subject)
      const assessments = store.assessments.filter((item) => item.studentId === student.id && item.subjectId === subject.id && item.period === period)
      return calculateFinal(record, subject.weights, assessments)
    }).filter((score): score is number => score !== null)
    return { student, average: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null }
  }).filter((row): row is { student: Store['students'][number]; average: number } => row.average !== null).sort((a, b) => b.average - a.average)
  const rankedStudents = rankStudents(classRankings.map(({ student, average }) => ({ id: student.id, student, score: average })))
  const average = completeRows.length ? completeRows.reduce((sum, row) => sum + (row.score ?? 0), 0) / completeRows.length : null
  const highest = [...completeRows].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0]
  const incomplete = dashboardRows.filter((row) => row.score === null)
  const distribution = ['A', 'B', 'C', 'D', 'E'].map((mark) => ({ mark, count: completeRows.filter((row) => predicate(row.score ?? 0) === mark).length }))
  const maxCount = Math.max(1, ...distribution.map((item) => item.count))

  const gradeStudents = useMemo(() => studentsInClass(classId).filter((student) => `${student.name} ${student.nis}`.toLowerCase().includes(query.toLowerCase())), [store.students, classId, query])
  const reportRows = useMemo(() => {
    const rows = store.students.flatMap((student) => {
      if (reportClass !== 'all' && student.classId !== reportClass) return []
      if (!`${student.name} ${student.nis}`.toLowerCase().includes(query.toLowerCase())) return []
      return store.subjects.filter((subject) => subject.classId === student.classId && (reportSubject === 'all' || subject.id === reportSubject)).map((subject) => {
        const record = store.grades[gradeKey(student.id, subject.id, period)] ?? {}
        const assessments = store.assessments.filter((item) => item.studentId === student.id && item.subjectId === subject.id && item.period === period)
        const components = calculateGradeComponents(record, assessments)
    return { student, subject, record: { ...record, ...components }, score: calculateFinal(record, subject.weights, assessments) }
      })
    })
    return rows.sort((a, b) => a.student.name.localeCompare(b.student.name, 'id'))
  }, [store, reportClass, reportSubject, query, period])

  function navigate(next: Page) {
    setPage(next)
    setMenuOpen(false)
    location.hash = next
  }

  async function submitAuth(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAuthBusy(true)
    setAuthMessage('')
    const form = new FormData(event.currentTarget)
    const body: Record<string, string> = {
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
    }
    if (authMode === 'register') {
      body.name = String(form.get('name') ?? '')
      body.inviteCode = String(form.get('inviteCode') ?? '')
    }
    try {
      const result = await apiRequest<AuthSession>(`/auth/${authMode}`, { method: 'POST', body: JSON.stringify(body) }, null)
      saveSession(result)
      setSession(result)
      setAuthMessage('')
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : 'Autentikasi gagal.')
    } finally {
      setAuthBusy(false)
    }
  }

  function logout() {
    saveSession(null)
    setSession(null)
    setStore(structuredClone(seed))
  }

  function updateGrade(studentId: string, key: ScoreKey, raw: string) {
    if (key === 'dailyTest') return
    if (!isValidScore(raw)) return
    if (apiEnabled && session) {
      const id = gradeKey(studentId, subjectId, period)
      const updated = { ...store.grades[id], [key]: raw === '' ? null : Number(raw) }
      setStore((current) => {
        return { ...current, grades: { ...current.grades, [id]: updated } }
      })
      window.clearTimeout(gradeSaveTimers.current[id])
      gradeSaveTimers.current[id] = window.setTimeout(() => {
        const apiKeys: Partial<Record<ScoreKey, string>> = { assignment: 'assignmentScore', midterm: 'midtermScore', final: 'finalExamScore', attendance: 'attendanceScore' }
        const apiRecord = Object.fromEntries(scoreKeys.filter((scoreKey) => apiKeys[scoreKey]).map((scoreKey) => [apiKeys[scoreKey] as string, updated[scoreKey] ?? null]))
        void apiRequest('/grades', { method: 'POST', body: JSON.stringify({ studentId, subjectId, period, ...apiRecord }) }).catch((error) => setToast(error instanceof Error ? error.message : 'Nilai gagal disimpan.'))
      }, 450)
      return
    }
    setStore((current) => {
      const id = gradeKey(studentId, subjectId, period)
      return { ...current, grades: { ...current.grades, [id]: { ...current.grades[id], [key]: raw === '' ? null : Number(raw) } } }
    })
  }

  async function saveAssessment(assessment: Omit<AssessmentRecord, 'id'> & { id?: string }) {
    if (!isValidScore(assessment.score === null ? '' : String(assessment.score))) return
    try {
      let saved: AssessmentRecord = { ...assessment, id: assessment.id ?? crypto.randomUUID() }
      if (apiEnabled && session) {
        const { id, ...body } = assessment
        const response = await apiRequest<{ data: AssessmentRecord }>(id ? `/assessments/${id}` : '/assessments', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) })
        saved = response.data
      }
      setStore((current) => ({ ...current, assessments: [...current.assessments.filter((item) => item.id !== saved.id), saved] }))
      setToast('Nilai asesmen disimpan.')
    } catch (error) { setToast(error instanceof Error ? error.message : 'Nilai asesmen gagal disimpan.') }
  }

  async function deleteAssessment(id: string) {
    if (!confirm('Hapus nilai asesmen ini?')) return
    try {
      if (apiEnabled && session) await apiRequest(`/assessments/${id}`, { method: 'DELETE' })
      setStore((current) => ({ ...current, assessments: current.assessments.filter((item) => item.id !== id) }))
      setToast('Nilai asesmen dihapus.')
    } catch (error) { setToast(error instanceof Error ? error.message : 'Nilai asesmen gagal dihapus.') }
  }

  function openStudentForm(studentId = '') {
    const student = store.students.find((item) => item.id === studentId)
    const validClassId = store.classes.some((item) => item.id === classId) ? classId : store.classes[0]?.id ?? ''
    setStudentDraft(student ? { id: student.id, name: student.name, nis: student.nis, classId: store.classes.find((item) => item.id === student.classId)?.name ?? '', gender: student.gender, status: student.status } : { id: '', name: '', nis: '', classId: store.classes.find((item) => item.id === validClassId)?.name ?? '', gender: 'Perempuan', status: 'Aktif' })
    setStudentDialog(true)
  }

  async function saveStudent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const draft = { ...studentDraft, name: studentDraft.name.trim(), nis: studentDraft.nis.trim(), classId: studentDraft.classId.trim() }
    if (store.students.some((student) => student.id !== draft.id && student.nis.toLowerCase() === draft.nis.toLowerCase())) { setToast('NIS sudah digunakan siswa lain.'); return }
    if (!draft.classId) { setToast('Isi nama kelas terlebih dahulu.'); return }
    try {
      let targetClass = findClassByName(store.classes, draft.classId)
      if (!targetClass && draft.id) { setToast('Pilih kelas yang tersedia saat mengubah siswa.'); return }
      if (apiEnabled && session) {
        if (!targetClass) {
          const { data } = await apiRequest<{ data: { id: string; name: string; gradeLevel: string; academicYear: string } }>('/classes', { method: 'POST', body: JSON.stringify({ name: draft.classId, gradeLevel: gradeLevelForClass(draft.classId), academicYear: '2025/2026' }) })
          targetClass = { id: data.id, name: data.name }
          setStore((current) => ({ ...current, classes: [...current.classes, { id: data.id, name: data.name, grade: data.gradeLevel, year: data.academicYear }] }))
        }
        const path = draft.id ? `/students/${draft.id}` : '/students'
        const result = await apiRequest<{ data: Store['students'][number] }>(path, { method: draft.id ? 'PUT' : 'POST', body: JSON.stringify({ name: draft.name, nis: draft.nis, classId: targetClass.id, gender: draft.gender, status: draft.status }) })
        setStore((current) => ({ ...current, students: draft.id ? current.students.map((student) => student.id === draft.id ? result.data : student) : [...current.students, result.data] }))
      } else if (draft.id) {
        if (!targetClass) return
        const targetClassId = targetClass.id
        setStore((current) => ({ ...current, students: current.students.map((student) => student.id === draft.id ? { ...student, ...draft, classId: targetClassId } : student) }))
      } else {
        if (!targetClass) {
          targetClass = { id: crypto.randomUUID(), name: draft.classId }
          setStore((current) => ({ ...current, classes: [...current.classes, { id: targetClass!.id, name: targetClass!.name, grade: gradeLevelForClass(draft.classId), year: '2025/2026' }] }))
        }
        setStore((current) => ({ ...current, students: [...current.students, { ...draft, classId: targetClass!.id, id: crypto.randomUUID() }] }))
      }
      setStudentDialog(false)
      setToast(draft.id ? 'Data siswa diperbarui.' : 'Siswa ditambahkan.')
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Data siswa gagal disimpan.')
    }
  }

  function addClass() {
    const name = prompt('Nama kelas, contoh X-4')?.trim()
    if (!name) return
    if (store.classes.some((item) => item.name.toLowerCase() === name.toLowerCase())) { setToast('Nama kelas sudah ada.'); return }
    const grade = gradeLevelForClass(name)
    if (apiEnabled && session) {
      void apiRequest<{ data: { id: string; name: string; gradeLevel: string; academicYear: string } }>('/classes', { method: 'POST', body: JSON.stringify({ name, gradeLevel: grade, academicYear: '2025/2026' }) }).then(({ data }) => { setStore((current) => ({ ...current, classes: [...current.classes, { id: data.id, name: data.name, grade: data.gradeLevel, year: data.academicYear }] })); setToast('Kelas ditambahkan.') }).catch((error) => setToast(error instanceof Error ? error.message : 'Kelas gagal disimpan.'))
      return
    }
    setStore((current) => ({ ...current, classes: [...current.classes, { id: crypto.randomUUID(), name, grade, year: '2025/2026' }] }))
    setToast('Kelas ditambahkan.')
  }

  function editClass(classId: string) {
    const item = store.classes.find((entry) => entry.id === classId)
    if (!item) return
    const name = prompt('Nama kelas', item.name)?.trim()
    if (!name) return
    if (store.classes.some((entry) => entry.id !== classId && entry.name.toLowerCase() === name.toLowerCase())) { setToast('Nama kelas sudah ada.'); return }
    if (apiEnabled && session) {
      void apiRequest(`/classes/${classId}`, { method: 'PUT', body: JSON.stringify({ name, gradeLevel: item.grade, academicYear: item.year }) }).then(() => { setStore((current) => ({ ...current, classes: current.classes.map((entry) => entry.id === classId ? { ...entry, name } : entry) })); setToast('Data kelas diperbarui.') }).catch((error) => setToast(error instanceof Error ? error.message : 'Kelas gagal diperbarui.'))
      return
    }
    setStore((current) => ({ ...current, classes: current.classes.map((entry) => entry.id === classId ? { ...entry, name } : entry) }))
    setToast('Data kelas diperbarui.')
  }

  function addSubject() {
    if (!store.classes.length) { setToast('Tambahkan kelas terlebih dahulu.'); return }
    const name = prompt('Nama mata pelajaran')?.trim()
    if (!name) return
    const targetClass = store.classes.find((item) => item.id === classId) ?? store.classes[0]
    if (store.subjects.some((item) => item.classId === targetClass.id && item.name.toLowerCase() === name.toLowerCase())) { setToast('Mata pelajaran tersebut sudah ada di kelas.'); return }
    if (apiEnabled && session) {
      void apiRequest<{ data: { id: string; name: string; classId: string; weights: null } }>('/subjects', { method: 'POST', body: JSON.stringify({ name, classId: targetClass.id }) }).then(({ data }) => { setStore((current) => ({ ...current, subjects: [...current.subjects, { id: data.id, name: data.name, classId: data.classId, weights: { ...defaultWeights } }] })); setToast('Mata pelajaran ditambahkan.') }).catch((error) => setToast(error instanceof Error ? error.message : 'Mata pelajaran gagal disimpan.'))
      return
    }
    setStore((current) => ({ ...current, subjects: [...current.subjects, { id: crypto.randomUUID(), name, classId: targetClass.id, weights: { ...defaultWeights } }] }))
    setToast('Mata pelajaran ditambahkan ke ' + targetClass.name + '.')
  }

  function editSubject(subjectId: string) {
    const subject = store.subjects.find((item) => item.id === subjectId)
    if (!subject) return
    const name = prompt('Nama mata pelajaran', subject.name)?.trim()
    if (!name) return
    if (store.subjects.some((item) => item.id !== subjectId && item.classId === subject.classId && item.name.toLowerCase() === name.toLowerCase())) { setToast('Mata pelajaran tersebut sudah ada di kelas.'); return }
    if (apiEnabled && session) {
      void apiRequest(`/subjects/${subjectId}`, { method: 'PUT', body: JSON.stringify({ name, classId: subject.classId }) }).then(() => { setStore((current) => ({ ...current, subjects: current.subjects.map((item) => item.id === subjectId ? { ...item, name } : item) })); setToast('Mata pelajaran diperbarui.') }).catch((error) => setToast(error instanceof Error ? error.message : 'Mata pelajaran gagal diperbarui.'))
      return
    }
    setStore((current) => ({ ...current, subjects: current.subjects.map((item) => item.id === subjectId ? { ...item, name } : item) }))
    setToast('Mata pelajaran diperbarui.')
  }

  function deleteStudent(id: string) {
    const student = store.students.find((item) => item.id === id)
    if (!student || !confirm(`Hapus ${student.name} dan seluruh catatan nilainya?`)) return
    if (apiEnabled && session) {
      void apiRequest(`/students/${id}`, { method: 'DELETE' }).then(() => { setStore((current) => ({ ...current, students: current.students.filter((item) => item.id !== id), grades: Object.fromEntries(Object.entries(current.grades).filter(([key]) => !key.startsWith(`${id}:`))) })); setToast('Data siswa dihapus.') }).catch((error) => setToast(error instanceof Error ? error.message : 'Siswa gagal dihapus.'))
      return
    }
    setStore((current) => ({ ...current, students: current.students.filter((item) => item.id !== id), grades: Object.fromEntries(Object.entries(current.grades).filter(([key]) => !key.startsWith(`${id}:`))) }))
    setToast('Data siswa dihapus.')
  }

  function deleteClass(id: string) {
    const item = store.classes.find((entry) => entry.id === id)
    if (!item) return
    if (studentsInClass(id).length || store.subjects.some((subject) => subject.classId === id)) { setToast('Kelas masih memiliki siswa atau mata pelajaran.'); return }
    if (!confirm(`Hapus kelas ${item.name}?`)) return
    const remove = () => setStore((current) => ({ ...current, classes: current.classes.filter((entry) => entry.id !== id) }))
    if (apiEnabled && session) {
      void apiRequest(`/classes/${id}`, { method: 'DELETE' }).then(() => { remove(); setToast('Kelas dihapus.') }).catch((error) => setToast(error instanceof Error ? error.message : 'Kelas gagal dihapus.'))
      return
    }
    remove()
  }

  function deleteSubject(subjectId: string) {
    const subject = store.subjects.find((item) => item.id === subjectId)
    if (!subject || !confirm(`Hapus ${subject.name} dan nilai terkait?`)) return
    const remove = () => setStore((current) => ({ ...current, subjects: current.subjects.filter((item) => item.id !== subjectId), grades: Object.fromEntries(Object.entries(current.grades).filter(([key]) => !key.endsWith(`:${subjectId}`))) }))
    if (apiEnabled && session) {
      void apiRequest(`/subjects/${subjectId}`, { method: 'DELETE' }).then(() => { remove(); setToast('Mata pelajaran dihapus.') }).catch((error) => setToast(error instanceof Error ? error.message : 'Mata pelajaran gagal dihapus.'))
      return
    }
    remove()
  }

  function saveWeights() {
    if (Object.values(weightDraft).some((value) => !Number.isInteger(value) || value < 0 || value > 100) || Object.values(weightDraft).reduce((sum, value) => sum + value, 0) !== 100) {
      setToast('Bobot harus berupa bilangan bulat dan berjumlah tepat 100%.')
      return
    }
    if (!activeSubject) return
    if (!confirm('Perubahan bobot menghitung ulang seluruh nilai akhir. Lanjutkan?')) return
    if (apiEnabled && session) {
      const payload = { assignmentWeight: weightDraft.assignment, dailyTestWeight: weightDraft.dailyTest, midtermWeight: weightDraft.midterm, finalWeight: weightDraft.final, attendanceWeight: weightDraft.attendance }
      void apiRequest(`/weights/${activeSubject.id}`, { method: 'PUT', body: JSON.stringify(payload) }).then(() => { setStore((current) => ({ ...current, subjects: current.subjects.map((subject) => subject.id === activeSubject.id ? { ...subject, weights: weightDraft } : subject) })); setWeightOpen(false); setToast('Bobot disimpan dan nilai dihitung ulang.') }).catch((error) => setToast(error instanceof Error ? error.message : 'Bobot gagal disimpan.'))
      return
    }
    setStore((current) => ({ ...current, subjects: current.subjects.map((subject) => subject.id === activeSubject.id ? { ...subject, weights: weightDraft } : subject) }))
    setWeightOpen(false)
    setToast('Bobot disimpan. Nilai akhir diperbarui.')
  }

  function exportCsv() {
    const headers = ['NIS', 'Nama siswa', 'Kelas', 'Mata pelajaran', 'Tugas', 'Ulangan Harian', 'UTS', 'UAS', 'Kehadiran', 'Nilai akhir', 'Predikat']
    const rows = reportRows.map(({ student, subject, record, score }) => [student.nis, student.name, className(student.classId), subject.name, record.assignment ?? '', record.dailyTest ?? '', record.midterm ?? '', record.final ?? '', record.attendance ?? '', score === null ? '' : formatScore(score), score === null ? '' : predicate(score)])
    if (!rows.length) { setToast('Tidak ada data untuk diunduh.'); return }
    const csv = '\ufeff' + [headers, ...rows].map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'edugrade-laporan-nilai.csv'
    anchor.click()
    URL.revokeObjectURL(url)
    setToast('Laporan CSV berhasil diunduh.')
  }

  function resetDemo() {
    if (!confirm('Pulihkan data demonstrasi dan hapus semua perubahan?')) return
    setStore(structuredClone(seed))
    setToast('Data demonstrasi dipulihkan.')
  }

  const pageLabels: Record<Page, string> = { dashboard: 'Ringkasan', nilai: 'Input nilai', siswa: 'Data siswa', kelas: 'Kelas & mapel', laporan: 'Laporan' }
  const navItems: { id: Page; label: string; glyph: string }[] = [
    { id: 'dashboard', label: 'Ringkasan', glyph: '⌂' }, { id: 'nilai', label: 'Input nilai', glyph: '▤' },
    { id: 'siswa', label: 'Data siswa', glyph: '♙' }, { id: 'kelas', label: 'Kelas & mapel', glyph: '▦' }, { id: 'laporan', label: 'Laporan', glyph: '▧' },
  ]

  if (apiEnabled && !session) return <main className="auth-screen"><section className="auth-panel"><a className="brand auth-brand" href="#"><span className="brand-mark">N</span><span>Nilai</span></a><p className="eyebrow">RUANG KERJA GURU</p><h1>{authMode === 'login' ? 'Masuk ke Nilai' : 'Buat akun guru'}</h1><p className="subheading">{authMode === 'login' ? 'Gunakan akun guru untuk membuka data akademik.' : 'Daftarkan akun guru dengan kode undangan sekolah.'}</p><form className="auth-form" onSubmit={submitAuth}>{authMode === 'register' && <><label>Nama lengkap<input name="name" autoComplete="name" required minLength={1} maxLength={120}/></label><label>Kode undangan<input name="inviteCode" autoComplete="off" required maxLength={128}/><small>Minta kode kepada administrator sekolah.</small></label></>}<label>Email<input name="email" type="email" autoComplete="email" required maxLength={255}/></label><label>Kata sandi<input name="password" type="password" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} required minLength={authMode === 'login' ? 1 : 8} maxLength={128}/>{authMode === 'register' && <small>Minimal 8 karakter.</small>}</label>{authMessage && <p className="auth-error" role="alert">{authMessage}</p>}<button className="button button-dark" disabled={authBusy}>{authBusy ? 'Memproses...' : authMode === 'login' ? 'Masuk' : 'Daftar'}</button></form><button className="auth-switch" onClick={() => { setAuthMode(authMode === 'login' ? 'register' : 'login'); setAuthMessage('') }}>{authMode === 'login' ? 'Belum punya akun? Daftar guru' : 'Sudah punya akun? Masuk'}</button></section></main>
  if (apiEnabled && apiLoading) return <main className="auth-screen"><p role="status">Memuat data kelas dan nilai...</p></main>

  return <div className="app-shell">
    <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
      <a className="brand" href="#dashboard" onClick={(event) => { event.preventDefault(); navigate('dashboard') }} aria-label="Nilai, ke dashboard"><span className="brand-mark">N</span><span>Nilai</span></a>
      <div className="school-switch"><span className="school-icon">S</span><span className="school-copy"><strong>SMA Negeri 8</strong><small>Tahun ajaran 2025/2026</small></span><span className="chevron">⌄</span></div>
      <p className="nav-label">RUANG KERJA</p>
      <nav className="nav-list" aria-label="Navigasi utama">{navItems.map((item) => <a key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} href={`#${item.id}`} onClick={(event) => { event.preventDefault(); navigate(item.id) }}><span className="nav-glyph" aria-hidden="true">{item.glyph}</span>{item.label}</a>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-note"><span className="note-mark">i</span><p>Nilai tersimpan otomatis di browser ini.</p></div><button className="profile-button" onClick={() => apiEnabled ? logout() : setToast('Profil demonstrasi: Jokowi.')} aria-label={apiEnabled ? 'Keluar dari Nilai' : 'Profil Jokowi'}><span className="teacher-avatar">J</span><span className="profile-copy"><strong>jOKOWI</strong><small>{apiEnabled ? 'Keluar dari akun' : 'Guru pengampu'}</small></span><span className="more">{apiEnabled ? 'Keluar' : '•••'}</span></button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><button className="mobile-menu" onClick={() => setMenuOpen((open) => !open)} aria-label="Buka navigasi">☰</button><div className="crumb">SMA Negeri 8 <span>/</span> <b>{pageLabels[page]}</b></div><div className="top-actions"><span className="today">{new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date())}</span><button className="top-avatar" aria-label="Profil Rina Anggraini" onClick={() => setToast('Profil demonstrasi: JOKOWI.')}>JKW</button></div></header>
      {!apiEnabled && <div className="demo-banner"><span className="demo-icon">i</span><span><strong>Mode demonstrasi.</strong> Data contoh tersimpan di browser ini, silakan ubah sesuai kebutuhan.</span><button onClick={resetDemo}>Atur ulang data</button></div>}
      {authMessage && apiEnabled && <div className="api-error" role="alert">API tidak dapat memuat data: {authMessage}</div>}
      <div className="toast" role="status" aria-live="polite" style={{ opacity: toast ? 1 : 0 }}>{toast}</div>

      {page === 'dashboard' && <section className="page-view"><div className="page-heading"><div><p className="eyebrow">RINGKASAN PENILAIAN</p><h1>Selamat pagi, JOKOWI</h1><p className="subheading">Berikut ringkasan perkembangan nilai siswa Anda.</p></div><button className="button button-dark" onClick={() => navigate('nilai')}><span className="button-plus">+</span> Input nilai</button></div>
        <div className="dashboard-grid"><div className="main-column"><section className="overview-panel"><div className="panel-heading dashboard-heading"><div><h2>Gambaran kelas</h2><p>Statistik berdasarkan periode terpilih</p></div><div className="dashboard-filters"><PeriodSelect period={period} onChange={setPeriod}/><label className="field-label"><span>Kelas</span><select value={classId} onChange={(event) => { setClassId(event.target.value); const next = store.subjects.find((subject) => subject.classId === event.target.value); if (next) setSubjectId(next.id) }}>{store.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field-label"><span>Mata pelajaran</span><select value={dashboardSubject?.id ?? ''} onChange={(event) => setSubjectId(event.target.value)}>{classSubjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label></div></div>
          <div className="stat-row"><div className="stat-block"><span className="stat-label">Rata-rata kelas</span><div className="stat-value"><strong>{formatScore(average)}</strong><span className="stat-unit">/ 100</span></div><span className="stat-foot">{completeRows.length} dari {dashboardRows.length} nilai lengkap</span></div><div className="stat-divider"/><div className="stat-block"><span className="stat-label">Nilai tertinggi</span><div className="stat-value"><strong>{formatScore(highest?.score ?? null)}</strong></div><span className="stat-foot">{highest?.student.name ?? 'Belum ada nilai lengkap'}</span></div><div className="stat-divider"/><div className="stat-block"><span className="stat-label">Belum lengkap</span><div className="stat-value"><strong>{incomplete.length}</strong><span className="stat-unit">siswa</span></div><span className="stat-foot">Perlu dilengkapi</span></div></div>
          <div className="distribution"><div className="distribution-title"><h3>Sebaran predikat</h3><span>{completeRows.length} siswa dihitung</span></div><div className="distribution-bars">{distribution.map(({ mark, count }) => <div className="bar-column" key={mark}><span className="bar-count">{count || ''}</span><div className="bar-track"><div className={`bar-fill grade-${mark.toLowerCase()}`} style={{ height: `${count ? Math.max(5, count / maxCount * 100) : 0}%` }}/></div><span className="bar-letter">{mark}</span></div>)}</div><div className="distribution-legend">{distribution.map(({ mark, count }) => <span className="legend-item" key={mark}><i className={`legend-square grade-${mark.toLowerCase()}`} aria-hidden="true"/>{mark} · {count}</span>)}</div></div>
        </section><section className="table-panel"><div className="panel-heading table-heading"><div><h2>Peringkat kelas</h2><p>Nilai akhir lengkap � {className(classId)} � {period}</p></div></div><div className="table-scroll"><table><thead><tr><th>PERINGKAT</th><th>SISWA</th><th>RATA-RATA</th></tr></thead><tbody>{rankedStudents.length ? rankedStudents.map((row) => <tr key={row.student.id}><td>{row.rank}</td><td><StudentCell name={row.student.name} nis={row.student.nis}/></td><td>{formatScore(row.score)}</td></tr>) : <EmptyRow colSpan={3} message="Belum ada nilai akhir lengkap untuk peringkat kelas."/>}</tbody></table></div></section><section className="table-panel"><div className="panel-heading table-heading"><div><h2>Perlu diperiksa</h2><p>Siswa dengan komponen nilai belum lengkap</p></div><a href="#nilai" className="text-link" onClick={(event) => { event.preventDefault(); navigate('nilai') }}>Lihat semua nilai <span aria-hidden="true">↗</span></a></div><div className="table-scroll"><table><thead><tr><th>SISWA</th><th>KELAS</th><th>MATA PELAJARAN</th><th>KOMPONEN KOSONG</th><th/></tr></thead><tbody>{incomplete.length ? incomplete.slice(0, 4).map(({ student, record }) => <tr key={student.id}><td><StudentCell name={student.name} nis={student.nis}/></td><td><span className="class-chip">{className(student.classId)}</span></td><td>{dashboardSubject?.name ?? '-'}</td><td><span className="pending-label">{scoreKeys.filter((key) => record[key] === null || record[key] === undefined).length} komponen</span></td><td><button className="row-link" onClick={() => navigate('nilai')}>Lengkapi</button></td></tr>) : <EmptyRow colSpan={5} message={dashboardRows.length ? 'Semua nilai kelas ini sudah lengkap.' : 'Belum ada siswa di kelas ini. Tambahkan siswa untuk mulai.'}/>}</tbody></table></div></section></div>
        <aside className="side-column"><section className="class-panel"><div className="side-panel-heading"><div><h2>Kelas saya</h2><p>Daftar kelas aktif</p></div></div><div className="class-list">{store.classes.map((item) => <div className="class-list-item" key={item.id}><span className="class-monogram">{item.grade}</span><span className="class-list-copy"><strong>{item.name}</strong><small>{item.year}</small></span><span className="class-size">{studentsInClass(item.id).length} siswa</span></div>)}</div><a href="#kelas" className="side-link" onClick={(event) => { event.preventDefault(); navigate('kelas') }}>Kelola kelas <span aria-hidden="true">↗</span></a></section><section className="weight-panel"><div className="weight-top"><span className="weight-symbol">%</span><span className="weight-caption">KONFIGURASI NILAI</span></div><h2>Bobot penilaian</h2><p>Pastikan komposisi penilaian sesuai kebutuhan mata pelajaran.</p><div className="weight-meter"><div className="weight-meter-fill" style={{ width: `${Math.min(100, Object.values(dashboardSubject?.weights ?? defaultWeights).reduce((sum, value) => sum + value, 0))}%` }}/></div><div className="weight-total"><span>Total bobot</span><strong>{Object.values(dashboardSubject?.weights ?? defaultWeights).reduce((sum, value) => sum + value, 0)}%</strong></div><button className="button button-outline" onClick={() => navigate('nilai')}>Atur bobot</button></section><div className="quote-note"><span className="quote-line"/><p>Nilai belum lengkap tidak masuk ke rata-rata kelas.</p><small>Aturan pengolahan Nilai</small></div></aside></div><footer className="page-footer"><span>Nilai <span className="footer-dot">·</span> Buku nilai digital</span><span>Data contoh untuk demonstrasi</span></footer></section>}

      {page === 'nilai' && <section className="page-view"><PageHeading eyebrow="PENILAIAN AKADEMIK" title="Input nilai" description="Nilai akhir muncul setelah seluruh komponen terisi."><button className="button button-dark" onClick={() => setToast('Perubahan nilai sudah tersimpan otomatis.')}>Simpan perubahan</button></PageHeading><section className="content-panel">{assessmentLoading && <p role="status">Memuat asesmen...</p>}<div className="filter-bar"><label className="field-label">Kelas<select value={classId} onChange={(event) => { setClassId(event.target.value); const next = store.subjects.find((subject) => subject.classId === event.target.value); setSubjectId(next?.id ?? '') }}>{store.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field-label">Mata pelajaran<select value={subjectId} onChange={(event) => setSubjectId(event.target.value)}>{classSubjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label><SearchInput value={query} onChange={setQuery}/><button className="button button-light" onClick={() => { if (!activeSubject) { setToast('Tambahkan mata pelajaran terlebih dahulu.'); return } setWeightDraft({ ...activeSubject.weights }); setWeightOpen((open) => !open) }}>Atur bobot</button></div>
        {weightOpen && <div className="weight-editor"><div className="weight-editor-head"><div><h2>Bobot penilaian</h2><p>Total wajib tepat 100%. Perubahan berlaku untuk mata pelajaran terpilih.</p></div><strong>{Object.values(weightDraft).reduce((sum, value) => sum + value, 0)}%</strong></div><div className="weight-inputs">{scoreKeys.map((key) => <label key={key}>{scoreLabel(key)} (%)<input type="number" min="0" max="100" value={weightDraft[key]} onChange={(event) => setWeightDraft((current) => ({ ...current, [key]: Number(event.target.value) }))}/></label>)}<button className="button button-dark" onClick={saveWeights}>Simpan bobot</button></div></div>}
        <div className="grade-table-wrap"><table className="grade-table"><thead><tr><th>SISWA</th><th>RATA-RATA NILAI</th><th>PREDIKAT</th><th>ASESMEN</th></tr></thead><tbody>{gradeStudents.length ? gradeStudents.map((student) => { const record = activeSubject ? recordFor(student.id, activeSubject) : {}; const assessments = store.assessments.filter((item) => item.studentId === student.id && item.subjectId === subjectId && item.period === period); const score = activeSubject ? calculateFinal(record, activeSubject.weights, assessments) : null; return <tr key={student.id}><td><StudentCell name={student.name} nis={student.nis}/></td><td>{score === null ? <span className="not-complete">Belum lengkap</span> : <span className="final-score">{formatScore(score)}</span>}</td><td>{score === null ? '-' : <GradeMark score={score}/>}</td><td><button type="button" className="row-link" onClick={() => setAssessmentStudentId(student.id)}>Kelola asesmen</button></td></tr> }) : <EmptyRow colSpan={4} message="Belum ada siswa yang cocok. Tambahkan siswa atau ubah pencarian."/>}</tbody></table></div><div className="table-bottom"><span>{gradeStudents.length} siswa</span><span>Nilai akhir memakai bobot setiap komponen.</span></div></section></section>}

      {page === 'siswa' && <section className="page-view"><PageHeading eyebrow="DATA AKADEMIK" title="Data siswa" description="Kelola daftar siswa dan status keaktifannya."><button className="button button-dark" onClick={() => openStudentForm()}>+ Tambah siswa</button></PageHeading><section className="content-panel"><div className="filter-bar"><label className="field-label">Filter kelas<select value={reportClass} onChange={(event) => setReportClass(event.target.value)}><option value="all">Semua kelas</option>{store.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><SearchInput value={query} onChange={setQuery}/><span className="filter-spacer"/><span className="muted-text">{store.students.filter((student) => (reportClass === 'all' || student.classId === reportClass) && `${student.name} ${student.nis}`.toLowerCase().includes(query.toLowerCase())).length} siswa</span></div><div className="table-scroll"><table><thead><tr><th>NIS</th><th>NAMA SISWA</th><th>KELAS</th><th>JENIS KELAMIN</th><th>STATUS</th><th>AKSI</th></tr></thead><tbody>{store.students.filter((student) => (reportClass === 'all' || student.classId === reportClass) && `${student.name} ${student.nis}`.toLowerCase().includes(query.toLowerCase())).map((student) => <tr key={student.id}><td>{student.nis}</td><td><StudentCell name={student.name}/></td><td>{className(student.classId)}</td><td>{student.gender}</td><td><span className="pending-label">{student.status}</span></td><td><button className="row-link" onClick={() => openStudentForm(student.id)}>Ubah</button><button className="row-link" onClick={() => deleteStudent(student.id)}>Hapus</button></td></tr>)}{store.students.length === 0 && <EmptyRow colSpan={6} message="Daftar masih kosong. Tambahkan siswa untuk mengelola nilai."/>}</tbody></table></div></section></section>}

      {page === 'kelas' && <section className="page-view"><PageHeading eyebrow="PENGELOLAAN AKADEMIK" title="Kelas & mata pelajaran" description="Ringkasan rombongan belajar dan mata pelajaran yang dikelola."><button className="button button-dark" onClick={addClass}>+ Tambah kelas</button></PageHeading><div className="class-page-layout"><section className="content-panel"><div className="panel-heading"><div><h2>Daftar kelas</h2><p>Tahun ajaran 2025/2026</p></div></div><div className="class-cards">{store.classes.length ? store.classes.map((item) => <div className="class-card" key={item.id}><span className="class-card-mark">{item.grade}</span><span className="class-card-copy"><strong>{item.name}</strong><small>Tahun ajaran {item.year}</small></span><span className="class-card-count">{studentsInClass(item.id).length}<small>siswa</small></span><button className="row-link" onClick={() => editClass(item.id)}>Ubah</button><button className="row-link" onClick={() => deleteClass(item.id)}>Hapus</button></div>) : <EmptyMessage message="Belum ada kelas. Tambahkan kelas untuk mengelompokkan siswa."/>}</div></section><section className="content-panel subjects-panel"><div className="panel-heading"><div><h2>Mata pelajaran</h2><p>Ditugaskan pada kelas</p></div><button className="button button-light" onClick={addSubject}>+ Tambah mapel</button></div><div className="subject-list">{store.subjects.length ? store.subjects.map((subject) => <div className="subject-item" key={subject.id}><span className="subject-symbol" aria-hidden="true">▤</span><span className="subject-copy"><strong>{subject.name}</strong><small>Rina Anggraini · Tahun ajaran 2025/2026</small></span><span className="subject-class">{className(subject.classId)}</span><button className="row-link" onClick={() => editSubject(subject.id)}>Ubah</button><button className="row-link" onClick={() => deleteSubject(subject.id)}>Hapus</button></div>) : <EmptyMessage message="Belum ada mata pelajaran. Tambahkan mapel pada kelas."/>}</div></section></div></section>}

      {page === 'laporan' && <section className="page-view"><PageHeading eyebrow="REKAPITULASI" title="Laporan nilai" description="Tinjau dan unduh rekap nilai per kelas dan mata pelajaran."><button className="button button-dark" onClick={exportCsv}>Unduh Excel (CSV)</button></PageHeading><section className="content-panel"><div className="filter-bar"><label className="field-label">Kelas<select value={reportClass} onChange={(event) => { setReportClass(event.target.value); setReportSubject('all') }}><option value="all">Semua kelas</option>{store.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field-label">Mata pelajaran<select value={reportSubject} onChange={(event) => setReportSubject(event.target.value)}><option value="all">Semua mata pelajaran</option>{store.subjects.filter((subject) => reportClass === 'all' || subject.classId === reportClass).map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label><SearchInput value={query} onChange={setQuery}/></div><div className="table-scroll"><table><thead><tr><th>NIS</th><th>NAMA SISWA</th><th>TUGAS</th><th>ULANGAN HARIAN</th><th>UTS</th><th>UAS</th><th>KEHADIRAN</th><th>NILAI AKHIR</th><th>PREDIKAT</th></tr></thead><tbody>{reportRows.length ? reportRows.map(({ student, record, score, subject }) => <tr key={`${student.id}:${subject.id}`}><td>{student.nis}</td><td><StudentCell name={student.name} nis={className(student.classId)}/></td><td>{record.assignment ?? '-'}</td><td>{record.dailyTest ?? '-'}</td><td>{record.midterm ?? '-'}</td><td>{record.final ?? '-'}</td><td>{record.attendance ?? '-'}</td><td>{score === null ? 'Belum lengkap' : formatScore(score)}</td><td>{score === null ? '-' : <GradeMark score={score}/>}</td></tr>) : <EmptyRow colSpan={9} message="Tidak ada data untuk filter tersebut."/>}</tbody></table></div><div className="table-bottom"><span>{reportRows.length} rekap · {reportRows.filter((row) => row.score !== null).length} nilai lengkap</span><span>Rata-rata hanya memakai nilai lengkap.</span></div></section></section>}
      {assessmentStudentId && activeSubject && <AssessmentDialog student={store.students.find((item) => item.id === assessmentStudentId)!} subjectId={subjectId} period={period} weights={activeSubject.weights} grade={store.grades[gradeKey(assessmentStudentId, subjectId, period)] ?? {}} assessments={store.assessments.filter((item) => item.studentId === assessmentStudentId && item.subjectId === subjectId && item.period === period)} onClose={() => setAssessmentStudentId(null)} onSave={saveAssessment} onDelete={deleteAssessment} onGradeChange={(key, value) => updateGrade(assessmentStudentId, key, value)}/>}
      {studentDialog && <StudentFormDialog draft={studentDraft} classes={store.classes} onDraft={setStudentDraft} onClose={() => setStudentDialog(false)} onSubmit={saveStudent}/>}
    </main>
    {toast && <div className="toast show" role="status" aria-live="polite">{toast}</div>}
  </div>
}

function StudentCell({ name, nis }: { name: string; nis?: string }) {
  return <div className="student-cell"><span className="mini-avatar">{initials(name)}</span><span><span className="student-name">{name}</span>{nis && <span className="student-nis">{nis}</span>}</span></div>
}

function PageHeading({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children: React.ReactNode }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="subheading">{description}</p></div>{children}</div>
}

function SearchInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label className="search-field"><span aria-hidden="true">⌕</span><input type="search" placeholder="Cari nama atau NIS" aria-label="Cari nama atau NIS" value={value} onChange={(event) => onChange(event.target.value)}/></label>
}

function PeriodSelect({ period, onChange }: { period: string; onChange: (period: string) => void }) {
  return <label className="field-label"><span>Periode</span><select value={period} onChange={(event) => onChange(event.target.value)}><option value="2025/2026-Ganjil">2025/2026 · Ganjil</option><option value="2025/2026-Genap">2025/2026 · Genap</option><option value="2026/2027-Ganjil">2026/2027 · Ganjil</option><option value="2026/2027-Genap">2026/2027 · Genap</option></select></label>
}

function StudentFormDialog({ draft, classes, onDraft, onClose, onSubmit }: { draft: StudentDraft; classes: Store['classes']; onDraft: (draft: StudentDraft) => void; onClose: () => void; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="form-dialog" role="dialog" aria-modal="true" aria-labelledby="student-dialog-title"><form onSubmit={onSubmit}><div className="dialog-head"><div><p className="eyebrow">DATA SISWA</p><h2 id="student-dialog-title">{draft.id ? 'Ubah data siswa' : 'Tambah siswa'}</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="Tutup">×</button></div><label>NIS<input autoFocus required maxLength={30} value={draft.nis} onChange={(event) => onDraft({ ...draft, nis: event.target.value })}/></label><label>Nama lengkap<input required maxLength={120} value={draft.name} onChange={(event) => onDraft({ ...draft, name: event.target.value })}/></label><div className="dialog-row"><label>Kelas<input required maxLength={40} list="student-class-options" placeholder="Contoh: X-2" value={draft.classId} onChange={(event) => onDraft({ ...draft, classId: event.target.value })}/><datalist id="student-class-options">{classes.map((item) => <option key={item.id} value={item.name}/>)}</datalist></label><label>Jenis kelamin<select value={draft.gender} onChange={(event) => onDraft({ ...draft, gender: event.target.value })}><option value="Perempuan">Perempuan</option><option value="Laki-laki">Laki-laki</option></select></label></div><label>Status<select value={draft.status} onChange={(event) => onDraft({ ...draft, status: event.target.value })}><option value="Aktif">Aktif</option><option value="Nonaktif">Nonaktif</option></select></label><div className="dialog-actions"><button className="button button-light" type="button" onClick={onClose}>Batal</button><button className="button button-dark" type="submit">Simpan siswa</button></div></form></section></div>
}

function EmptyRow({ colSpan, message }: { colSpan: number; message: string }) {
  return <tr><td colSpan={colSpan} className="empty-row">{message}</td></tr>
}

function EmptyMessage({ message }: { message: string }) {
  return <p className="empty-row">{message}</p>
}

function GradeMark({ score }: { score: number }) {
  const mark = predicate(score)
  return <span className={`grade-mark grade-${mark}`}>{mark}</span>
}

function scoreLabel(key: ScoreKey) {
  const labels: Record<ScoreKey, string> = { assignment: 'Tugas', dailyTest: 'Ulangan Harian', midterm: 'UTS', final: 'UAS', attendance: 'Kehadiran' }
  return labels[key]
}

function AssessmentDialog({ student, subjectId, period, weights, grade, assessments, onClose, onSave, onDelete, onGradeChange }: { student: Store['students'][number]; subjectId: string; period: string; weights: Weights; grade: GradeRecord; assessments: AssessmentRecord[]; onClose: () => void; onSave: (item: Omit<AssessmentRecord, 'id'> & { id?: string }) => void; onDelete: (id: string) => void; onGradeChange: (key: ScoreKey, value: string) => void }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])
  const groups = [
    { category: 'chapter_assignment' as const, title: 'Tugas per Bab', labels: ['Tugas per Bab 1', 'Tugas per Bab 2', 'Tugas per Bab 3'] },
    { category: 'daily_test' as const, title: 'Ulangan Harian', labels: ['Ulangan Harian 1', 'Ulangan Harian 2', 'Ulangan Harian 3'] },
  ]
  const averages = calculateGradeComponents(grade, assessments)
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="assessment-dialog" role="dialog" aria-modal="true" aria-labelledby="assessment-dialog-title"><header className="dialog-head"><div><p className="eyebrow">ASESMEN SISWA</p><h2 id="assessment-dialog-title">{student.name}</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="Tutup asesmen">×</button></header><p className="assessment-period">{period}</p>{groups.map(({ category, title, labels }) => <section className="assessment-group" key={category}><h3>{title}</h3><div className="assessment-cards">{labels.map((label) => {
    const item = assessments.find((assessment) => assessment.category === category && assessment.label === label)
    return <label className="assessment-card" key={label}><span>{label}</span><input aria-label={`${label}, ${student.name}`} type="number" min="0" max="100" step="0.01" value={item?.score ?? ''} placeholder="Nilai 0–100" onChange={(event) => { const raw = event.target.value; if (!isValidScore(raw)) return; onSave({ ...(item ?? {}), studentId: student.id, subjectId, period, category, label, score: raw === '' ? null : Number(raw) }) }}/>{item && <button type="button" className="row-link" onClick={() => onDelete(item.id)}>Hapus</button>}</label>
  })}</div></section>)}<section className="assessment-group"><h3>Nilai ujian dan kehadiran</h3><div className="assessment-cards single-assessment-grid">{(['midterm', 'final', 'attendance'] as const).map((key) => <label className="assessment-card" key={key}><span>{scoreLabel(key)}</span><input aria-label={`${scoreLabel(key)}, ${student.name}`} type="number" min="0" max="100" step="0.01" value={grade[key] ?? ''} placeholder="Nilai 0–100" onChange={(event) => { if (isValidScore(event.target.value)) onGradeChange(key, event.target.value) }}/><small>Bobot {weights[key]}%</small></label>)}</div></section><div className="assessment-summary"><span>Rata-rata Tugas: <strong>{formatScore(averages.assignment ?? null)}</strong></span><span>Rata-rata Ulangan Harian: <strong>{formatScore(averages.dailyTest ?? null)}</strong></span><span>Nilai akhir: <strong>{formatScore(calculateFinal(grade, weights, assessments))}</strong></span></div><footer className="dialog-actions"><button type="button" className="button button-dark" onClick={onClose}>Selesai</button></footer></section></div>
}

export default App

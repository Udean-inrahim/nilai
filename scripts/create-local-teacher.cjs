require('dotenv').config()
const { randomBytes } = require('node:crypto')

const email = process.env.LOCAL_TEACHER_EMAIL || 'guru@edugrade.local'
const password = `Edu-${randomBytes(9).toString('base64url')}!7a`
const api = `http://localhost:${process.env.PORT || 4000}/api`

async function main() {
  if (!process.env.REGISTRATION_INVITE_CODE) throw new Error('REGISTRATION_INVITE_CODE tidak ditemukan di .env.')
  const response = await fetch(`${api}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Guru EduGrade',
      email,
      password,
      inviteCode: process.env.REGISTRATION_INVITE_CODE,
    }),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || `Pembuatan akun gagal (${response.status}).`)
  console.log(`Email: ${email}`)
  console.log(`Password: ${password}`)
  console.log('Simpan password ini. Password tidak disimpan di file proyek.')
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})

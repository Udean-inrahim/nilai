const { spawnSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { writeFileSync } = require('node:fs')

const user = 'edugrade_app'
const database = 'edugrade'
const password = randomBytes(32).toString('hex')
const jwtSecret = randomBytes(48).toString('hex')

function query(sql) {
  const result = spawnSync('C:/PostgreSQL/16/bin/psql.exe', [
    '-h', '127.0.0.1', '-p', '5432', '-U', 'postgres', '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1', '-Atc', sql,
  ], { encoding: 'utf8', env: { ...process.env, PGCONNECT_TIMEOUT: '5' } })
  if (result.status !== 0) throw new Error(result.stderr || result.error?.message || 'PostgreSQL command failed')
  return result.stdout.trim()
}

const roleExists = query(`SELECT count(*) FROM pg_roles WHERE rolname=$$${user}$$`) === '1'
query(roleExists
  ? `ALTER ROLE ${user} WITH LOGIN PASSWORD $$${password}$$`
  : `CREATE ROLE ${user} LOGIN PASSWORD $$${password}$$`)

const databaseExists = query(`SELECT count(*) FROM pg_database WHERE datname=$$${database}$$`) === '1'
if (databaseExists) query(`ALTER DATABASE ${database} OWNER TO ${user}`)
else query(`CREATE DATABASE ${database} OWNER ${user}`)

const connectionString = `postgresql://${user}:${password}@127.0.0.1:5432/${database}?schema=public`
const env = [
  `DATABASE_URL="${connectionString}"`,
  `JWT_SECRET="${jwtSecret}"`,
  'PORT=4000',
  'CLIENT_ORIGIN="http://localhost:5173"',
  'VITE_API_ENABLED=true',
  '',
].join('\n')
writeFileSync('.env', env, { encoding: 'utf8', mode: 0o600 })
console.log(`EduGrade database ${databaseExists ? 'reused' : 'created'}; role ${roleExists ? 'updated' : 'created'}; .env written.`)

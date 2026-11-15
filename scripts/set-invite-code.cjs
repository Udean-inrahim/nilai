const { randomBytes } = require('node:crypto')
const { appendFileSync, existsSync, readFileSync } = require('node:fs')

if (!existsSync('.env')) throw new Error('.env belum dibuat.')
const existing = readFileSync('.env', 'utf8')
const inviteCode = `EDU-${randomBytes(12).toString('hex').toUpperCase()}`
const line = `REGISTRATION_INVITE_CODE="${inviteCode}"\n`
if (/^REGISTRATION_INVITE_CODE=/m.test(existing)) {
  const updated = existing.replace(/^REGISTRATION_INVITE_CODE=.*$/m, line.trimEnd())
  require('node:fs').writeFileSync('.env', updated.endsWith('\n') ? updated : `${updated}\n`, { encoding: 'utf8', mode: 0o600 })
} else {
  appendFileSync('.env', `${existing.endsWith('\n') ? '' : '\n'}${line}`, { encoding: 'utf8', mode: 0o600 })
}
console.log('Kode undangan disimpan di .env.')

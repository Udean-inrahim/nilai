import 'dotenv/config'
import app from '../server/index.ts'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const port = Number(process.env.PORT ?? 4000)

const server = app.listen(port, () => {
  console.log(`EduGrade API berjalan pada port ${port}.`)
})

async function shutdown() {
  server.close()
  await prisma.$disconnect()
}

process.on('SIGINT', () => { void shutdown() })
process.on('SIGTERM', () => { void shutdown() })

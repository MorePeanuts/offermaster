import { readFile, writeFile } from 'node:fs/promises'
import { createDb } from '@offermaster/db'
import openapiTS, { astToString } from 'openapi-typescript'
import { createApp, createDocument } from '../apps/api/dist/api.js'

// Schema generation uses Nest metadata only. Prisma is lazy and never connects here.
const db = createDb('postgresql://localhost/offermaster_documentation')
const app = await createApp(db)
try {
  const spec = createDocument(app)
  const types = astToString(await openapiTS(spec))
  const files = {
    'docs/openapi.json': JSON.stringify(spec, null, 2) + '\n',
    'packages/contracts/src/openapi.ts':
      '// Generated from Nest controllers by pnpm openapi. Do not edit.\n' + types,
  }
  for (const [file, contents] of Object.entries(files)) {
    if (process.argv.includes('--check')) {
      if ((await readFile(file, 'utf8')) !== contents)
        throw new Error(file + ' is out of sync. Run pnpm openapi.')
    } else await writeFile(file, contents)
  }
} finally {
  await app.close()
  await db.$disconnect()
}

import fs from 'fs'
import { configFromEnv } from './runtime-config.mjs'

const file = '/usr/share/nginx/html/config.json'
fs.writeFileSync(file + '.tmp', JSON.stringify(configFromEnv(process.env)) + '\n', { mode: 0o644 })
fs.renameSync(file + '.tmp', file)

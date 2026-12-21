import { execFileSync } from 'node:child_process'
import { checkBuild } from './database-target.mjs'

checkBuild(process.env)
execFileSync('npm', ['run', 'build'], { stdio: 'inherit' })
if (process.env.VERCEL_ENV === 'preview') execFileSync('npm', ['run', 'migrate'], { stdio: 'inherit' })

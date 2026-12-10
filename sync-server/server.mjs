import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual
} from 'node:crypto'

const PORT = Number(process.env.PORT || 47900)
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data')
const DB_FILE = path.join(DATA_DIR, 'sync.db')
const SESSION_DAYS = 180
const MAX_BODY = 8 * 1024 * 1024

fs.mkdirSync(DATA_DIR, { recursive: true })
const db = new DatabaseSync(DB_FILE)
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    kdf_salt TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS blobs (
    user_id TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    data TEXT,
    updated_at INTEGER NOT NULL
  );
`)

function hashPassword(password, salt) {
  return scryptSync(password, salt, 64).toString('base64')
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function json(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Cache-Control': 'no-store'
  })
  response.end(JSON.stringify(body))
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('Body too large'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (!chunks.length) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('Invalid JSON'))
      }
    })
    request.on('error', reject)
  })
}

function userFrom(request) {
  const header = request.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) return null
  const row = db
    .prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?')
    .get(hashToken(token))
  if (!row || row.expires_at < Date.now()) return null
  return { id: row.user_id, token }
}

function createSession(userId) {
  const token = randomBytes(32).toString('hex')
  const expiresAt = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    hashToken(token),
    userId,
    expiresAt
  )
  return { token, expiresAt }
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function register(body) {
  const email = normalizeEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : ''
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw Object.assign(new Error('Invalid email'), { status: 400 })
  }
  if (password.length < 8) {
    throw Object.assign(new Error('Password must be at least 8 characters'), { status: 400 })
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email)
  if (existing) throw Object.assign(new Error('Account already exists'), { status: 409 })

  const userId = randomBytes(16).toString('hex')
  const passwordSalt = randomBytes(16).toString('base64')
  const kdfSalt = randomBytes(16).toString('base64')
  db.prepare(
    'INSERT INTO users (id, email, password_hash, password_salt, kdf_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    userId,
    email,
    hashPassword(password, passwordSalt),
    passwordSalt,
    kdfSalt,
    Date.now()
  )
  const session = createSession(userId)
  db.prepare('INSERT INTO blobs (user_id, version, data, updated_at) VALUES (?, 0, NULL, ?)').run(
    userId,
    Date.now()
  )
  return { userId, email, kdfSalt, ...session }
}

function login(body) {
  const email = normalizeEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : ''
  const user = db
    .prepare('SELECT id, email, password_hash, password_salt, kdf_salt FROM users WHERE email = ?')
    .get(email)
  if (!user) throw Object.assign(new Error('Wrong email or password'), { status: 401 })
  const actual = Buffer.from(hashPassword(password, user.password_salt))
  const expected = Buffer.from(user.password_hash)
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw Object.assign(new Error('Wrong email or password'), { status: 401 })
  }
  const session = createSession(user.id)
  return {
    userId: user.id,
    email: user.email,
    kdfSalt: user.kdf_salt,
    ...session
  }
}

const server = http.createServer(async (request, response) => {
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type'
    })
    response.end()
    return
  }
  const url = new URL(request.url || '/', 'http://localhost')

  try {
    if (request.method === 'GET' && url.pathname === '/api/health') {
      json(response, 200, { ok: true, service: 'assistant-sync', version: 1 })
      return
    }

    if (request.method === 'POST' && url.pathname === '/api/register') {
      json(response, 200, { ok: true, ...register(await readBody(request)) })
      return
    }

    if (request.method === 'POST' && url.pathname === '/api/login') {
      json(response, 200, { ok: true, ...login(await readBody(request)) })
      return
    }

    const user = userFrom(request)
    if (!user) {
      json(response, 401, { ok: false, error: 'Authentication required' })
      return
    }

    if (request.method === 'GET' && url.pathname === '/api/blob') {
      const row = db
        .prepare('SELECT version, data, updated_at FROM blobs WHERE user_id = ?')
        .get(user.id)
      json(response, 200, {
        ok: true,
        version: row?.version ?? 0,
        data: row?.data ?? null,
        updatedAt: row?.updated_at ?? null
      })
      return
    }

    if (request.method === 'PUT' && url.pathname === '/api/blob') {
      const body = await readBody(request)
      const expected = Number(body.version)
      const data = typeof body.data === 'string' ? body.data : ''
      if (!Number.isFinite(expected) || !data) {
        json(response, 400, { ok: false, error: 'version and data are required' })
        return
      }
      const row = db
        .prepare('SELECT version, data, updated_at FROM blobs WHERE user_id = ?')
        .get(user.id)
      const currentVersion = row?.version ?? 0
      if (currentVersion !== expected) {
        json(response, 409, {
          ok: false,
          error: 'Version conflict',
          version: currentVersion,
          data: row?.data ?? null
        })
        return
      }
      const nextVersion = currentVersion + 1
      const now = Date.now()
      db.prepare(
        'UPDATE blobs SET version = ?, data = ?, updated_at = ? WHERE user_id = ?'
      ).run(nextVersion, data, now, user.id)
      json(response, 200, { ok: true, version: nextVersion, updatedAt: now })
      return
    }

    if (request.method === 'POST' && url.pathname === '/api/logout') {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(user.token))
      json(response, 200, { ok: true })
      return
    }

    json(response, 404, { ok: false, error: 'Not found' })
  } catch (error) {
    const status = error.status || (error.message === 'Body too large' ? 413 : 500)
    if (status === 500) console.error(error)
    json(response, status, { ok: false, error: error.message || 'Server error' })
  }
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Assistant sync server listening on http://0.0.0.0:${PORT}`)
})

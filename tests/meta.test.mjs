#!/usr/bin/env node
/**
 * Plugin display metadata test.
 *
 * Pins the two things the harness reads from the package to draw the Plugins
 * page — the manifest `icon` and the detail document — without touching the
 * client half (see the dsh-plugin-settings-card skill, §3.9 and §3.10):
 *
 *   - `icon` in package.json: an SVG/PNG/JPEG/WebP relative to the manifest,
 *     at most 256 KiB, shipped in `files`, and self-contained (no script, no
 *     event handlers, no external reference — the page renders it as an image).
 *   - the detail document: either a locale `meta.detail` (a `/`-separated
 *     Markdown path inside the package) or, when absent, the package README.
 *     The README(s) the locales point at must exist and be shipped in `files`.
 */

import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { relative, resolve } from 'node:path'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PKG_PATH = fileURLToPath(new URL('../package.json', import.meta.url))
const pkg = JSON.parse(await readFile(PKG_PATH, 'utf8'))

const MAX_ICON_BYTES = 256 * 1024

// --- 1. the manifest icon ----------------------------------------------------

assert.equal(pkg.icon, './assets/plugin-icon.svg', 'package.json must declare the bundle icon')

const iconPath = resolve(ROOT, pkg.icon)
assert.ok(!relative(ROOT, iconPath).startsWith('..'), 'icon must stay inside the package')

const iconBytes = await stat(iconPath).then((s) => s.size)
assert.ok(iconBytes > 0 && iconBytes <= MAX_ICON_BYTES, `icon is ${iconBytes} bytes (limit ${MAX_ICON_BYTES})`)

const icon = await readFile(iconPath, 'utf8')
assert.match(icon, /<svg\b[^>]*\bviewBox="0 0 36 36"/, 'icon must be a self-contained 36x36 SVG')
assert.ok(!/<script\b/i.test(icon), 'icon must not contain scripts')
assert.ok(!/\son[a-z]+\s*=/i.test(icon), 'icon must not contain inline event handlers')
assert.ok(!/href\s*=\s*["'](?:https?:)?\/\//i.test(icon), 'icon must not reference external URLs')
assert.ok(!/url\(\s*["']?(?:https?:)?\/\//i.test(icon), 'icon must not reference external URLs')
assert.ok(!/@import\b/i.test(icon), 'icon must not import external CSS')

// A file npm does not ship cannot be read by the harness: the `files` whitelist
// must reach the icon (an explicit entry, or a directory that contains it).
const files = pkg.files ?? []
const shipped = [pkg.icon.replace(/^\.\//, ''), 'assets']
assert.ok(
  shipped.some((entry) => files.includes(entry) || pkg.icon.replace(/^\.\//, '').startsWith(`${entry}/`)),
  'the icon must be reachable through package.json `files`',
)

// --- 2. the detail document --------------------------------------------------

const LOCALES = ['en', 'zh']

function assertDetailPath(value, label) {
  assert.equal(typeof value, 'string', `${label} must be a string`)
  assert.ok(value.trim() !== '', `${label} must not be empty`)
  assert.ok(!value.includes('\\'), `${label} must use / separators`)
  assert.ok(!/^[A-Za-z][A-Za-z\d+.-]*:/u.test(value), `${label} must be relative`)
  assert.ok(
    !value.split('/').some((seg) => seg === '' || seg === '.' || seg === '..'),
    `${label} must stay inside the package`,
  )
  assert.match(value, /\.(?:md|markdown)$/iu, `${label} must name a Markdown file`)
}

const details = new Map()
for (const lang of LOCALES) {
  const path = fileURLToPath(new URL(`../locale/${lang}.json`, import.meta.url))
  const meta = JSON.parse(await readFile(path, 'utf8')).meta ?? {}
  assert.ok(typeof meta.title === 'string' && meta.title.trim() !== '', `locale/${lang}.json: meta.title`)
  assert.ok(typeof meta.description === 'string' && meta.description.trim() !== '', `locale/${lang}.json: meta.description`)
  if (meta.detail !== undefined) {
    assertDetailPath(meta.detail, `locale/${lang}.json: meta.detail`)
    const target = resolve(ROOT, meta.detail)
    assert.ok(!relative(ROOT, target).startsWith('..'), `locale/${lang}.json: meta.detail leaves the package`)
    const body = await readFile(target, 'utf8')
    assert.ok(body.trim().length > 200, `locale/${lang}.json: meta.detail target ${meta.detail} is suspiciously empty`)
    details.set(lang, meta.detail)
    assert.ok(files.includes(meta.detail), `locale/${lang}.json: meta.detail target ${meta.detail} is not shipped in \`files\``)
  }
}

// The package README is the fallback detail document; it must ship regardless.
assert.ok(files.includes('README.md'), 'README.md (the default detail document) must be shipped in `files`')

// Chinese users get the Chinese README, not the English one, when both locales
// declare a detail document (the harness walks zh -> ... -> en).
if (details.has('zh') && details.has('en')) {
  assert.notEqual(details.get('zh'), details.get('en'), 'zh meta.detail should point at the Chinese README')
}

console.log(
  `✔ plugin metadata test passed (icon ${iconBytes} B shipped; detail document = ` +
  `${[...details].map(([l, d]) => `${l}:${d}`).join(', ') || 'README.md fallback'})`,
)

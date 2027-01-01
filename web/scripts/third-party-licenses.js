import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

const report = 'dist/third-party-licenses.json'
const output = 'dist/third-party-licenses.txt'

// Vite reports only the modules of the main bundle. These end up in the build
// through the OCR worker, CSS imports, the service worker or a prebuilt bundle.
const unreported = [
  'maplibre-gl',
  'onnxruntime-web',
  'paddleocr',
  'zxing-wasm',
  'tailwindcss',
  'tw-animate-css',
  '@fontsource-variable/inter',
]
const withoutDependencies = ['shadcn']
const serviceWorker = [
  'workbox-core',
  'workbox-expiration',
  'workbox-precaching',
  'workbox-routing',
  'workbox-strategies',
]

const notes = {
  'onnxruntime-web':
    'The WebAssembly binary contains further components, listed at\nhttps://github.com/microsoft/onnxruntime/blob/main/ThirdPartyNotices.txt',
  'zxing-wasm':
    'The WebAssembly binary contains zxing-cpp, licensed under Apache-2.0:\nhttps://github.com/zxing-cpp/zxing-cpp',
}

const standardTexts = {
  MIT: `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
  ISC: `Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.`,
}

const packages = new Map()

function findPackage(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(candidate)) return realpathSync(candidate)
    if (dir === dirname(dir)) throw new Error(`package ${name} not found`)
  }
}

function add(name, from, recursive) {
  if (name.startsWith('@types/')) return
  const dir = findPackage(name, from)
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const key = `${name} ${manifest.version}`
  if (packages.has(key)) return

  const text = readdirSync(dir)
    .filter((file) => /^(licen[cs]e|copying|notice)/i.test(file))
    .map((file) => readFileSync(join(dir, file), 'utf8').trim())
    .join('\n\n')
  packages.set(key, { name, license: manifest.license, text, manifest })

  if (!recursive) return
  for (const dependency of Object.keys(manifest.dependencies ?? {})) {
    add(dependency, dir, true)
  }
}

function fallbackText({ name, license, manifest }) {
  const text = standardTexts[license]
  if (!text) throw new Error(`${name} has no license text`)
  const author = manifest?.author?.name ?? manifest?.author
  const repository = manifest?.repository?.url ?? manifest?.repository
  return [
    `The package contains no license file and declares the ${license} license.`,
    author && `Author: ${author}`,
    repository && `Repository: ${repository}`,
    `\n${text}`,
  ]
    .filter(Boolean)
    .join('\n')
}

const root = process.cwd()
for (const name of unreported) add(name, root, true)
for (const name of withoutDependencies) add(name, root, false)
const workboxBuild = findPackage(
  'workbox-build',
  findPackage('vite-plugin-pwa', root),
)
for (const name of serviceWorker) add(name, workboxBuild, false)

for (const entry of JSON.parse(readFileSync(report, 'utf8'))) {
  const key = `${entry.name} ${entry.version}`
  if (packages.has(key)) continue
  const direct = join(root, 'node_modules', entry.name, 'package.json')
  packages.set(key, {
    name: entry.name,
    license: entry.identifier,
    text: entry.text?.trim(),
    manifest: existsSync(direct)
      ? JSON.parse(readFileSync(direct, 'utf8'))
      : undefined,
  })
}

packages.set('PP-OCRv5 text recognition models', {
  license: 'Apache-2.0',
  text: `Unmodified models from https://github.com/PaddlePaddle/PaddleOCR\n\n${readFileSync('src/lib/ocr/LICENSE', 'utf8').trim()}`,
})

const separator = '='.repeat(80)
const sections = [...packages]
  .sort(([a], [b]) => a.localeCompare(b, 'en'))
  .map(([title, entry]) =>
    [
      separator,
      `${title} (${entry.license})`,
      separator,
      '',
      ...(notes[entry.name] ? [notes[entry.name], ''] : []),
      entry.text || fallbackText(entry),
      '',
    ].join('\n'),
  )

writeFileSync(
  output,
  `nimap includes the following third-party software.\n\n${sections.join('\n')}`,
)
rmSync(report)

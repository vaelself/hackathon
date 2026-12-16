import { copyFile, mkdir } from 'node:fs/promises'
import { files } from './serve.js'

// На Pages уходит тот же набор ресурсов, что и на локальный сервер.
const root = new URL('../', import.meta.url)
const target = new URL('tmp/site/', root)
for (const file of files) {
  const destination = new URL(file, target)
  await mkdir(new URL('.', destination), { recursive: true })
  await copyFile(new URL(file, root), destination)
}
console.log('Подготовлено файлов для GitHub Pages в tmp/site:', files.size)

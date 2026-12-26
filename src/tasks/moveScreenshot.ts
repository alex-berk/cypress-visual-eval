import fs from 'fs'
import path from 'path'

export function moveScreenshot(src: string, name: string, to: string): string {
  const dest = path.join(to, `${name}.png`)

  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.renameSync(src, dest)

  return dest
}

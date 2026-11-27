// Renders the brand SVGs into every icon file the app and its installers need.
// Run with: npm run icons
import { app, BrowserWindow, nativeImage } from 'electron'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const at = (...p) => join(root, ...p)

const flameSvg = readFileSync(at('brand/flame.svg'), 'utf8')
// The flame's contents without the outer <svg> wrapper, so it can sit inside other artwork.
const flameInner = flameSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')

// App icon: a dark rounded tile so the glow has something to shine against.
// The tile is inset to match the margins macOS expects of a 1024 icon.
const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <radialGradient id="tile" cx="0.5" cy="0.66" r="0.75">
      <stop offset="0" stop-color="#3A1608"/>
      <stop offset="0.5" stop-color="#1A0B10"/>
      <stop offset="1" stop-color="#08060C"/>
    </radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.22"/>
      <stop offset="0.4" stop-color="#FFFFFF" stop-opacity="0.03"/>
      <stop offset="1" stop-color="#FF7A1A" stop-opacity="0.25"/>
    </linearGradient>
    <filter id="drop" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#000" flood-opacity="0.35"/>
    </filter>
    <clipPath id="clip"><rect x="100" y="100" width="824" height="824" rx="186"/></clipPath>
  </defs>
  <rect x="100" y="100" width="824" height="824" rx="186" fill="url(#tile)" filter="url(#drop)"/>
  <g clip-path="url(#clip)">
    <svg x="82" y="82" width="860" height="860" viewBox="0 0 512 512" overflow="visible">${flameInner}</svg>
  </g>
  <rect x="102" y="102" width="820" height="820" rx="184" fill="none" stroke="url(#rim)" stroke-width="4"/>
</svg>`

// Installer window (macOS .dmg): app on the left, Applications on the right.
// Finder draws the icon labels black in light mode and white in dark mode, so the
// background is a mid-tone ember that both stay readable on.
const dmgSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 400">
  <defs>
    <radialGradient id="bg" cx="0.5" cy="0.45" r="0.8">
      <stop offset="0" stop-color="#FFB04A"/>
      <stop offset="0.55" stop-color="#F0742A"/>
      <stop offset="1" stop-color="#C9431F"/>
    </radialGradient>
  </defs>
  <rect width="660" height="400" fill="url(#bg)"/>
  <path d="M290 190 H368 M354 176 L370 190 L354 204" fill="none" stroke="#3A1206" stroke-width="5"
    stroke-linecap="round" stroke-linejoin="round" opacity="0.8"/>
  <text x="330" y="340" text-anchor="middle" fill="#3A1206" opacity="0.85" font-weight="600"
    font-family="-apple-system, 'Helvetica Neue', sans-serif" font-size="15">Drag FireAI to Applications</text>
</svg>`

// One hidden page does all the drawing: it paints each SVG onto a canvas at the exact
// pixel size asked for, which keeps transparency and ignores the screen's scale factor.
let page
async function render(svg, width, height) {
  if (!page) {
    page = new BrowserWindow({ show: false })
    await page.loadURL('data:text/html,<html><body></body></html>')
  }
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  const dataUrl = await page.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = ${width}
      canvas.height = ${height}
      canvas.getContext('2d').drawImage(img, 0, 0, ${width}, ${height})
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => reject(new Error('The SVG could not be drawn.'))
    img.src = ${JSON.stringify(src)}
  })`)
  return nativeImage.createFromDataURL(dataUrl)
}

const png = (image, size) => image.resize({ width: size, height: size, quality: 'best' }).toPNG()

/** A Windows .ico holding PNG images at several sizes. */
function ico(image, sizes) {
  const images = sizes.map((s) => png(image, s))
  const header = Buffer.alloc(6 + 16 * images.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach((data, i) => {
    const e = 6 + 16 * i
    header.writeUInt8(sizes[i] % 256, e) // 256 is stored as 0
    header.writeUInt8(sizes[i] % 256, e + 1)
    header.writeUInt16LE(1, e + 4)
    header.writeUInt16LE(32, e + 6)
    header.writeUInt32LE(data.length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += data.length
  })
  return Buffer.concat([header, ...images])
}

async function main() {
  app.dock?.hide()

  const icon = await render(iconSvg, 1024, 1024)
  const flame = await render(flameSvg, 1024, 1024)

  writeFileSync(at('brand/icon.svg'), iconSvg)
  writeFileSync(at('brand/icon-1024.png'), icon.toPNG())
  writeFileSync(at('brand/flame-1024.png'), flame.toPNG())

  // Packaging: electron-builder reads these from build/.
  writeFileSync(at('build/icon.png'), icon.toPNG())
  writeFileSync(at('build/icon.ico'), ico(icon, [16, 24, 32, 48, 64, 128, 256]))
  const iconset = at('build/icon.iconset')
  rmSync(iconset, { recursive: true, force: true })
  mkdirSync(iconset)
  for (const s of [16, 32, 128, 256, 512]) {
    writeFileSync(join(iconset, `icon_${s}x${s}.png`), png(icon, s))
    writeFileSync(join(iconset, `icon_${s}x${s}@2x.png`), png(icon, s * 2))
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', at('build/icon.icns')])
  rmSync(iconset, { recursive: true })

  writeFileSync(at('build/background.png'), (await render(dmgSvg, 660, 400)).toPNG())
  writeFileSync(at('build/background@2x.png'), (await render(dmgSvg, 1320, 800)).toPNG())

  // Runtime: window icon on Linux, Dock icon while developing.
  writeFileSync(at('resources/icon.png'), png(icon, 512))
  // The Chrome extension's toolbar and store sizes.
  for (const s of [16, 32, 48, 128]) {
    writeFileSync(at(`extensions/fire-ai-bookmarker/public/icons/icon-${s}.png`), png(icon, s))
  }
  // In-app logo.
  copyFileSync(at('brand/flame.svg'), at('src/renderer/src/assets/logo.svg'))
  console.log('Icons written.')
}

// Electron only becomes ready after this module has finished loading, so the work
// must start from a callback rather than a top-level await.
app
  .whenReady()
  .then(main)
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => app.quit())

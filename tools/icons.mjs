// public/mark.svg is the master. Keep its three aligned takes and the
// playable syllable in every variant, including the transparent header.
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const mark = readFileSync('public/mark.svg', 'utf8')
const layers = mark.match(/<g id="st-layers">([\s\S]*?)<\/g>/)?.[1]?.replaceAll('\n  ', '\n')
const seeds = mark.match(/<g id="st-seeds"[^>]*>([\s\S]*?)<\/g>/)?.[1]?.replaceAll('\n  ', '\n')
if (!layers || !seeds) throw Error('Missing st-layers or st-seeds in public/mark.svg')

// The selected tab and the standing waves on the free practice keyboard.
const stage = layers
  .replace('url(#st-leaves)', '#dbff78')
  .replace('url(#st-voice)', '#dbff78')
  .replace('url(#st-take)', '#9fdd68')
  .replace('url(#st-guide)', '#4dca96')
if (stage.includes('url(')) throw Error('Unknown palette in public/mark.svg')
writeFileSync(
  'src/berry.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 -1 120 124">
  <!-- Generated from public/mark.svg by npm run icons. -->
  <g>${stage}</g>
  <g fill="#0e1011">${seeds}</g>
</svg>\n`,
)

// 108 dp adaptive canvas, artwork inside the central 66 dp circle.
const foreground = mark
  .replace('0 0 128 128', '-40 -42 208 208')
  .replace(/<rect [^>]+\/>/, '')
  .replace(/<g transform="translate\(64 66\)[^"]*">/, '<g>')
// Preserve the cutouts on launchers that tint just the alpha channel.
const stencil = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="-40 -42 208 208">
  <mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="128" height="128">
    <rect width="128" height="128" fill="white"/>
    <g fill="black">${seeds}</g>
  </mask>
  <g mask="url(#cut)" fill="white">${layers.replaceAll(/ fill="url\(#[^)]*\)"/g, '')}</g>
</svg>`
const tmp = mkdtempSync(join(tmpdir(), 'stvorhy-icons-'))
const out = join(tmp, 'generated')
const icons = (input, ...sizes) =>
  execFileSync(
    process.execPath,
    [
      'node_modules/@tauri-apps/cli/tauri.js',
      'icon',
      join(tmp, input),
      '-o',
      out,
      ...sizes.flatMap((size) => ['-p', String(size)]),
    ],
    { stdio: 'inherit' },
  )
try {
  writeFileSync(join(tmp, 'mark.svg'), mark)
  writeFileSync(join(tmp, 'foreground.svg'), foreground)
  writeFileSync(join(tmp, 'monochrome.svg'), stencil)
  writeFileSync(
    join(tmp, 'icons.json'),
    JSON.stringify({
      default: 'mark.svg',
      bg_color: '#111416',
      android_fg: 'foreground.svg',
      android_monochrome: 'monochrome.svg',
    }),
  )
  icons('icons.json')
  const res = 'src-tauri/gen/android/app/src/main/res'
  const android = join(out, 'android')
  cpSync(android, res, { recursive: true })
  copyFileSync(
    join(android, 'mipmap-anydpi-v26/ic_launcher.xml'),
    join(res, 'mipmap-anydpi-v26/ic_launcher_round.xml'),
  )
  cpSync(out, 'src-tauri/icons', { recursive: true, filter: (file) => file !== android })
  icons('mark.svg', 192, 512)
  for (const size of [192, 512]) {
    const file = `${size}x${size}.png`
    copyFileSync(join(out, file), join('public', file))
  }
  writeFileSync(
    join(tmp, 'maskable.svg'),
    mark.replace('rx="31"', 'rx="0"').replace('scale(0.92)', 'scale(0.80)'),
  )
  icons('maskable.svg', 512)
  copyFileSync(join(out, '512x512.png'), 'public/maskable.png')
  writeFileSync(join(tmp, 'touch.svg'), mark.replace('rx="31"', 'rx="0"'))
  icons('touch.svg', 180)
  copyFileSync(join(out, '180x180.png'), 'public/apple-touch-icon.png')
} finally {
  rmSync(tmp, { recursive: true })
}

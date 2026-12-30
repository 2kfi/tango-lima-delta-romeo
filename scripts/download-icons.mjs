import fs from 'node:fs'
import path from 'node:path'

const icons = [
  'add','arrow_forward','chat_bubble_outline','chevron_right','close','code',
  'content_copy','create_new_folder','dashboard','delete','dock_to_right','draw',
  'edit','expand_more','folder_open','forum','person_add','play_arrow','redo',
  'remove','search','send','undo','upload','upload_file',
  'near_me','pan_tool','ink_pen','interests','sticky_note_2','title','north_east','crop_free','image','ink_eraser',
  'back_hand','highlighter','auto_fix_high','center_focus_strong',
  'visibility','visibility_off','folder','description','insert_drive_file','picture_as_pdf'
]

const outDir = path.resolve('src/client/icons')
fs.mkdirSync(outDir, { recursive: true })
const force = process.argv.includes('--force')

for (const name of icons) {
  const file = path.join(outDir, `${name}.svg`)
  if (!force && fs.existsSync(file)) { console.log('exists', name); continue }
  const apiName = name.replace(/_/g, '-')
  const url = `https://api.iconify.design/material-symbols/${apiName}.svg`
  let res
  for (let i = 0; i < 3; i++) {
    res = await fetch(url)
    if (res.status !== 429) break
    await new Promise(r => setTimeout(r, 1500 * (i + 1)))
  }
  if (!res.ok) throw new Error(`icon ${name} (${url}): ${res.status}`)
  let svg = await res.text()
  svg = svg.replace(/width="[^"]*"/, 'width="1em"').replace(/height="[^"]*"/, 'height="1em"')
  if (!svg.includes('currentColor')) svg = svg.replace('<path ', '<path fill="currentColor" ')
  fs.writeFileSync(file, svg.trim() + '\n')
  console.log('downloaded', name)
  await new Promise(r => setTimeout(r, 150))
}

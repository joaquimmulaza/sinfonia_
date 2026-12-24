import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { ZIP_PATH, buildZip } from '../scripts/build-zip.js'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('the zip the app offers matches the source (npm run build)', () => {
    assert.ok(buildZip().equals(readFileSync(ZIP_PATH)), 'run "npm run build" in extension/ and commit the zip')
})

test('every file the manifest names exists, and every site is allowed', () => {
    const manifest = JSON.parse(read('manifest.json'))
    const [script] = manifest.content_scripts
    const files = [...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon), manifest.action.default_popup, manifest.background.service_worker, ...script.js]
    for (const file of files) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file)
    for (const match of script.matches) assert.ok(manifest.host_permissions.includes(match), match)
})

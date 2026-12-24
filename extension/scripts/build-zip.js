// Packs the extension into frontend/public/sinfonia-extension.zip, the file the app offers to download.
// Files are stored uncompressed with a fixed date, so the same source always gives the same zip.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const ZIP_PATH = join(ROOT, '../frontend/public/sinfonia-extension.zip')
const FOLDER = 'sinfonia-extension'
const SHIPPED = ['manifest.json', 'background.js', 'content.js', 'popup.html', 'popup.css', 'popup.js', 'README.md', 'lib', 'icons', 'fonts']
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
})
const crc32 = (data) => {
    let crc = 0xffffffff
    for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
    return (crc ^ 0xffffffff) >>> 0
}

function shippedFiles() {
    return SHIPPED.flatMap((name) => (name.includes('.')
        ? [name]
        : readdirSync(join(ROOT, name)).sort().map((file) => `${name}/${file}`)))
}

export function buildZip() {
    const files = []
    const directory = []
    let offset = 0
    for (const path of shippedFiles()) {
        const data = readFileSync(join(ROOT, path))
        const name = Buffer.from(`${FOLDER}/${path}`)
        const common = Buffer.alloc(26)
        common.writeUInt16LE(20, 0)
        common.writeUInt16LE(DOS_DATE, 8)
        common.writeUInt32LE(crc32(data), 10)
        common.writeUInt32LE(data.length, 14)
        common.writeUInt32LE(data.length, 18)
        common.writeUInt16LE(name.length, 22)
        files.push(Buffer.from('PK\x03\x04', 'latin1'), common, name, data)
        const where = Buffer.alloc(14)
        where.writeUInt32LE(offset, 10)
        directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, where, name)
        offset += 30 + name.length + data.length
    }
    const list = Buffer.concat(directory)
    const count = directory.length / 4
    const end = Buffer.alloc(22)
    end.write('PK\x05\x06', 'latin1')
    end.writeUInt16LE(count, 8)
    end.writeUInt16LE(count, 10)
    end.writeUInt32LE(list.length, 12)
    end.writeUInt32LE(offset, 16)
    return Buffer.concat([...files, list, end])
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
    const zip = buildZip()
    writeFileSync(ZIP_PATH, zip)
    console.log(`${ZIP_PATH} (${(zip.length / 1024).toFixed(0)} KB)`)
}

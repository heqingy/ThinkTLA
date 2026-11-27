// A small ZIP writer: no compression ("stored"), UTF-8 names, one central
// directory. Spec files are a few kilobytes each, so compression isn't worth a
// dependency. Works in the browser and in Node.

export type ZipEntry = {
  name: string
  data: string | Uint8Array
  /** Unix mode bits, e.g. 0o755 for a script; default 0o644. */
  mode?: number
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** MS-DOS time and date, the format ZIP headers use. */
function dosDateTime(d: Date) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return { time, date }
}

/** Build a .zip archive holding `entries`, in order. */
export function zip(entries: ZipEntry[], modified: Date = new Date()): Uint8Array {
  const enc = new TextEncoder()
  const { time, date } = dosDateTime(modified)
  const files = entries.map((e) => {
    const name = enc.encode(e.name)
    const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data
    return { name, data, crc: crc32(data), mode: e.mode ?? 0o644 }
  })
  const localSize = files.reduce((s, f) => s + 30 + f.name.length + f.data.length, 0)
  const centralSize = files.reduce((s, f) => s + 46 + f.name.length, 0)
  const out = new Uint8Array(localSize + centralSize + 22)
  const view = new DataView(out.buffer)
  let p = 0
  const u16 = (v: number) => {
    view.setUint16(p, v, true)
    p += 2
  }
  const u32 = (v: number) => {
    view.setUint32(p, v >>> 0, true)
    p += 4
  }
  const bytes = (b: Uint8Array) => {
    out.set(b, p)
    p += b.length
  }
  const UTF8 = 0x0800
  const offsets: number[] = []
  for (const f of files) {
    offsets.push(p)
    u32(0x04034b50) // local file header
    u16(20) // version needed: 2.0
    u16(UTF8)
    u16(0) // stored
    u16(time)
    u16(date)
    u32(f.crc)
    u32(f.data.length)
    u32(f.data.length)
    u16(f.name.length)
    u16(0) // no extra field
    bytes(f.name)
    bytes(f.data)
  }
  const centralStart = p
  files.forEach((f, i) => {
    u32(0x02014b50) // central directory header
    u16(0x0314) // made by: Unix, 2.0
    u16(20)
    u16(UTF8)
    u16(0)
    u16(time)
    u16(date)
    u32(f.crc)
    u32(f.data.length)
    u32(f.data.length)
    u16(f.name.length)
    u16(0) // extra
    u16(0) // comment
    u16(0) // disk
    u16(0) // internal attributes
    u32(((0o100000 | f.mode) << 16) >>> 0) // a regular file, rw-r--r-- unless the entry says otherwise
    u32(offsets[i])
    bytes(f.name)
  })
  const centralLength = p - centralStart
  u32(0x06054b50) // end of central directory
  u16(0)
  u16(0)
  u16(files.length)
  u16(files.length)
  u32(centralLength)
  u32(centralStart)
  u16(0)
  return out
}

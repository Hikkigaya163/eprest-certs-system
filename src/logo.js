import { crc32, deflateSync } from 'node:zlib'
import { requireThat } from './domain.js'

// The browser sends dimensions and RGBA pixels, never the original file or its metadata.
// Encode just the three required PNG chunks. Each scanline uses filter 0.
function chunk(tag, payload) {
  const out = Buffer.alloc(12 + payload.length)
  out.writeUInt32BE(payload.length)
  out.write(tag, 4, 'ascii')
  payload.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
  return out
}
export function encodeLogo(bytes) {
  const invalid = 'Escolha uma imagem válida para o logotipo.'
  requireThat(Buffer.isBuffer(bytes) && bytes.length >= 12, invalid)
  const width = bytes.readUInt32BE(0)
  const height = bytes.readUInt32BE(4)
  requireThat(width > 0 && height > 0 && width <= 1024 && height <= 480, invalid)
  const stride = width * 4
  requireThat(bytes.length === 8 + height * stride, invalid)
  const rows = Buffer.alloc((stride + 1) * height)
  let visible = false
  for (let y = 0; y < height; y++) {
    const offset = 8 + y * stride
    bytes.copy(rows, 1 + y * (stride + 1), offset, offset + stride)
    if (!visible) {
      for (let p = offset; p < offset + stride; p += 4) {
        if (bytes[p + 3] > 15 && Math.min(bytes[p], bytes[p + 1], bytes[p + 2]) < 245) {
          visible = true
          break
        }
      }
    }
  }
  requireThat(visible, 'O logotipo precisa ser visível sobre o fundo branco do certificado.')
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  return {
    width,
    height,
    png: Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  }
}

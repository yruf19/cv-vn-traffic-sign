// The CNN notebook applies EXIF orientation. MobileNetV2 uses the encoded pixel order.
function findJpegExif(view) {
  let offset = 2
  while (offset + 4 <= view.byteLength && view.getUint8(offset) === 0xff) {
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++
    if (offset + 3 > view.byteLength) break
    const marker = view.getUint8(offset++)
    if (marker === 0xda || marker === 0xd9) break
    const length = view.getUint16(offset)
    const end = offset + length
    if (length < 2 || end > view.byteLength) break
    const start = offset + 2
    if (marker === 0xe1 && end - start >= 6 &&
        view.getUint32(start) === 0x45786966 && view.getUint16(start + 4) === 0) {
      return { start, end }
    }
    offset = end
  }
}

function findChunkExif(view, png) {
  let offset = png ? 8 : 12
  while (offset + 12 <= view.byteLength) {
    const length = view.getUint32(png ? offset : offset + 4, !png)
    const type = view.getUint32(png ? offset + 4 : offset)
    const start = offset + 8
    const end = start + length
    const next = end + (png ? 4 : length % 2)
    if (next > view.byteLength) break
    if (type === (png ? 0x65584966 : 0x45584946)) {
      return { start, end, chunkStart: offset, chunkEnd: next }
    }
    offset = next
  }
}

function readOrientation(view, range) {
  if (!range) return
  let { start, end } = range
  if (end - start >= 6 &&
      view.getUint32(start) === 0x45786966 && view.getUint16(start + 4) === 0) start += 6
  if (end - start < 8) return

  const order = view.getUint16(start)
  if (order !== 0x4949 && order !== 0x4d4d) return
  const littleEndian = order === 0x4949
  if (view.getUint16(start + 2, littleEndian) !== 42) return
  const directory = start + view.getUint32(start + 4, littleEndian)
  if (directory + 2 > end) return

  const count = view.getUint16(directory, littleEndian)
  for (let index = 0; index < count; index++) {
    const offset = directory + 2 + 12 * index
    if (offset + 12 > end) break
    if (view.getUint16(offset, littleEndian) === 0x0112 &&
        view.getUint16(offset + 2, littleEndian) === 3 &&
        view.getUint32(offset + 4, littleEndian) === 1) {
      const position = offset + 8
      const orientation = view.getUint16(position, littleEndian)
      if (orientation >= 2 && orientation <= 8) return { orientation, position, littleEndian }
      break
    }
  }
}

export async function imageSource(file) {
  const buffer = await file.arrayBuffer()
  const view = new DataView(buffer)
  let type
  let exif
  if (view.byteLength >= 2 && view.getUint16(0) === 0xffd8) {
    type = 'image/jpeg'
    exif = findJpegExif(view)
  } else if (view.byteLength >= 8 &&
             view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    type = 'image/png'
    exif = findChunkExif(view, true)
  } else if (view.byteLength >= 12 &&
             view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) {
    type = 'image/webp'
    exif = findChunkExif(view, false)
  } else {
    throw new Error('Định dạng ảnh phải là JPG, PNG hoặc WebP.')
  }

  const tag = readOrientation(view, exif)
  if (!tag) return { blob: file, orientation: 1 }

  if (type === 'image/png') {
    // Remove the EXIF chunk together with its checksum.
    const blob = new Blob([file.slice(0, exif.chunkStart), file.slice(exif.chunkEnd)], { type })
    return { blob, orientation: tag.orientation }
  }
  view.setUint16(tag.position, 1, tag.littleEndian)
  return { blob: new Blob([buffer], { type }), orientation: tag.orientation }
}

export function getPixels(bitmap, orientation) {
  const { width, height } = bitmap
  const swap = orientation >= 5
  const canvas = new OffscreenCanvas(swap ? height : width, swap ? width : height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const transform = [
    [1, 0, 0, 1, 0, 0],
    [-1, 0, 0, 1, width, 0],
    [-1, 0, 0, -1, width, height],
    [1, 0, 0, -1, 0, height],
    [0, 1, 1, 0, 0, 0],
    [0, 1, -1, 0, height, 0],
    [0, -1, -1, 0, height, width],
    [0, -1, 1, 0, 0, width],
  ]
  context.setTransform(...transform[orientation - 1])
  context.drawImage(bitmap, 0, 0)
  return context.getImageData(0, 0, canvas.width, canvas.height)
}

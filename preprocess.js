const mean = new Float32Array([0.485, 0.456, 0.406])
const std = new Float32Array([0.229, 0.224, 0.225])
const precision = 1 << 22

function roundToEven(value) {
  const lower = Math.floor(value)
  return value - lower === 0.5 ? lower + (lower % 2) : Math.round(value)
}

function bilinearWeights(inputSize, outputSize) {
  const scale = inputSize / outputSize
  const radius = Math.max(1, scale)
  return Array.from({ length: outputSize }, (_, index) => {
    const center = (index + 0.5) * scale
    const start = Math.max(0, Math.trunc(center - radius + 0.5))
    const end = Math.min(inputSize, Math.trunc(center + radius + 0.5))
    const weights = Array.from({ length: end - start }, (_, offset) =>
      Math.max(0, 1 - Math.abs((start + offset - center + 0.5) / radius))
    )
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    return { start, weights: weights.map(weight => Math.round((weight / total) * precision)) }
  })
}

// Pillow widens the bilinear filter when shrinking and rounds each pass to 8 bits.
function resample(data, width, height, target, horizontal) {
  const inputSize = horizontal ? width : height
  if (inputSize === target) return data

  const outWidth = horizontal ? target : width
  const outHeight = horizontal ? height : target
  const stride = horizontal ? 4 : width * 4
  const out = new Uint8Array(outWidth * outHeight * 4)
  const table = bilinearWeights(inputSize, target)

  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const { start, weights } = table[horizontal ? x : y]
      let source = horizontal ? (y * width + start) * 4 : (start * width + x) * 4
      let red = precision / 2
      let green = precision / 2
      let blue = precision / 2
      for (const weight of weights) {
        red += data[source] * weight
        green += data[source + 1] * weight
        blue += data[source + 2] * weight
        source += stride
      }
      const offset = (y * outWidth + x) * 4
      out[offset] = red >> 22
      out[offset + 1] = green >> 22
      out[offset + 2] = blue >> 22
    }
  }
  return out
}

export function makeInput({ data, width, height }, targetWidth, targetHeight, letterbox) {
  const scale = Math.min(targetWidth / width, targetHeight / height)
  const resizedWidth = letterbox ? Math.max(1, roundToEven(width * scale)) : targetWidth
  const resizedHeight = letterbox ? Math.max(1, roundToEven(height * scale)) : targetHeight
  const left = roundToEven((targetWidth - resizedWidth) / 2)
  const top = roundToEven((targetHeight - resizedHeight) / 2)
  const horizontal = resample(data, width, height, resizedWidth, true)
  const resized = resample(horizontal, resizedWidth, height, resizedHeight, false)
  const planeSize = targetWidth * targetHeight
  const tensor = new Float32Array(3 * planeSize)

  for (let y = 0; y < resizedHeight; y++) {
    for (let x = 0; x < resizedWidth; x++) {
      const source = (y * resizedWidth + x) * 4
      const destination = (y + top) * targetWidth + x + left
      for (let channel = 0; channel < 3; channel++) {
        const unit = Math.fround(resized[source + channel] / 255)
        tensor[channel * planeSize + destination] = letterbox
          ? unit
          : Math.fround(unit - mean[channel]) / std[channel]
      }
    }
  }

  return tensor
}

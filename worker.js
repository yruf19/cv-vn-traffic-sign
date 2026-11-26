import { getPixels, imageSource } from './image-input.js'
import { makeInput } from './preprocess.js'

const displayLabels = {
  Chi_dan: 'Chỉ dẫn',
  bien_phu: 'Biển phụ',
  cam: 'Biển cấm',
  hieu_lenh: 'Hiệu lệnh',
  nguy_hiem: 'Nguy hiểm',
}
const modelFiles = {
  cnn: {
    url: './models/cnn_model/traffic_sign_cnn.onnx',
    labels: './models/cnn_model/metadata.json',
  },
  mobilenetv2: {
    url: './models/mobilenetv2_model/mobilenetv2_bienbao.onnx',
    labels: './models/mobilenetv2_model/labels.json',
  },
}

let ort
const sessions = new Map()

async function loadRuntime() {
  if (ort) return
  try {
    ort = await import('./vendor/onnxruntime-web/ort.wasm.min.mjs')
    ort.env.wasm.numThreads = 1
  } catch (error) {
    console.error(error)
    throw new Error('Không tải được ONNX Runtime Web từ thư mục demo.')
  }
}

async function loadModel(key, files) {
  if (sessions.has(key)) return
  try {
    const [labelsResponse, modelResponse] = await Promise.all([
      fetch(new URL(files.labels, import.meta.url)),
      fetch(new URL(files.url, import.meta.url)),
    ])
    if (!labelsResponse.ok || !modelResponse.ok) throw new Error('Không tìm thấy tệp của ' + key)
    const metadata = await labelsResponse.json()
    const isCnn = key === 'cnn'
    const labels = isCnn ? metadata.class_names : metadata
    if (labels.length !== Object.keys(displayLabels).length ||
        new Set(labels).size !== labels.length ||
        !labels.every(label => Object.hasOwn(displayLabels, label))) {
      throw new Error('Danh sách nhãn không hợp lệ.')
    }
    const [height, width] = isCnn ? metadata.preprocessing.resize : [224, 224]
    const input = isCnn ? metadata.input_name : 'input'
    const output = isCnn ? metadata.output_name : 'logits'
    const modelBytes = new Uint8Array(await modelResponse.arrayBuffer())
    const session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'] })
    if (!session.inputNames.includes(input) || !session.outputNames.includes(output)) {
      await session.release()
      throw new Error('Tên tensor của model không khớp cấu hình.')
    }
    sessions.set(key, { session, labels, input, output, height, width })
  } catch (error) {
    console.error('Không nạp được ' + key, error)
  }
}

async function predict(key, bitmap, orientation) {
  const model = sessions.get(key)
  if (!model) return { error: 'Không nạp được mô hình.' }

  const isCnn = key === 'cnn'
  let values
  let output
  try {
    const pixels = getPixels(bitmap, isCnn ? orientation : 1)
    const data = makeInput(pixels, model.width, model.height, isCnn)
    values = new ort.Tensor('float32', data, [1, 3, model.height, model.width])
    const result = await model.session.run({ [model.input]: values }, [model.output])
    output = result[model.output]
    const logits = output.data
    if (logits.length !== model.labels.length || !logits.every(Number.isFinite)) {
      throw new Error('Tensor đầu ra không hợp lệ.')
    }
    let best = 0
    for (let i = 1; i < logits.length; i++) {
      if (logits[i] > logits[best]) best = i
    }
    const total = logits.reduce((sum, logit) => sum + Math.exp(logit - logits[best]), 0)
    const classId = model.labels[best]
    return { class_id: classId, label: displayLabels[classId], score: 1 / total }
  } catch (error) {
    console.error('Lỗi dự đoán của ' + key, error)
    return { error: 'Mô hình gặp lỗi khi phân loại ảnh này.' }
  } finally {
    values?.dispose()
    output?.dispose()
  }
}

async function classifyImage(file) {
  const row = { filename: file.name }
  let source
  try {
    source = await imageSource(file)
  } catch (error) {
    return { ...row, error: error.message }
  }

  let bitmap
  try {
    bitmap = await createImageBitmap(source.blob, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    })
    if (bitmap.width * bitmap.height > 89_478_485) {
      return { ...row, error: 'Kích thước ảnh quá lớn.' }
    }

    return {
      ...row,
      models: {
        cnn: await predict('cnn', bitmap, source.orientation),
        mobilenetv2: await predict('mobilenetv2', bitmap, source.orientation),
      },
    }
  } catch (error) {
    console.error(error)
    return { ...row, error: 'Không đọc được dữ liệu ảnh.' }
  } finally {
    bitmap?.close()
  }
}

self.addEventListener('message', async ({ data: { files } }) => {
  try {
    if (typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') {
      throw new Error('Trình duyệt này không hỗ trợ xử lý ảnh. Hãy thử với trình duyệt mới hơn.')
    }
    if (sessions.size < Object.keys(modelFiles).length) {
      self.postMessage({ type: 'progress', message: 'Đang tải ONNX Runtime Web và các mô hình…' })
      await loadRuntime()
      await Promise.all(Object.entries(modelFiles).map(([key, paths]) => loadModel(key, paths)))
      if (!sessions.size) {
        throw new Error('Không nạp được hai mô hình. Hãy kiểm tra thư mục models và các tệp ONNX Runtime Web.')
      }
    }

    const results = []
    for (const file of files) {
      self.postMessage({
        type: 'progress',
        message: `Đang phân loại ảnh ${results.length + 1}/${files.length}…`,
      })
      results.push(await classifyImage(file))
    }
    self.postMessage({ type: 'result', results })
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message })
  }
})

import { setupDemo } from './demo-ui.js'

async function loadSample(id) {
  const response = await fetch(new URL('./samples/' + id + '.png', import.meta.url))
  if (!response.ok) throw new Error('Sample request failed')
  return new File([await response.blob()], id + '.png', { type: 'image/png' })
}

let worker
function predict(files, onProgress) {
  worker ??= new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  const currentWorker = worker

  return new Promise((resolve, reject) => {
    function cleanup() {
      currentWorker.removeEventListener('message', receive)
      currentWorker.removeEventListener('error', onError)
      currentWorker.removeEventListener('messageerror', onError)
    }

    function fail(message) {
      cleanup()
      currentWorker.terminate()
      worker = undefined
      reject(new Error(message))
    }

    function receive({ data }) {
      if (data.type === 'progress') {
        onProgress(data.message)
      } else if (data.type === 'result') {
        cleanup()
        resolve(data.results)
      } else if (data.type === 'error') {
        fail(data.message)
      }
    }

    function onError(event) {
      console.error(event)
      fail('Không chạy được bộ xử lý ảnh. Hãy mở demo qua máy chủ tệp tĩnh bằng trình duyệt mới.')
    }

    currentWorker.addEventListener('message', receive)
    currentWorker.addEventListener('error', onError)
    currentWorker.addEventListener('messageerror', onError)
    try {
      currentWorker.postMessage({ files })
    } catch (error) {
      onError(error)
    }
  })
}

setupDemo({ loadSample, predict })

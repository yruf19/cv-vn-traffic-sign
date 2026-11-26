export function setupDemo({ loadSample, predict }) {
  const byId = (id) => document.getElementById(id)
  const fileInput = byId('files')
  const choose = byId('choose')
  const drop = byId('drop')
  const queue = byId('queue')
  const notice = byId('file-notice')
  const run = byId('run')
  const sampleButton = byId('samples')
  const results = byId('results')
  const empty = byId('empty')
  const resultsNote = byId('results-note')
  const maxFiles = 5
  const maxBytes = 10_000_000
  const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
  const sampleIds = ['bien-cam', 'nguy-hiem', 'chi-dan']
  const scoreFormat = new Intl.NumberFormat('vi-VN', {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  })

  let images = []
  let predictions = null
  let operation = null
  let requestError = ''

  function element(tag, className, value = '') {
    const node = document.createElement(tag)
    node.className = className
    node.textContent = value
    return node
  }

  function makeImage(image, className, alt) {
    const preview = element('img', className)
    preview.src = image.url
    preview.alt = alt
    return preview
  }

  function modelCard(name, prediction, style) {
    const card = element('div', style)
    card.append(element('p', 'model-name', name))
    if (prediction.error) {
      card.append(element('p', 'model-error', prediction.error))
      return card
    }

    const scoreLine = element('div', 'score')
    const bar = element('progress', 'meter')
    bar.max = 1
    bar.value = prediction.score
    bar.setAttribute('aria-label', 'Điểm dự đoán ' + name)
    scoreLine.append(bar, element('span', '', scoreFormat.format(prediction.score)))
    card.append(element('p', 'model-label', prediction.label), scoreLine)
    return card
  }

  function resultCard(image, result) {
    const card = element('article', 'result')
    const head = element('div', 'result-top')
    head.append(element('h3', '', image.file.name))
    card.append(head)

    if (result.error) {
      card.append(element('p', 'result-error', result.error))
      return card
    }

    const { cnn, mobilenetv2 } = result.models
    if (!cnn.error && !mobilenetv2.error) {
      const agrees = cnn.class_id === mobilenetv2.class_id
      head.append(element(
        'span',
        agrees ? 'match-status' : 'match-status disagree',
        agrees ? 'Trùng dự đoán' : 'Khác dự đoán'
      ))
    }

    const layout = element('div', 'result-layout')
    const models = element('div', 'model-grid')
    models.append(modelCard('CNN', cnn, 'model'), modelCard('MobileNetV2', mobilenetv2, 'model mobile'))
    const preview = image.url
      ? makeImage(image, 'result-img', 'Ảnh đầu vào ' + image.file.name)
      : element('div', 'result-img result-preview-empty', 'Không có ảnh xem trước')
    layout.append(preview, models)
    card.append(layout)
    return card
  }

  function showNotice(message = '') {
    notice.textContent = message
    notice.hidden = !message
  }

  function releasePreview(image) {
    if (image.url) URL.revokeObjectURL(image.url)
  }

  function removeImage(index) {
    const [removed] = images.splice(index, 1)
    releasePreview(removed)
    predictions?.splice(index, 1)
    requestError = ''
    showNotice()
    render()
    const next = queue.querySelectorAll('button')[index] ?? queue.lastElementChild?.querySelector('button') ?? choose
    next.focus()
  }

  function queueRow(image, index) {
    const row = element('li', '')
    const name = element('span', 'filename', image.file.name)
    name.title = image.file.name
    const remove = element('button', 'remove', '×')
    remove.type = 'button'
    remove.disabled = Boolean(operation)
    remove.setAttribute('aria-label', 'Xóa ' + image.file.name)
    remove.addEventListener('click', () => removeImage(index))
    const preview = image.url
      ? makeImage(image, 'thumb', '')
      : element('span', 'thumb queue-placeholder', '?')
    if (!image.url) preview.title = 'Không xem trước được ảnh'
    row.append(preview, name, remove)
    return row
  }

  function render() {
    byId('count').textContent = images.length + ' / ' + maxFiles
    choose.disabled = Boolean(operation)
    sampleButton.disabled = Boolean(operation)
    run.disabled = !images.length || Boolean(operation)
    byId('run-label').textContent = operation === 'predict' ? 'Đang phân loại…' : 'Phân loại ảnh'
    queue.replaceChildren(...images.map(queueRow))

    results.setAttribute('aria-busy', String(operation === 'predict'))
    if (predictions?.length) {
      empty.hidden = true
      results.replaceChildren(...images.map((image, index) => resultCard(image, predictions[index])))
      resultsNote.hidden = !predictions.some(result => result.models && Object.values(result.models).some(model => !model.error))
      return
    }

    results.replaceChildren()
    resultsNote.hidden = true
    empty.hidden = false
    empty.classList.toggle('empty-error', Boolean(requestError))
    empty.textContent = requestError || (
      operation === 'predict'
        ? 'Đang chạy CNN và MobileNetV2…'
        : images.length
          ? 'Bấm Phân loại ảnh để xem hai dự đoán cạnh nhau.'
          : 'Chọn một ảnh hoặc dùng ảnh mẫu để xem kết quả.'
    )
  }

  async function previewFile(file) {
    const url = URL.createObjectURL(file)
    const preview = new Image()
    preview.src = url
    try {
      await preview.decode()
      return { file, url }
    } catch {
      URL.revokeObjectURL(url)
      return { file, url: null }
    }
  }

  async function addFiles(files) {
    if (operation || !files.length) return
    if (files.length > maxFiles - images.length) {
      showNotice('Mỗi lượt nhận tối đa 5 ảnh. Hãy xóa bớt ảnh hoặc chọn ít tệp hơn.')
      return
    }

    const errors = []
    const compatibleFiles = []
    for (const file of files) {
      const compatible = imageTypes.has(file.type) || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name))
      if (!compatible) {
        errors.push(file.name + ' cần có định dạng JPG, PNG hoặc WebP.')
      } else if (file.size > maxBytes) {
        errors.push(file.name + ' vượt quá 10 MB.')
      } else {
        compatibleFiles.push(file)
      }
    }
    showNotice(errors.join(' '))
    if (!compatibleFiles.length) return

    operation = 'preview'
    render()
    try {
      const newImages = await Promise.all(compatibleFiles.map(previewFile))
      images.push(...newImages)
      predictions = null
      requestError = ''
    } finally {
      operation = null
      render()
    }
  }

  async function loadSamples() {
    operation = 'samples'
    showNotice()
    render()
    try {
      const files = await Promise.all(sampleIds.map(loadSample))
      const sampleImages = await Promise.all(files.map(previewFile))
      images.forEach(releasePreview)
      images = sampleImages
      predictions = null
      requestError = ''
    } catch {
      showNotice('Không tải được ảnh mẫu. Bạn có thể chọn ảnh của mình.')
    } finally {
      operation = null
      render()
    }
  }

  async function classifySelected() {
    if (operation || !images.length) return
    operation = 'predict'
    predictions = null
    requestError = ''
    render()

    try {
      const files = images.map(({ file }) => file)
      const rows = await predict(files, message => { empty.textContent = message })
      if (!Array.isArray(rows) || rows.length !== images.length) {
        throw new Error('Không nhận được kết quả phân loại.')
      }
      predictions = rows
    } catch (error) {
      requestError = error.message || 'Không nhận được kết quả phân loại.'
    } finally {
      operation = null
      render()
    }
  }

  choose.addEventListener('click', () => fileInput.click())
  fileInput.addEventListener('change', () => {
    const files = [...fileInput.files]
    fileInput.value = ''
    void addFiles(files)
  })
  drop.addEventListener('dragover', (event) => {
    event.preventDefault()
    if (!operation) drop.classList.add('drag')
  })
  drop.addEventListener('dragleave', (event) => {
    if (!drop.contains(event.relatedTarget)) drop.classList.remove('drag')
  })
  drop.addEventListener('drop', (event) => {
    event.preventDefault()
    drop.classList.remove('drag')
    void addFiles([...event.dataTransfer.files])
  })
  sampleButton.addEventListener('click', loadSamples)
  run.addEventListener('click', classifySelected)

  render()
}

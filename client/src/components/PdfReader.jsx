import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, FileText, Minus, MoveHorizontal, Plus } from 'lucide-react'
import { GlobalWorkerOptions, TextLayer, getDocument } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import './PdfReader.css'

GlobalWorkerOptions.workerSrc = workerUrl

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3]
const PAGE_GAP = 16 // px between pages, same as the CSS
const SIDE_PADDING = 32 // px of grey around the page in "fit width"

// One page: a placeholder of the right size, drawn only when it comes near
// the visible area (a 200-page course stays light), with a text layer on top
// so the student can select and copy text.
function PdfPage({ pdf, number, size, scale, root }) {
  const boxRef = useRef(null)
  const canvasRef = useRef(null)
  const textRef = useRef(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const box = boxRef.current
    if (!box || !root) return
    const observer = new IntersectionObserver(
      ([entry]) => setNear(entry.isIntersecting),
      { root, rootMargin: '800px 0px' },
    )
    observer.observe(box)
    return () => observer.disconnect()
  }, [root])

  useEffect(() => {
    if (!near) return
    let cancelled = false
    let renderTask = null
    let textLayer = null

    pdf.getPage(number).then((page) => {
      if (cancelled) return
      const viewport = page.getViewport({ scale })
      const ratio = window.devicePixelRatio || 1
      const canvas = canvasRef.current
      canvas.width = Math.floor(viewport.width * ratio)
      canvas.height = Math.floor(viewport.height * ratio)
      renderTask = page.render({
        canvas,
        viewport,
        transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
      })
      renderTask.promise.catch(() => {}) // cancelled when the zoom changes

      const container = textRef.current
      container.replaceChildren()
      textLayer = new TextLayer({
        textContentSource: page.streamTextContent(),
        container,
        viewport,
      })
      textLayer.render().catch(() => {})
    })

    return () => {
      cancelled = true
      renderTask?.cancel()
      textLayer?.cancel()
    }
  }, [near, pdf, number, scale])

  return (
    <div
      ref={boxRef}
      className="pdf-page"
      data-page={number}
      style={{
        width: size.width * scale,
        height: size.height * scale,
        '--total-scale-factor': scale,
      }}
    >
      <canvas ref={canvasRef} className="pdf-canvas" aria-hidden="true" />
      <div ref={textRef} className="textLayer" />
    </div>
  )
}

// The study screen's reader: the stored PDF drawn with PDF.js, with page
// navigation and zoom. `page` + `jump`: every change of `jump` scrolls to
// `page` (a page chip clicked in an answer).
export default function PdfReader({ documentId, title, page = 1, jump = 0 }) {
  const fileUrl = `/api/documents/${documentId}/file`
  const scrollRef = useRef(null)
  const [scrollEl, setScrollEl] = useState(null)
  const [pdf, setPdf] = useState(null)
  const [sizes, setSizes] = useState(null) // page sizes at 100 %
  const [error, setError] = useState(null)
  const [current, setCurrent] = useState(page)
  const [pageInput, setPageInput] = useState(String(page))
  const [zoom, setZoom] = useState('fit') // 'fit' or a number
  const [fitScale, setFitScale] = useState(1)
  const pendingScroll = useRef(page) // page to show once the layout is ready

  const scale = zoom === 'fit' ? fitScale : zoom
  const count = sizes?.length ?? 0

  const setScrollRef = useCallback((el) => {
    scrollRef.current = el
    setScrollEl(el)
  }, [])

  // Load the document and every page size (cheap: no drawing).
  useEffect(() => {
    let cancelled = false
    // A new document gets a fresh component (key), so no state to reset here
    const task = getDocument({ url: fileUrl, withCredentials: true })
    task.promise
      .then(async (doc) => {
        const all = []
        for (let n = 1; n <= doc.numPages; n++) {
          const p = await doc.getPage(n)
          const { width, height } = p.getViewport({ scale: 1 })
          all.push({ width, height })
        }
        if (cancelled) return
        setPdf(doc)
        setSizes(all)
      })
      .catch((err) => {
        if (!cancelled) setError(err)
      })
    return () => {
      cancelled = true
      task.destroy()
    }
  }, [fileUrl])

  // "Fit width" follows the pane's width (window resize, pane switch).
  useEffect(() => {
    if (!scrollEl || !sizes) return
    const widest = Math.max(...sizes.map((s) => s.width))
    const update = () => {
      const available = scrollEl.clientWidth - SIDE_PADDING
      if (available > 0) setFitScale(Math.max(0.25, available / widest))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(scrollEl)
    return () => observer.disconnect()
  }, [scrollEl, sizes])

  const scrollToPage = useCallback((n, behavior = 'auto') => {
    const el = scrollRef.current?.querySelector(`[data-page="${n}"]`)
    if (el) scrollRef.current.scrollTo({ top: el.offsetTop - PAGE_GAP, behavior })
  }, [])

  // A page asked from outside (chip in an answer, ?page= in the address)
  useEffect(() => {
    pendingScroll.current = page
    if (sizes) scrollToPage(page, 'smooth')
  }, [page, jump, sizes, scrollToPage])

  // After loading or a zoom change, put the same page back in view.
  useLayoutEffect(() => {
    if (!sizes) return
    scrollToPage(pendingScroll.current ?? current)
    pendingScroll.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes, scale])

  // Which page is in view: the last one whose top is above a third of the pane.
  function handleScroll() {
    const el = scrollRef.current
    if (!el || !sizes) return
    const line = el.scrollTop + el.clientHeight / 3
    let n = 1
    for (const pageEl of el.querySelectorAll('[data-page]')) {
      if (pageEl.offsetTop <= line) n = Number(pageEl.dataset.page)
      else break
    }
    if (n !== current) {
      setCurrent(n)
      setPageInput(String(n))
    }
  }

  function goTo(n) {
    const target = Math.min(Math.max(1, n), count)
    setCurrent(target)
    setPageInput(String(target))
    scrollToPage(target)
  }

  function changeZoom(next) {
    pendingScroll.current = current
    setZoom(next)
  }

  function zoomBy(direction) {
    const steps = direction > 0 ? ZOOM_STEPS : [...ZOOM_STEPS].reverse()
    const next = steps.find((z) => (direction > 0 ? z > scale + 0.01 : z < scale - 0.01))
    if (next) changeZoom(next)
  }

  function submitPage(event) {
    event.preventDefault()
    const n = Number(pageInput)
    if (Number.isInteger(n)) goTo(n)
    else setPageInput(String(current))
  }

  return (
    <div className="pdf-reader">
      <div className="pdf-toolbar" role="toolbar" aria-label="Lecteur PDF">
        <div className="pdf-toolbar-title">
          <FileText size={16} aria-hidden="true" />
          <span title={title}>{title}</span>
        </div>

        <div className="pdf-toolbar-group">
          <button
            type="button"
            className="pdf-tool"
            onClick={() => goTo(current - 1)}
            disabled={!count || current <= 1}
            aria-label="Page précédente"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <form onSubmit={submitPage} className="pdf-page-form">
            <input
              className="pdf-page-input"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
              onBlur={submitPage}
              inputMode="numeric"
              aria-label="Numéro de page"
              disabled={!count}
            />
            <span className="pdf-page-count">/ {count || '–'}</span>
          </form>
          <button
            type="button"
            className="pdf-tool"
            onClick={() => goTo(current + 1)}
            disabled={!count || current >= count}
            aria-label="Page suivante"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="pdf-toolbar-group">
          <button
            type="button"
            className="pdf-tool"
            onClick={() => zoomBy(-1)}
            disabled={!count || scale <= ZOOM_STEPS[0] + 0.01}
            aria-label="Zoom arrière"
          >
            <Minus size={16} aria-hidden="true" />
          </button>
          <span className="pdf-zoom-value" aria-live="polite">
            {Math.round(scale * 100)} %
          </span>
          <button
            type="button"
            className="pdf-tool"
            onClick={() => zoomBy(1)}
            disabled={!count || scale >= ZOOM_STEPS.at(-1) - 0.01}
            aria-label="Zoom avant"
          >
            <Plus size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pdf-tool"
            onClick={() => changeZoom('fit')}
            disabled={!count}
            aria-pressed={zoom === 'fit'}
            aria-label="Ajuster à la largeur"
            title="Ajuster à la largeur"
          >
            <MoveHorizontal size={16} aria-hidden="true" />
          </button>
          <a
            className="pdf-tool"
            href={fileUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Ouvrir le PDF dans un nouvel onglet"
            title="Ouvrir dans un nouvel onglet"
          >
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        </div>
      </div>

      <div className="pdf-scroll" ref={setScrollRef} onScroll={handleScroll} tabIndex={0} aria-label={`PDF : ${title}`}>
        {error ? (
          <div className="pdf-state" role="alert">
            <p>Le PDF n’a pas pu être affiché ici.</p>
            <a href={fileUrl} target="_blank" rel="noreferrer">
              L’ouvrir dans un nouvel onglet
            </a>
          </div>
        ) : !sizes ? (
          <div className="pdf-state" role="status">
            <p>Chargement du PDF…</p>
          </div>
        ) : (
          sizes.map((size, i) => (
            <PdfPage
              key={i + 1}
              pdf={pdf}
              number={i + 1}
              size={size}
              scale={scale}
              root={scrollEl}
            />
          ))
        )}
      </div>
    </div>
  )
}

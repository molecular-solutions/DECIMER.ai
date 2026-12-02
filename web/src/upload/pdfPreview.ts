/**
 * Page previews of a PDF the user has chosen, drawn in the browser by pdf.js: the file is read here and goes nowhere
 * until the user has picked pages and pressed Continue. pdf.js and its worker are loaded on first use (a chunk of
 * their own), so a visitor who uploads images or "all pages" never downloads them.
 *
 * The page's Content-Security-Policy has no 'unsafe-eval' and allows scripts and workers from its own origin only,
 * so pdf.js runs without eval (`isEvalSupported: false`) and with its worker served from our own files.
 */

export type PreviewFailure = 'password' | 'damaged';

export class PdfPreviewError extends Error {
  constructor(readonly reason: PreviewFailure) {
    super(reason);
    this.name = 'PdfPreviewError';
  }
}

export interface PdfPreview {
  /** Pages in the document. */
  readonly pages: number;
  /** Draws page `page` (1-based) into `canvas`, `width` CSS pixels wide. Resolves quietly when `signal` cancels it. */
  render(page: number, canvas: HTMLCanvasElement, width: number, signal?: AbortSignal): Promise<void>;
  destroy(): void;
}

const hasName = (error: unknown, name: string) =>
  typeof error === 'object' && error !== null && (error as { name?: unknown }).name === name;

export async function openPdfPreview(file: Blob): Promise<PdfPreview> {
  // The worker is bundled as a plain .js file (`?worker`), not served as pdf.js's own .mjs: a server that does not map
  // .mjs to a JavaScript type makes the browser refuse a module worker, and the preview would never open.
  const [pdfjs, { default: PdfWorker }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?worker'),
  ]);
  // One worker for this document, let go of with it.
  const thread = new PdfWorker();
  const worker = pdfjs.PDFWorker.create({ port: thread });
  const release = () => {
    worker.destroy();
    thread.terminate();
  };

  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    worker,
    isEvalSupported: false,
    // No network from the worker: the page's policy allows its own origin only, and the preview is only a sketch.
    useWorkerFetch: false,
  });
  let document: Awaited<typeof task.promise>;
  try {
    document = await task.promise;
  } catch (error) {
    void task.destroy();
    release();
    // The screen says only that the pages cannot be shown; the reason is for whoever opens the console.
    console.warn('The PDF preview could not open the document:', error);
    throw new PdfPreviewError(hasName(error, 'PasswordException') ? 'password' : 'damaged');
  }

  return {
    pages: document.numPages,
    async render(pageNumber, canvas, width, signal) {
      if (signal?.aborted) return;
      const page = await document.getPage(pageNumber);
      try {
        if (signal?.aborted) return;
        const base = page.getViewport({ scale: 1 });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: (width * ratio) / base.width });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.aspectRatio = `${base.width} / ${base.height}`;
        const context = canvas.getContext('2d');
        if (!context) return;
        const drawing = page.render({ canvas, canvasContext: context, viewport });
        const cancel = () => drawing.cancel();
        signal?.addEventListener('abort', cancel, { once: true });
        try {
          await drawing.promise;
        } catch (error) {
          if (!hasName(error, 'RenderingCancelledException')) throw error;
        } finally {
          signal?.removeEventListener('abort', cancel);
        }
      } finally {
        page.cleanup();
      }
    },
    destroy() {
      void task.destroy();
      release();
    },
  };
}

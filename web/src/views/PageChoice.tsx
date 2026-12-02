import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { LIMITS } from '../api/contract';
import { useController } from '../state/react';
import { strings } from '../strings';
import { IconArrowRight, IconCheck, PillIcon } from '../ui/icons';
import { between, formatPageSelection, parsePageRange, type RangeError } from '../upload/pageSelection';
import { openPdfPreview, PdfPreviewError, type PdfPreview } from '../upload/pdfPreview';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type Preview =
  | { status: 'loading' }
  | { status: 'ready'; preview: PdfPreview }
  | { status: 'failed'; reason: 'password' | 'damaged' };

/** Opens the preview of `file` once, and lets go of it when the file changes or the screen is left. */
function usePreview(file: File): Preview {
  const [opened, setOpened] = useState<{ file: File; outcome: Exclude<Preview, { status: 'loading' }> } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let preview: PdfPreview | null = null;
    openPdfPreview(file).then(
      (ready) => {
        if (cancelled) return ready.destroy();
        preview = ready;
        setOpened({ file, outcome: { status: 'ready', preview: ready } });
      },
      (error: unknown) => {
        if (cancelled) return;
        const reason = error instanceof PdfPreviewError ? error.reason : 'damaged';
        setOpened({ file, outcome: { status: 'failed', reason } });
      },
    );
    return () => {
      cancelled = true;
      preview?.destroy();
    };
  }, [file]);
  // An answer about another file is no answer for this one.
  return opened?.file === file ? opened.outcome : { status: 'loading' };
}

function rangeMessage(error: RangeError): string {
  const text = strings.pageChoice.rangeErrors;
  switch (error.code) {
    case 'empty':
      return text.empty;
    case 'syntax':
      return text.syntax(error.part);
    case 'outside':
      return text.outside(error.page, error.total);
    case 'tooMany':
      return text.tooMany(error.max);
  }
}

/**
 * What happens to a PDF after it is dropped, before anything is sent: "Continue with all pages" or "Select pages".
 * Selecting opens the picker: thumbnails of the pages to tap (shift-click for a run) and a field to type ranges in,
 * the two kept in step. The thumbnails are drawn here, in the browser.
 */
export function PageChoice({ file }: { file: File }) {
  const controller = useController();
  const preview = usePreview(file);
  const [picking, setPicking] = useState(false);
  const pages = preview.status === 'ready' ? preview.preview.pages : null;

  if (picking && preview.status === 'ready') {
    return (
      <PagePicker
        file={file}
        preview={preview.preview}
        onBack={() => setPicking(false)}
        onContinue={(selected) => void controller.readPages(selected)}
      />
    );
  }

  const failure = preview.status === 'failed' ? preview.reason : null;
  return (
    <section className="dc-choice" aria-labelledby="dc-choice-title">
      <p className="dc-choice__file">{strings.pageChoice.file(file.name, formatSize(file.size), pages)}</p>
      <h2 id="dc-choice-title" className="dc-choice__title">
        {strings.pageChoice.heading}
      </h2>
      <p className="dc-choice__hint">{strings.pageChoice.allHint(pages)}</p>
      {failure && (
        <p className="dc-callout" data-kind="warning" role="status">
          {failure === 'password' ? strings.pageChoice.previewPassword : strings.pageChoice.previewDamaged}
        </p>
      )}
      <div className="dc-choice__actions">
        <button
          type="button"
          className="dc-pill dc-pill--ink dc-choice__button"
          disabled={failure === 'password'}
          onClick={() => void controller.readAllPages()}
        >
          {strings.pageChoice.all}
          <PillIcon>
            <IconArrowRight size={18} strokeWidth={1.8} />
          </PillIcon>
        </button>
        <button
          type="button"
          className="dc-pill dc-pill--quiet dc-choice__button"
          disabled={preview.status !== 'ready'}
          aria-busy={preview.status === 'loading'}
          onClick={() => setPicking(true)}
        >
          {strings.pageChoice.select}
        </button>
      </div>
      <button type="button" className="dc-choice__other" onClick={() => controller.discardPending()}>
        {strings.pageChoice.other}
      </button>
    </section>
  );
}

function PagePicker({
  file,
  preview,
  onBack,
  onContinue,
}: {
  file: File;
  preview: PdfPreview;
  onBack: () => void;
  onContinue: (pages: number[]) => void;
}) {
  const total = preview.pages;
  const max = LIMITS.maxPages;
  const [selected, setSelected] = useState<number[]>([]);
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const anchor = useRef<number | null>(null);
  const fieldId = useId();
  const messageId = useId();

  const choose = useCallback((pages: number[]) => {
    const sorted = [...new Set(pages)].sort((a, b) => a - b);
    setSelected(sorted);
    setDraft(formatPageSelection(sorted, ', '));
  }, []);

  /** The grid: a click toggles one page, shift-click the run from the last one clicked. */
  const click = (page: number, event: MouseEvent) => {
    setProblem(null);
    const chosen = new Set(selected);
    if (event.shiftKey && anchor.current !== null) {
      const run = between(anchor.current, page);
      // The run follows the page last clicked: it is added if that page was off, taken out if it was on.
      if (chosen.has(page)) run.forEach((p) => chosen.delete(p));
      else run.forEach((p) => chosen.add(p));
    } else if (chosen.has(page)) {
      chosen.delete(page);
    } else {
      chosen.add(page);
    }
    anchor.current = page;
    if (chosen.size > max) {
      setProblem(strings.pageChoice.limitReached(max));
      return;
    }
    choose([...chosen]);
  };

  /** The field: what is typed replaces the selection, or says why it cannot. */
  const apply = () => {
    if (draft.trim() === '' && selected.length === 0) return setProblem(null);
    const result = parsePageRange(draft, total, max);
    if (!result.ok) return setProblem(rangeMessage(result.error));
    setProblem(null);
    anchor.current = null;
    choose(result.pages);
  };
  const submitField = (event: FormEvent) => {
    event.preventDefault();
    apply();
  };
  const onFieldKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      setDraft(formatPageSelection(selected, ', '));
      setProblem(null);
    }
  };

  const chosen = new Set(selected);
  const full = selected.length >= max;
  return (
    <section className="dc-picker" aria-labelledby="dc-picker-title">
      <header className="dc-picker__head">
        <p className="dc-choice__file">{strings.pageChoice.file(file.name, formatSize(file.size), total)}</p>
        <h2 id="dc-picker-title" className="dc-choice__title">
          {strings.pageChoice.pickerHeading}
        </h2>
        <p className="dc-choice__hint">{strings.pageChoice.pickerLead}</p>
      </header>

      <form className="dc-picker__range" onSubmit={submitField} noValidate>
        <label htmlFor={fieldId} className="dc-picker__label">
          {strings.pageChoice.rangeLabel}
        </label>
        <input
          id={fieldId}
          className="dc-picker__field"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          placeholder={strings.pageChoice.rangePlaceholder}
          aria-invalid={problem !== null}
          aria-describedby={messageId}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => draft !== formatPageSelection(selected, ', ') && apply()}
          onKeyDown={onFieldKey}
        />
        <button type="submit" className="dc-pill dc-pill--quiet dc-pill--small">
          {strings.pageChoice.rangeApply}
        </button>
        <p id={messageId} className="dc-picker__message" data-problem={problem !== null} role={problem ? 'alert' : undefined}>
          {problem ?? strings.pageChoice.rangeHint(total)}
        </p>
      </form>

      <div className="dc-picker__bar">
        <p className="dc-picker__count" aria-live="polite" data-full={full}>
          {strings.pageChoice.count(selected.length, max)}
        </p>
        <button type="button" className="dc-picker__clear" disabled={selected.length === 0} onClick={() => choose([])}>
          {strings.pageChoice.clear}
        </button>
      </div>

      <ul className="dc-picker__grid" aria-label={strings.pageChoice.pagesLabel}>
        {Array.from({ length: total }, (_, index) => index + 1).map((page) => (
          <li key={page}>
            <button
              type="button"
              className="dc-thumb"
              aria-pressed={chosen.has(page)}
              aria-label={strings.pageChoice.pageName(page)}
              data-locked={full && !chosen.has(page)}
              onClick={(event) => click(page, event)}
            >
              <PageThumb preview={preview} page={page} />
              <span className="dc-thumb__no" aria-hidden="true">
                {page}
              </span>
              <span className="dc-thumb__mark" aria-hidden="true">
                <IconCheck size={14} strokeWidth={2.4} />
              </span>
            </button>
          </li>
        ))}
      </ul>

      <div className="dc-picker__actions">
        <button type="button" className="dc-pill dc-pill--quiet" onClick={onBack}>
          {strings.pageChoice.back}
        </button>
        <button
          type="button"
          className="dc-pill dc-pill--ink"
          disabled={selected.length === 0}
          onClick={() => onContinue(selected)}
        >
          {strings.pageChoice.continue(selected.length)}
          <PillIcon>
            <IconArrowRight size={18} strokeWidth={1.8} />
          </PillIcon>
        </button>
      </div>
    </section>
  );
}

const THUMB_WIDTH = 160;

/** One page's picture, drawn when it comes into view: a document of many pages draws only what is looked at. */
function PageThumb({ preview, page }: { preview: PdfPreview; page: number }) {
  const box = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'waiting' | 'drawn' | 'failed'>('waiting');

  useEffect(() => {
    const element = box.current;
    const target = canvas.current;
    if (!element || !target) return;
    const abort = new AbortController();
    let started = false;
    const draw = () => {
      if (started) return;
      started = true;
      preview.render(page, target, THUMB_WIDTH, abort.signal).then(
        () => !abort.signal.aborted && setState('drawn'),
        () => !abort.signal.aborted && setState('failed'),
      );
    };
    // Absent in jsdom: draw at once.
    if (typeof IntersectionObserver === 'undefined') {
      draw();
      return () => abort.abort();
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          draw();
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      abort.abort();
    };
  }, [preview, page]);

  return (
    <span ref={box} className="dc-thumb__page" data-state={state}>
      <canvas ref={canvas} className="dc-thumb__canvas" aria-hidden="true" />
      {state === 'failed' && <span className="dc-thumb__missing">{strings.pageChoice.previewMissing}</span>}
    </span>
  );
}

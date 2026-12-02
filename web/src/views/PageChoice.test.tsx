import { MantineProvider } from '@mantine/core';
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ApiClient } from '../api/client';
import { AppProvider, useAppState, useController } from '../state/react';
import type { AppController } from '../state/controller';
import { PdfPreviewError } from '../upload/pdfPreview';
import { EmptyView } from './EmptyView';

const preview = vi.hoisted(() => ({
  open: vi.fn(),
}));
vi.mock('../upload/pdfPreview', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../upload/pdfPreview')>()),
  openPdfPreview: preview.open,
}));

const createJob = vi.fn<ApiClient['createJob']>();
const api: ApiClient = {
  pollIntervalMs: 1000,
  createJob,
  getJob: () => new Promise(() => {}),
  deleteJob: async () => {},
  validate: () => new Promise(() => {}),
  exportJob: () => new Promise(() => {}),
  report: async () => {},
};

function document12() {
  const destroy = vi.fn();
  return { pages: 12, render: vi.fn(async () => {}), destroy };
}

let controller: AppController | null = null;
function Capture() {
  const current = useController();
  useEffect(() => {
    controller = current;
  }, [current]);
  return null;
}
function Screen() {
  const state = useAppState();
  return <span data-testid="phase">{state.phase}</span>;
}

async function mount() {
  render(
    <MantineProvider>
      <AppProvider api={api}>
        <Capture />
        <Screen />
        <EmptyView />
      </AppProvider>
    </MantineProvider>,
  );
  await act(async () => {
    await controller!.submit([new File(['x'], 'paper.pdf', { type: 'application/pdf' })]);
  });
}

beforeEach(() => {
  createJob.mockReset();
  createJob.mockResolvedValue({ id: 'job-1' });
  preview.open.mockReset();
  preview.open.mockImplementation(async () => document12());
});
afterEach(() => cleanup());

test('a dropped PDF is offered two choices, with its name and page count', async () => {
  await mount();
  expect(screen.getByRole('heading', { name: 'Which pages should we read?' })).toBeTruthy();
  expect(await screen.findByText('paper.pdf · 1 B · 12 pages')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Continue with all pages' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Select pages' })).toBeTruthy();
  expect(screen.getByText(/The first 10 pages will be read/)).toBeTruthy();
  expect(createJob).not.toHaveBeenCalled();
});

test('"Continue with all pages" starts the job without a selection', async () => {
  await mount();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue with all pages' })));
  expect(createJob).toHaveBeenCalledTimes(1);
  expect(createJob.mock.calls[0]).toHaveLength(2);
  expect(screen.getByTestId('phase').textContent).toBe('working');
});

test('"Select pages" shows every page; taps and typed ranges choose, and Continue sends them', async () => {
  await mount();
  const select = await screen.findByRole('button', { name: 'Select pages' });
  await waitFor(() => expect((select as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(select);

  const pages = screen.getByRole('list', { name: 'Pages of the document' });
  expect(pages.querySelectorAll('button')).toHaveLength(12);
  const continueButton = () => screen.getByRole('button', { name: /^(Continue with|Select at least)/ }) as HTMLButtonElement;
  expect(continueButton().disabled).toBe(true);
  expect(screen.getByText('0 of 10 pages selected')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Page 3' }));
  expect((screen.getByLabelText('Pages') as HTMLInputElement).value).toBe('2-3');

  const field = screen.getByLabelText('Pages');
  fireEvent.change(field, { target: { value: '5-6, 9' } });
  fireEvent.submit(field.closest('form')!);
  expect(screen.getByRole('button', { name: 'Page 2' }).getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByRole('button', { name: 'Page 5' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('3 of 10 pages selected')).toBeTruthy();
  expect(continueButton().textContent).toBe('Continue with 3 pages');

  await act(async () => fireEvent.click(continueButton()));
  expect(createJob).toHaveBeenCalledTimes(1);
  expect(createJob.mock.calls[0]![2]).toEqual([5, 6, 9]);
});

test('a page outside the document, or more than ten pages, is explained and changes nothing', async () => {
  await mount();
  const select = await screen.findByRole('button', { name: 'Select pages' });
  await waitFor(() => expect((select as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(select);
  const field = screen.getByLabelText('Pages');

  fireEvent.change(field, { target: { value: '8-14' } });
  fireEvent.submit(field.closest('form')!);
  expect(screen.getByRole('alert').textContent).toBe('Page 14 does not exist: the document has 12 pages.');

  fireEvent.change(field, { target: { value: '1-11' } });
  fireEvent.submit(field.closest('form')!);
  expect(screen.getByRole('alert').textContent).toBe('You can select up to 10 pages at a time.');
  expect(screen.getByText('0 of 10 pages selected')).toBeTruthy();
});

test('shift-click chooses a run, and an eleventh page is refused', async () => {
  await mount();
  const select = await screen.findByRole('button', { name: 'Select pages' });
  await waitFor(() => expect((select as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(select);

  fireEvent.click(screen.getByRole('button', { name: 'Page 1' }));
  fireEvent.click(screen.getByRole('button', { name: 'Page 10' }), { shiftKey: true });
  expect(screen.getByText('10 of 10 pages selected')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Page 11' }));
  expect(screen.getByRole('alert').textContent).toContain('up to 10 pages');
  expect(screen.getByRole('button', { name: 'Page 11' }).getAttribute('aria-pressed')).toBe('false');
});

test('Back returns to the two choices, and "Choose a different file" to the drop zone', async () => {
  await mount();
  const select = await screen.findByRole('button', { name: 'Select pages' });
  await waitFor(() => expect((select as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(select);
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByRole('button', { name: 'Continue with all pages' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Choose a different file' }));
  expect(screen.queryByRole('heading', { name: 'Which pages should we read?' })).toBeNull();
  expect(screen.getByText('Drop a PDF or image')).toBeTruthy();
});

test('when the pages cannot be shown, selecting is off but all pages still work', async () => {
  preview.open.mockRejectedValue(new PdfPreviewError('damaged'));
  await mount();
  expect(await screen.findByRole('status')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Select pages' }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue with all pages' })));
  expect(createJob).toHaveBeenCalledTimes(1);
});

test('a password-protected PDF says so and cannot be sent', async () => {
  preview.open.mockRejectedValue(new PdfPreviewError('password'));
  await mount();
  expect((await screen.findByRole('status')).textContent).toContain('password-protected');
  expect((screen.getByRole('button', { name: 'Continue with all pages' }) as HTMLButtonElement).disabled).toBe(true);
});

test('the preview is let go of when the screen is left', async () => {
  const opened = document12();
  preview.open.mockResolvedValue(opened);
  await mount();
  await screen.findByText(/12 pages/);
  cleanup();
  expect(opened.destroy).toHaveBeenCalled();
});

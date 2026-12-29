import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import ky from 'ky'
import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { compressFiles, modifyFiles } from '../imports/dashboard/files/massActions'
import Overlay from '../imports/dashboard/files/overlay'
import useFileTasks from '../imports/dashboard/files/useFileTasks'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

test('same-name uploads and mass actions finish independently, even when collapsed', async () => {
  vi.useFakeTimers()
  const { result } = renderHook(useFileTasks)
  const one = Promise.withResolvers<undefined>()
  const two = Promise.withResolvers<undefined>()
  const copy = Promise.withResolvers<undefined>()
  const upload = (progress: number, request: Promise<void>) =>
    result.current.run('upload', 'Uploading file.txt', update => {
      update(progress)
      return request
    })
  const requests: Promise<void>[] = []
  act(() => {
    requests.push(upload(25, one.promise), upload(75, two.promise))
    requests.push(result.current.run('copy', 'Copying files', () => copy.promise))
  })
  const view = () => (
    <Overlay tasks={result.current.tasks} dismiss={result.current.dismiss} hidden={false} />
  )
  const { rerender } = render(view())
  expect(screen.getAllByRole('progressbar')).toHaveLength(3)
  expect(screen.getByText('25%')).toBeDefined()
  expect(screen.getByText('75%')).toBeDefined()

  await act(async () => {
    two.resolve(undefined)
    copy.reject(new Error('Access denied'))
    await Promise.all([requests[1], requests[2]])
  })
  rerender(view())
  expect(screen.getByText('Done')).toBeDefined()
  expect(screen.getByRole('alert').textContent).toBe('Access denied')
  fireEvent.click(screen.getByRole('button', { name: /File activity/ }))
  act(() => {
    vi.advanceTimersByTime(3000)
  })
  rerender(view())
  expect(screen.queryByRole('progressbar')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /File activity/ }))
  expect(screen.queryByText('Done')).toBeNull()
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25')
  fireEvent.click(screen.getByRole('button', { name: /Dismiss Copying/ }))
  expect(result.current.tasks).toHaveLength(1)
  await act(async () => {
    one.resolve(undefined)
    await Promise.all(requests)
  })
  rerender(view())
  act(() => {
    vi.advanceTimersByTime(3000)
  })
  expect(result.current.tasks).toHaveLength(0)
})

const selection = (fetch: typeof globalThis.fetch) => ({
  ky: ky.create({ prefixUrl: 'http://localhost/', fetch, throwHttpErrors: false, retry: 0 }),
  server: 'example',
  path: '/folder/',
  files: ['a', 'b'],
})

test.each(['move', 'copy', 'delete'] as const)(
  'legacy %s counts failed requests and reports the file',
  async action => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ error: 'Access denied' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ success: true }))
    const progress: number[] = []
    await expect(
      modifyFiles(selection(fetch), action, '/out', value => progress.push(value)),
    ).rejects.toThrow('a: Access denied')
    expect(progress).toEqual([0, 50, 100])
    expect(fetch).toHaveBeenCalledTimes(3)
  },
)

test('failed compression polling ends the task', async () => {
  vi.useFakeTimers()
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ token: 'job' }))
    .mockResolvedValueOnce(Response.json({ error: 'Disk full' }, { status: 500 }))
  const request = compressFiles(
    selection(fetch),
    '/archive.zip',
    'zip',
    new AbortController().signal,
  )
  await Promise.all([
    expect(request).rejects.toThrow('Disk full'),
    vi.advanceTimersByTimeAsync(1100),
  ])
  expect(fetch).toHaveBeenCalledTimes(2)
})

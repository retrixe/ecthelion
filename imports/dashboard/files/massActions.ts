import type { KyInstance } from 'ky'

export type ArchiveType = 'zip' | 'tar' | 'tar.gz' | 'tar.xz' | 'tar.zst'
export type MassAction = 'move' | 'copy' | 'delete' | 'compress'

interface Selection {
  ky: KyInstance
  server: string
  path: string
  files: string[]
}

const checkResponse = async (response: Response): Promise<void> => {
  if (response.ok) return
  const data = (await response.json()) as { error?: string; errors?: { message: string }[] }
  throw new Error(data.errors?.map(e => e.message).join(', ') ?? data.error ?? response.statusText)
}

export const compressFiles = async (
  { ky, server, path, files }: Selection,
  archive: string,
  archiveType: ArchiveType,
  signal: AbortSignal,
): Promise<void> => {
  const params = new URLSearchParams({ async: 'true', path: archive, basePath: path })
  if (archiveType !== 'zip') {
    params.set('archiveType', 'tar')
    params.set(
      'compress',
      { tar: 'false', 'tar.gz': 'gzip', 'tar.xz': 'xz', 'tar.zst': 'zstd' }[archiveType],
    )
  }
  const url = `server/${server}/compress`
  const response = await ky.post(`${url}/v2`, { searchParams: params, json: files })
  if (response.status === 404) {
    if (archiveType !== 'zip')
      throw new Error('Compressing tar archives requires Octyne v1.2 or newer!')
    // The v1 API takes full paths and waits for the archive to finish.
    return checkResponse(
      await ky.post(url, {
        searchParams: { path: archive },
        json: files.map(file => path + file),
      }),
    )
  }

  await checkResponse(response)
  const { token } = await response.json<{ token?: string }>()
  if (!token) throw new Error('Missing compression token!')
  while (!signal.aborted) {
    await new Promise(resolve => setTimeout(resolve, 1000))
    const poll = await ky.get(`${url}/v2`, { searchParams: { token }, signal })
    await checkResponse(poll)
    const result = await poll.json<{ finished?: boolean; error?: string }>()
    if (result.error) throw new Error(result.error)
    if (result.finished) return
    if (result.finished !== false) throw new Error('Invalid compression status!')
  }
}

export const modifyFiles = async (
  { ky, server, path, files }: Selection,
  action: Exclude<MassAction, 'compress'>,
  destination: string,
  update: (progress: number) => void,
): Promise<void> => {
  const operations = files.map(file =>
    action === 'delete'
      ? { operation: 'rm', path: path + file }
      : {
          operation: action === 'move' ? 'mv' : 'cp',
          src: path + file,
          dest: destination.endsWith('/') ? destination + file : destination + '/' + file,
        },
  )
  const response = await ky.patch(`server/${server}/files?path=..`, { json: { operations } })
  if (response.status !== 404) return checkResponse(response)

  // Older servers require a request per file. Wait for every result, including failures.
  let completed = 0
  update(0)
  const results = await Promise.allSettled(
    operations.map(async (op, index) => {
      const url = `server/${server}/file?path=${encodeURIComponent(path + files[index])}`
      try {
        const result =
          op.path !== undefined
            ? await ky.delete(url)
            : await ky.patch(url, { body: `${op.operation}\n${op.src}\n${op.dest}` })
        await checkResponse(result)
        if (localStorage.getItem('ecthelion:logAsyncMassActions')) console.log(action, files[index])
      } finally {
        update((++completed * 100) / files.length)
      }
    }),
  )
  const failures = results.flatMap((result, index) =>
    result.status === 'rejected'
      ? [
          `${files[index]}: ${result.reason instanceof Error ? result.reason.message : 'Unknown error'}`,
        ]
      : [],
  )
  if (failures.length) throw new Error(failures.join(', '))
}

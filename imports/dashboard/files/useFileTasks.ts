import { useCallback, useEffect, useRef, useState } from 'react'

import type { MassAction } from './massActions'

export interface FileTask {
  id: number
  action: MassAction | 'upload'
  label: string
  progress?: number
  finished?: boolean
  error?: string
}

const useFileTasks = () => {
  const [tasks, setTasks] = useState<FileTask[]>([])
  const nextId = useRef(0)
  const controller = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      controller.current?.abort()
      controller.current = null
    },
    [],
  )

  const dismiss = useCallback((id: number) => {
    setTasks(tasks => tasks.filter(task => task.id !== id))
  }, [])

  const run = async (
    action: FileTask['action'],
    label: string,
    execute: (update: (progress: number) => void, signal: AbortSignal) => Promise<void>,
  ): Promise<void> => {
    const id = nextId.current++
    const { signal } = (controller.current ??= new AbortController())
    setTasks(tasks => [{ id, action, label }, ...tasks])
    const update = (changes: Partial<FileTask>) => {
      if (!signal.aborted)
        setTasks(tasks => tasks.map(task => (task.id === id ? { ...task, ...changes } : task)))
    }
    try {
      await execute(progress => update({ progress }), signal)
      update({ finished: true })
    } catch (e) {
      update({ error: (e instanceof Error && e.message) || 'An unknown error occurred!' })
    }
  }

  return { tasks, run, dismiss }
}

export default useFileTasks

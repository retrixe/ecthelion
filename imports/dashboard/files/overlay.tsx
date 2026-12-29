import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline'
import Close from '@mui/icons-material/Close'
import CloudUploadOutlined from '@mui/icons-material/CloudUploadOutlined'
import ContentCopy from '@mui/icons-material/ContentCopy'
import DeleteOutline from '@mui/icons-material/DeleteOutline'
import DriveFileMoveOutlined from '@mui/icons-material/DriveFileMoveOutlined'
import ErrorOutline from '@mui/icons-material/ErrorOutline'
import ExpandLess from '@mui/icons-material/ExpandLess'
import ExpandMore from '@mui/icons-material/ExpandMore'
import FolderZipOutlined from '@mui/icons-material/FolderZipOutlined'
import { Box, ButtonBase, IconButton, LinearProgress, Paper, Typography } from '@mui/material'
import React, { useEffect, useState } from 'react'

import type { FileTask } from './useFileTasks'

const icons = {
  upload: CloudUploadOutlined,
  delete: DeleteOutline,
  move: DriveFileMoveOutlined,
  copy: ContentCopy,
  compress: FolderZipOutlined,
}

type Dismiss = (id: number) => void

const TaskRow = ({ task, dismiss }: { task: FileTask; dismiss: Dismiss }): React.JSX.Element => {
  const { id, action, label, progress, finished, error } = task
  const Icon = error ? ErrorOutline : finished ? CheckCircleOutline : icons[action]
  useEffect(() => {
    if (!finished) return
    const timeout = setTimeout(() => dismiss(id), 2500)
    return () => clearTimeout(timeout)
  }, [id, finished, dismiss])

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        px: 2,
        py: 1.5,
        borderTop: 1,
        borderColor: 'divider',
        contentVisibility: 'auto',
      }}
    >
      <Icon color={error ? 'error' : finished ? 'success' : 'action'} fontSize='small' />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant='body2' noWrap title={label} sx={{ flex: 1 }}>
            {label}
          </Typography>
          {(finished === true || (!error && progress !== undefined)) && (
            <Typography
              variant='body2'
              color='text.secondary'
              sx={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {finished ? 'Done' : `${Math.round(progress ?? 0)}%`}
            </Typography>
          )}
        </Box>
        {error ? (
          <Typography role='alert' variant='body2' color='error' sx={{ overflowWrap: 'anywhere' }}>
            {error}
          </Typography>
        ) : (
          !finished && (
            <LinearProgress
              aria-label={label}
              variant={progress === undefined ? 'indeterminate' : 'determinate'}
              value={progress}
              sx={{ mt: 1, borderRadius: 1 }}
            />
          )
        )}
      </Box>
      {error && (
        <IconButton aria-label={`Dismiss ${label}`} onClick={() => dismiss(id)} size='small'>
          <Close fontSize='small' />
        </IconButton>
      )}
    </Box>
  )
}

const Overlay = ({
  tasks,
  dismiss,
  hidden,
}: {
  tasks: FileTask[]
  dismiss: Dismiss
  hidden: boolean
}): React.JSX.Element => {
  const [expanded, setExpanded] = useState(true)
  const active = tasks.filter(task => !task.finished && !task.error).length
  const failed = tasks.filter(task => task.error).length

  return (
    <Paper
      hidden={hidden}
      elevation={6}
      component='section'
      aria-label='File activity'
      sx={{
        position: 'fixed',
        bottom: 'max(16px, env(safe-area-inset-bottom))',
        right: { xs: 12, sm: 28 },
        width: 400,
        maxWidth: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 256px)' },
        zIndex: theme => theme.zIndex.appBar - 1,
        overflow: 'hidden',
        '@media (prefers-reduced-motion: no-preference)': {
          animation: 'showActivity 180ms ease-out',
          '@keyframes showActivity': {
            from: { opacity: 0, transform: 'translateY(8px)' },
          },
        },
        '@media (prefers-reduced-motion: reduce)': {
          '& .MuiLinearProgress-bar': { transition: 'none', animation: 'none' },
        },
      }}
    >
      <ButtonBase
        aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}
        sx={{
          width: '100%',
          px: 2,
          py: 1.5,
          gap: 1,
          '&:hover, &:focus-visible': { bgcolor: 'action.hover' },
        }}
      >
        <Typography variant='subtitle2'>File activity</Typography>
        <Typography variant='body2' color='text.secondary' aria-live='polite' sx={{ ml: 'auto' }}>
          {active} active{failed > 0 && ` · ${failed} failed`}
        </Typography>
        {expanded ? <ExpandMore /> : <ExpandLess />}
      </ButtonBase>
      <Box
        hidden={!expanded}
        sx={{ maxHeight: '40vh', overflowY: 'auto', overscrollBehavior: 'contain' }}
      >
        {tasks.map(task => (
          <TaskRow key={task.id} task={task} dismiss={dismiss} />
        ))}
      </Box>
    </Paper>
  )
}

export default Overlay

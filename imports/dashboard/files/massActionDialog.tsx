import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TextField,
} from '@mui/material'
import React, { useState } from 'react'

import type { ArchiveType, MassAction } from './massActions'

const MassActionDialog = ({
  operation,
  handleClose,
  onSubmit,
}: {
  operation: Exclude<MassAction, 'delete'>
  handleClose: () => void
  onSubmit: (operation: MassAction, destination: string, archiveType: ArchiveType) => void
}): React.JSX.Element => {
  const [archiveType, setArchiveType] = useState<ArchiveType>('zip')
  const [newPath, setNewPath] = useState('')
  const move = operation === 'move' ? 'Move' : operation === 'compress' ? 'Compress' : 'Copy'
  const handleOperation = (): void => onSubmit(operation, newPath, archiveType)
  const prompt =
    operation === 'compress'
      ? 'Enter path to archive to create:'
      : `Enter path of folder to ${operation} to:`
  return (
    <Dialog open onClose={handleClose}>
      <DialogTitle>{move} Files</DialogTitle>
      <DialogContent>
        <DialogContentText>{prompt}</DialogContentText>
        <TextField
          autoFocus
          fullWidth
          margin='normal'
          label='New Path'
          value={newPath}
          onChange={e => setNewPath(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleOperation()
            }
          }}
        />
        {operation === 'compress' && (
          <FormControl fullWidth sx={{ mt: 1 }}>
            <InputLabel>Archive Type</InputLabel>
            <Select
              value={archiveType}
              label='Archive Type'
              onChange={e => setArchiveType(e.target.value)}
            >
              <MenuItem value='zip'>zip</MenuItem>
              <MenuItem value='tar'>tar</MenuItem>
              <MenuItem value='tar.gz'>tar.gz</MenuItem>
              <MenuItem value='tar.xz'>tar.xz</MenuItem>
              <MenuItem value='tar.zst'>tar.zst</MenuItem>
            </Select>
          </FormControl>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} color='secondary'>
          Cancel
        </Button>
        <Button onClick={handleOperation}>{move}</Button>
      </DialogActions>
    </Dialog>
  )
}

export default MassActionDialog

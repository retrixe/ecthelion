import Add from '@mui/icons-material/Add'
import ArrowBack from '@mui/icons-material/ArrowBack'
import CreateNewFolder from '@mui/icons-material/CreateNewFolder'
// import Close from '@mui/icons-material/Close'
import MoreVert from '@mui/icons-material/MoreVert'
import Replay from '@mui/icons-material/Replay'
import Search from '@mui/icons-material/Search'
import {
  Button,
  CircularProgress,
  Divider,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  Slide,
  Snackbar,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { useRouter } from 'next/router'
import React, { useCallback, useEffect, useRef, useState } from 'react'

import ConnectionFailure from '../../errors/connectionFailure'
import Message from '../../helpers/message'
import Title from '../../helpers/title'
import useKy from '../../helpers/useKy'
import useOctyneData from '../useOctyneData'
import DynamicEditor from './dynamicEditor'
import FileList, { type File } from './fileList'
import { archiveRegex, joinPath, normalisePath, parentPath, uploadFormData } from './fileUtils'
import FolderCreationDialog from './folderCreationDialog'
import MassActionDialog from './massActionDialog'
import { type ArchiveType, type MassAction, compressFiles, modifyFiles } from './massActions'
import ModifyFileDialog from './modifyFileDialog'
import Overlay from './overlay'
import UploadButton from './uploadButton'
import useFileTasks from './useFileTasks'

const euc: (uriComponent: string | number | boolean) => string =
  typeof encodeURIComponent === 'function' ? encodeURIComponent : e => e.toString()
const errorMessage = (err: unknown) =>
  err instanceof Error ? err.message : (err?.toString() ?? 'Unknown error occurred!')
const editorExts = ['properties', 'json', 'yaml', 'yml', 'xml', 'js', 'log', 'sh', 'txt']

const FileManager = (props: {
  setServerExists: React.Dispatch<React.SetStateAction<boolean>>
  setAuthenticated: React.Dispatch<React.SetStateAction<boolean>>
}): React.JSX.Element => {
  const router = useRouter()
  const { server, node, ip } = useOctyneData() // nodeExists is handled above.
  const ky = useKy(node)

  const filename = router.query.file?.toString()
  const queryPath = router.query.path
  const path = normalisePath((Array.isArray(queryPath) ? queryPath.join('/') : queryPath) ?? '/')

  const [menuOpen, setMenuOpen] = useState('')
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null)
  const [search, setSearch] = useState<string | null>(null)
  const [searchApplies, setSearchApplies] = useState(true)

  const { tasks, run, dismiss } = useFileTasks()
  const [message, setMessage] = useState('')
  const [fetching, setFetching] = useState(true)
  const [error, setError] = // prettier-ignore
    useState<null | 'folderNotExist' | 'pathNotFolder' | 'outsideServerDir'>(null)

  const [files, setFiles] = useState<File[] | null>(null)
  const [filesSelected, setFilesSelected] = useState<string[]>([])
  const [deleting, setDeleting] = useState<string[]>([])
  const [file, setFile] = useState<{ name: string; content: string } | null>(null)

  const [download, setDownload] = useState('')
  const [folderPromptOpen, setFolderPromptOpen] = useState(false)
  const [massActionMenuOpen, setMassActionMenuOpen] = useState<HTMLButtonElement | null>(null)
  const [modifyFileDialogOpen, setModifyFileDialogOpen] = // prettier-ignore
    useState<'' | 'move' | 'copy' | 'rename'>('')
  const [massActionDialogOpen, setMassActionDialogOpen] = // prettier-ignore
    useState<'move' | 'copy' | 'compress' | false>(false)

  const searchRef = useRef<HTMLInputElement>(null)

  // Update path when URL changes. Requires normalised path.
  const updatePath = useCallback(
    (newPath: string, file?: string, replace?: boolean) => {
      const route = {
        pathname: '/dashboard/[server]/files/[[...path]]',
        query: { ...router.query },
      }
      const as = {
        pathname: `/dashboard/${server}/files${newPath}`,
        query: { ...router.query },
      }
      delete route.query.server
      delete route.query.path
      delete route.query.file
      delete as.query.server
      delete as.query.path
      delete as.query.file
      if (file !== undefined) {
        route.query.file = file
        as.query.file = file
      }
      ;(replace ? router.replace : router.push)(route, as, { shallow: true })
        // Apply search only when search has been focused once or if you are just downloading files.
        .then(() => setSearchApplies(file !== router.query.file))
        .catch(console.error)
    },
    [router, server],
  )

  // Used to fetch files.
  const { setAuthenticated, setServerExists } = props
  const currentFolder = useRef<{ path: string; refresh: () => void } | null>(null)
  const latestFetch = useRef(0)
  const refreshPending = useRef(false)
  const fetchFiles = useCallback(
    (background = false) => {
      if (path !== currentFolder.current?.path) return
      const requestId = ++latestFetch.current
      ;(async () => {
        if (!background) {
          setFetching(true)
          setFilesSelected([])
        }
        setError(null)
        const files = await ky
          .get(`server/${server}/files?path=${euc(path)}`)
          .json<{ error?: string; contents?: File[] }>()
        if (requestId !== latestFetch.current) return
        if (files.error === 'This server does not exist!') setServerExists(false)
        else if (files.error === 'You are not authenticated to access this resource!')
          setAuthenticated(false)
        else if (files.error === 'The folder requested is outside the server!')
          setError('outsideServerDir')
        else if (files.error === 'This folder does not exist!') setError('folderNotExist')
        else if (files.error === 'This is not a folder!') {
          return updatePath(
            parentPath(path),
            path
              .substring(0, path.length - 1)
              .split('/')
              .pop(),
            true,
          )
        } else if (files.contents) {
          const contents = files.contents
          setFiles(contents)
          // A completed task should not clear a newer selection.
          if (background)
            setFilesSelected(selected =>
              selected.filter(name => contents.some(f => f.name === name)),
            )
        }
        if (!background) setFetching(false)
      })().catch((e: unknown) => {
        if (requestId !== latestFetch.current) return
        console.error(e)
        setMessage(`Failed to fetch files: ${errorMessage(e)}`)
        if (!background) {
          setFiles(null)
          setFilesSelected([])
          setFetching(false)
        }
      })
    },
    [path, ky, server, updatePath, setAuthenticated, setServerExists],
  )

  useEffect(
    () => () => {
      currentFolder.current = null
      latestFetch.current++
    },
    [],
  )

  // Defer background refreshes while a foreground request, editor or download is open.
  useEffect(() => {
    const changed = path !== currentFolder.current?.path
    const refresh = () => {
      refreshPending.current = fetching || filename !== undefined
      if (!refreshPending.current) fetchFiles(true)
    }
    currentFolder.current = { path, refresh }
    if (server && changed) {
      refreshPending.current = false
      fetchFiles()
    } else if (refreshPending.current) refresh()
  }, [fetchFiles, path, server, fetching, filename])

  const refreshAffectedFolder = (target = path): void => {
    const folder = currentFolder.current
    if (folder && (folder.path === path || folder.path === target)) folder.refresh()
  }

  useEffect(() => {
    if (typeof window === 'undefined' || file) return
    const eventListener = (e: KeyboardEvent): void => {
      if (e.code === 'F3' || (e.ctrlKey && e.code === 'KeyF')) {
        e.preventDefault()
        if (searchRef.current !== document.activeElement) searchRef.current?.focus()
        else searchRef.current?.setSelectionRange(0, searchRef.current.value.length)
        setSearch(search => (typeof search === 'string' ? search : ''))
      } else if (e.code === 'Escape') {
        e.preventDefault()
        setSearch(null)
      }
    }
    window.addEventListener('keydown', eventListener)
    return () => window.removeEventListener('keydown', eventListener)
  }, [file])

  const loadFileInEditor = useCallback(
    async (filename: string) => {
      setFetching(true)
      const req = await ky.get(`server/${server}/file?path=${euc(joinPath(path, filename))}`)
      if (req.status !== 200) {
        setMessage((await req.json<{ error: string }>()).error)
        setFetching(false)
        updatePath(path) // Remove file from path.
        return
      }
      const content = await req.text()
      setFile({ name: filename, content })
      setFetching(false)
    },
    [ky, path, server, updatePath],
  )

  // Load any file in path.
  useEffect(() => {
    // Remove any file if the path loses ?file, so going back closes the editor.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Keep the editor in sync with browser history.
    if (file?.name !== undefined && filename !== file.name) setFile(null) // oxlint-disable-line react/set-state-in-effect
    if (download && filename !== download) setDownload('')
    if (filename === '') return setFile({ name: '', content: '' }) // Create a new empty file.
    if (filename === undefined) return // No file defined, do nothing.
    // We need info about the current files, else we can't load the file.
    if (!files || filename === file?.name) return
    // Check if the file exists, and depending on its metadata, act accordingly.
    const fileInf = files.find(f => f.name === filename)
    if (!fileInf) {
      updatePath(path) // Remove file from path.
      return setMessage('The requested file does not exist!')
    } else if (
      fileInf.size < 2 * 1024 * 1024 &&
      (editorExts.includes(filename.split('.').pop() ?? '') || fileInf.mimeType.startsWith('text/'))
    ) {
      loadFileInEditor(filename).catch((err: unknown) => {
        console.error(err)
        setMessage('An error occurred while loading file!')
      })
    } else setDownload(filename)
  }, [filename, files, file?.name, download, path, updatePath, loadFileInEditor])

  // Multiple file logic requests.
  const handleCreateFolder = async (name: string): Promise<void> => {
    setFolderPromptOpen(false)
    setFetching(true)
    try {
      const endpoint = `server/${server}/folder?path=/${euc(joinPath(path, name))}`
      const createFolder = await ky.post(endpoint).json<{ success: boolean; error: string }>()
      if (createFolder.success) fetchFiles()
      else setMessage(createFolder.error)
      setFetching(false)
    } catch (e: unknown) {
      setMessage(errorMessage(e))
      setFetching(false)
    }
  }
  const handleModifyFile = async (
    newPath: string,
    action: 'move' | 'copy' | 'rename',
  ): Promise<void> => {
    setModifyFileDialogOpen('')
    setMenuOpen('')
    setAnchorEl(null)
    setFetching(true)
    if (action === 'rename' && newPath.includes('/')) {
      setMessage('Renamed file cannot have / in it!')
      setFetching(false)
      return
    }
    const target = action === 'rename' ? path + newPath : newPath
    try {
      const editFile = await ky
        .patch(`server/${server}/file`, {
          body: `${action === 'copy' ? 'cp' : 'mv'}\n${path}${menuOpen}\n${target}`,
        })
        .json<{ success: boolean; error: string }>()
      if (editFile.success) fetchFiles()
      else setMessage(editFile.error)
      setFetching(false)
    } catch (e: unknown) {
      setMessage(errorMessage(e))
      setFetching(false)
    }
  }
  const handleMassAction = (
    action: MassAction,
    destination = '',
    archiveType: ArchiveType = 'zip',
  ): void => {
    setMassActionMenuOpen(null)
    setMassActionDialogOpen(false)
    if (!server || !filesSelected.length) return
    const selection = { ky, server, path, files: filesSelected }
    setFilesSelected([])
    const count = filesSelected.length === 1 ? filesSelected[0] : `${filesSelected.length} files`
    const archive = `${path}${destination}.${archiveType}`
    const removed = action === 'delete' ? filesSelected.map(file => path + file) : []
    if (removed.length) setDeleting(current => [...current, ...removed])
    const labels = {
      move: `Moving ${count} to ${destination}`,
      copy: `Copying ${count} to ${destination}`,
      delete: `Deleting ${count} from ${path}`,
      compress: `Compressing ${count} into ${archive}`,
    }
    run(action, labels[action], (update, signal) =>
      action === 'compress'
        ? compressFiles(selection, archive, archiveType, signal)
        : modifyFiles(selection, action, destination, update),
    )
      .then(() => {
        if (removed.length) setDeleting(current => current.filter(file => !removed.includes(file)))
        const target =
          action === 'compress' ? parentPath(archive) : action === 'delete' ? path : destination
        refreshAffectedFolder(normalisePath(target || '/'))
      })
      .catch(console.error)
  }

  const handleFilesUpload = (files: FileList): void => {
    if (!files.length) return
    // Snapshot the FileList before another selection or drop replaces it.
    const uploads = Array.from(files, file =>
      run('upload', `Uploading ${file.name} to ${path}`, async update => {
        const formData = new FormData()
        formData.append('upload', file, file.name)
        const response = await uploadFormData(
          `${ip}/server/${server}/file?path=${euc(path)}`,
          formData,
          progress => update(progress * 100),
        )
        if (response.status !== 200) {
          const { error } = JSON.parse(response.body) as { error?: string }
          throw new Error(error ?? 'Upload failed!')
        }
      }),
    )
    Promise.all(uploads)
      .then(() => refreshAffectedFolder())
      .catch(console.error)
  }
  // Single file logic.
  const handleDeleteMenuButton = (): void => {
    ;(async () => {
      setMenuOpen('')
      setFetching(true)
      const a = await ky
        .delete(`server/${server}/file?path=${euc(path + menuOpen)}`)
        .json<{ error: string }>()
      if (a.error) setMessage(a.error)
      setFetching(false)
      setMenuOpen('')
      fetchFiles()
    })().catch((e: unknown) => {
      console.error(e)
      setMessage(`Failed to delete file: ${errorMessage(e)}`)
    })
  }
  const handleDownloadMenuButton = (): void => {
    ;(async () => {
      setMenuOpen('')
      const ticket = encodeURIComponent((await ky.get('ott').json<{ ticket: string }>()).ticket)
      window.location.href = `${ip}/server/${server}/file?ticket=${ticket}&path=${path}${menuOpen}`
    })().catch((e: unknown) => {
      console.error(e)
      setMessage(`Failed to download file: ${errorMessage(e)}`)
    })
  }
  const handleDecompressMenuButton = (): void => {
    ;(async () => {
      setMenuOpen('')
      setFetching(true)
      const a = await ky
        .post(`server/${server}/decompress?path=${euc(path + menuOpen)}`, {
          body: path + menuOpen.replace(archiveRegex, ''),
        })
        .json<{ error: string }>()
      if (a.error.includes('ZIP file') && !menuOpen.endsWith('.zip')) {
        setMessage('Archive failed to decompress! Update Octyne to v1.2+ to decompress this file.')
      } else if (a.error) setMessage(a.error)
      setFetching(false)
      setMenuOpen('')
      fetchFiles()
    })().catch((e: unknown) => {
      console.error(e)
      setMessage(`Failed to decompress file: ${errorMessage(e)}`)
    })
  }
  const handleCloseDownload = (): void => {
    updatePath(path)
  }
  const handleDownloadButton = (): void => {
    ;(async () => {
      handleCloseDownload()
      // document.cookie = `X-Authentication=${localStorage.getItem('ecthelion:token')}`
      const ticket = encodeURIComponent((await ky.get('ott').json<{ ticket: string }>()).ticket)
      const loc = `${ip}/server/${server}/file?ticket=${ticket}&path=${euc(joinPath(path, download))}`
      window.location.href = loc
    })().catch((e: unknown) => {
      console.error(e)
      setMessage(`Failed to download file: ${errorMessage(e)}`)
    })
  }
  const handleSaveFile = async (name: string, content: string): Promise<void> => {
    try {
      const formData = new FormData()
      formData.append('upload', new Blob([content]), name)
      const encodedPath = encodeURIComponent(path)
      const r = await ky.post(`server/${server}/file?path=${encodedPath}`, { body: formData })
      if (r.status !== 200) setMessage((await r.json<{ error: string }>()).error)
      else setMessage('Saved successfully!')
    } catch (e: unknown) {
      setMessage(`Error saving file! ${errorMessage(e)}`)
      console.error(e)
    }
  }

  const selectedFile = menuOpen && files?.find(e => e.name === menuOpen)
  const titleName = file?.name ? file.name + ' - ' : path ? path + ' - ' : ''
  const alternativeDisplay = !error ? (
    !files || !server ? (
      <ConnectionFailure loading={fetching} />
    ) : null
  ) : (
    <Paper style={{ padding: 10, marginBottom: '2em' }}>
      <Typography>
        {error === 'folderNotExist'
          ? `The folder you are trying to access (${path}) does not exist.`
          : error === 'outsideServerDir'
            ? `The path you are trying to access (${path}) is outside the server folder!`
            : `The path you are trying to access (${path}) is a file!`}
      </Typography>
      {path !== '/' && (
        <Typography
          style={{ textDecoration: 'underline', cursor: fetching ? 'wait' : 'pointer' }}
          onClick={() =>
            !fetching &&
            updatePath(error === 'outsideServerDir' ? '/' : parentPath(path), undefined, true)
          }
        >
          {error === 'outsideServerDir' ? 'Go to root folder?' : 'Try going up one path?'}
        </Typography>
      )}
    </Paper>
  )
  return (
    <>
      <Title
        title={`${titleName}Files${server ? ' - ' + server : ''} - Ecthelion`}
        description='The files of a process running on Octyne.'
        url={`/dashboard/${server}/files`}
      />
      {!files || alternativeDisplay ? (
        alternativeDisplay
      ) : file !== null ? (
        <Paper style={{ padding: 20 }}>
          <DynamicEditor
            {...file}
            siblingFiles={files.map(e => e.name)}
            onSave={handleSaveFile}
            onClose={() => {
              updatePath(path)
              fetchFiles()
            }}
            onDownload={() => {
              ;(async () => {
                const ott = encodeURIComponent(
                  (await ky.get('ott').json<{ ticket: string }>()).ticket,
                )
                window.location.href = `${ip}/server/${server}/file?path=${path}${file.name}&ticket=${ott}`
              })().catch((e: unknown) => {
                console.error(e)
                setMessage(`Failed to download file: ${errorMessage(e)}`)
              })
            }}
          />
        </Paper>
      ) : (
        <Paper
          style={{
            padding: 20,
            paddingBottom: tasks.length ? 56 : 20,
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
          }}
          onDragOver={e => {
            e.stopPropagation()
            e.preventDefault()
            e.dataTransfer.dropEffect = 'copy'
          }}
          onDrop={e => {
            e.stopPropagation()
            e.preventDefault()
            handleFilesUpload(e.dataTransfer.files)
          }}
        >
          <Typography variant='h5' gutterBottom>
            Files - {server}
          </Typography>
          <div style={{ display: 'flex', alignItems: 'center', padding: 5, flexWrap: 'wrap' }}>
            {path !== '/' && (
              <IconButton disabled={fetching} onClick={() => updatePath(parentPath(path))}>
                <ArrowBack />
              </IconButton>
            )}
            <div style={{ padding: 10 }} />
            <Typography variant='h5'>{path}</Typography>
            <div style={{ flex: 1 }} />
            {filesSelected.length > 0 && (
              <>
                <Tooltip title='Mass Actions'>
                  <span>
                    <IconButton
                      disabled={fetching}
                      onClick={e => setMassActionMenuOpen(e.currentTarget)}
                    >
                      <MoreVert />
                    </IconButton>
                  </span>
                </Tooltip>
                <div style={{ paddingRight: 5 }} />
              </>
            )}
            <Tooltip title='Reload'>
              <span>
                <IconButton disabled={fetching} onClick={() => fetchFiles()}>
                  <Replay />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title='Search'>
              <span>
                <IconButton onClick={() => setSearch(s => (typeof s === 'string' ? null : ''))}>
                  <Search />
                </IconButton>
              </span>
            </Tooltip>
            <div style={{ paddingRight: 5 }} />
            <Tooltip title='Create Folder'>
              <span>
                <IconButton disabled={fetching} onClick={() => setFolderPromptOpen(true)}>
                  <CreateNewFolder />
                </IconButton>
              </span>
            </Tooltip>
            <div style={{ paddingRight: 5 }} />
            <Tooltip title='Create File'>
              <span>
                <IconButton disabled={fetching} onClick={() => updatePath(path, '')}>
                  <Add />
                </IconButton>
              </span>
            </Tooltip>
            <div style={{ paddingRight: 5 }} />
            <UploadButton uploadFiles={handleFilesUpload} />
            {fetching && (
              <>
                <div style={{ paddingRight: 5 }} />
                <CircularProgress />
              </>
            )}
          </div>
          <div style={{ paddingBottom: 10 }} />
          {typeof search === 'string' && (
            <TextField
              autoFocus
              fullWidth
              size='small'
              label='Search for files...'
              value={search}
              inputRef={searchRef}
              onChange={e => setSearch(e.target.value)}
              onFocus={() => setSearchApplies(true)}
            />
          )}
          {search === null && <Divider />}
          <div style={{ paddingBottom: 10 }} />
          {/* List of files and folders. */}
          <FileList
            path={path}
            files={files.filter(e =>
              typeof search === 'string'
                ? e.name.toLowerCase().includes(search.toLowerCase()) || !searchApplies
                : true,
            )}
            disabled={fetching}
            filesSelected={filesSelected}
            setFilesSelected={setFilesSelected}
            onClick={file => {
              if (file.folder) updatePath(joinPath(path, file.name))
              else updatePath(path, file.name)
            }}
            openMenu={(fn, anchor) => {
              setMenuOpen(fn)
              setAnchorEl(anchor)
            }}
          />
        </Paper>
      )}
      {download && (
        <Snackbar
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
          open
          autoHideDuration={10000}
          slots={{ transition: props => <Slide direction='up' {...props} /> }}
          onClose={handleCloseDownload}
          message={`Do you want to download '${download}'?`}
          action={[
            <Button key='download' size='small' onClick={handleDownloadButton}>
              Download
            </Button>,
            <Button
              key='close'
              size='small'
              aria-label='close'
              color='inherit'
              onClick={handleCloseDownload}
            >
              Close
            </Button>,
          ]}
        />
      )}
      {folderPromptOpen && (
        <FolderCreationDialog
          handleClose={() => setFolderPromptOpen(false)}
          handleCreateFolder={(name: string) => {
            handleCreateFolder(name).catch(console.error)
          }}
        />
      )}
      {modifyFileDialogOpen && (
        <ModifyFileDialog
          filename={menuOpen}
          operation={modifyFileDialogOpen}
          handleClose={() => setModifyFileDialogOpen('')}
          handleEdit={path => {
            handleModifyFile(path, modifyFileDialogOpen).catch(console.error)
          }}
        />
      )}
      {massActionDialogOpen && (
        <MassActionDialog
          onSubmit={handleMassAction}
          operation={massActionDialogOpen}
          handleClose={() => {
            setMassActionMenuOpen(null)
            setMassActionDialogOpen(false)
          }}
        />
      )}
      {massActionMenuOpen && (
        <Menu
          open
          keepMounted
          anchorEl={massActionMenuOpen}
          onClose={() => setMassActionMenuOpen(null)}
        >
          <MenuItem onClick={() => setMassActionDialogOpen('move')}>Move</MenuItem>
          <MenuItem onClick={() => setMassActionDialogOpen('copy')}>Copy</MenuItem>
          <MenuItem
            disabled={filesSelected.some(file => deleting.includes(path + file))}
            onClick={() => handleMassAction('delete')}
          >
            Delete
          </MenuItem>
          <MenuItem onClick={() => setMassActionDialogOpen('compress')}>Compress</MenuItem>
        </Menu>
      )}
      {selectedFile && (
        <Menu open keepMounted anchorEl={anchorEl} onClose={() => setMenuOpen('')}>
          <MenuItem onClick={() => setModifyFileDialogOpen('rename')}>Rename</MenuItem>
          <MenuItem onClick={() => setModifyFileDialogOpen('move')}>Move</MenuItem>
          <MenuItem onClick={() => setModifyFileDialogOpen('copy')}>Copy</MenuItem>
          <MenuItem disabled={deleting.includes(path + menuOpen)} onClick={handleDeleteMenuButton}>
            Delete
          </MenuItem>
          {!selectedFile.folder && <MenuItem onClick={handleDownloadMenuButton}>Download</MenuItem>}
          {!selectedFile.folder && archiveRegex.test(selectedFile.name) && (
            <MenuItem onClick={handleDecompressMenuButton}>Decompress</MenuItem>
          )}
        </Menu>
      )}
      {message && <Message message={message} setMessage={setMessage} />}
      {tasks.length > 0 && <Overlay tasks={tasks} dismiss={dismiss} hidden={!!file} />}
    </>
  )
}

export default FileManager

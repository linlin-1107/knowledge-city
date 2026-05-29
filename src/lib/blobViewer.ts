/** 根据 blob 绝对路径判断前端内嵌预览方式（其余类型走系统应用） */
export type BlobViewerKind = 'pdf' | 'image' | 'html' | 'ebook' | 'none'

export function blobViewerKind(
  filePath: string | null | undefined,
): BlobViewerKind {
  if (filePath == null || filePath === '') return 'none'
  const i = filePath.lastIndexOf('.')
  const ext = i >= 0 ? filePath.slice(i + 1).toLowerCase() : ''
  if (ext === 'pdf') return 'pdf'
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext))
    return 'image'
  if (ext === 'htm' || ext === 'html') return 'html'
  if (['epub', 'mobi', 'azw', 'azw3', 'fb2'].includes(ext)) return 'ebook'
  return 'none'
}

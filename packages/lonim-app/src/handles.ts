// Entries of a folder handle (the File System Access API and the origin private file system),
// found in its listing: a missing entry is null, with no thrown NotFoundError to catch.

/** The file `name` of `folder`, or null. */
export async function fileIn(folder: FileSystemDirectoryHandle, name: string): Promise<FileSystemFileHandle | null> {
  for await (const handle of folder.values()) {
    if (handle instanceof FileSystemFileHandle && handle.name === name) return handle;
  }
  return null;
}

/** The folder `name` of `folder`, or null. */
export async function folderIn(
  folder: FileSystemDirectoryHandle,
  name: string,
): Promise<FileSystemDirectoryHandle | null> {
  for await (const handle of folder.values()) {
    if (handle instanceof FileSystemDirectoryHandle && handle.name === name) return handle;
  }
  return null;
}

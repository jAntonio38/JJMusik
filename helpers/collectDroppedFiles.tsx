/** Folder path of each dropped file ("Música/Rock/canción.flac"), as dropped files carry none. */
export const droppedPaths = new WeakMap<File, string>();

async function readEntry(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    return new Promise<File[]>((resolve) =>
      (entry as FileSystemFileEntry).file(
        (f) => {
          droppedPaths.set(f, entry.fullPath.replace(/^\//, ""));
          resolve([f]);
        },
        () => resolve([]),
      ),
    );
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const all: FileSystemEntry[] = [];
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve) =>
        reader.readEntries(resolve, () => resolve([])),
      );
      if (batch.length === 0) break;
      all.push(...batch);
    }
    const nested = await Promise.all(all.map(readEntry));
    return nested.flat();
  }
  return [];
}

/** Files from a drop event, walking into dropped folders. Call it synchronously inside the drop handler. */
export async function collectDroppedFiles(dt: DataTransfer): Promise<File[]> {
  const entries: FileSystemEntry[] = [];
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== "file") continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry) entries.push(entry);
  }
  if (entries.length === 0) return Array.from(dt.files ?? []);
  const lists = await Promise.all(entries.map(readEntry));
  return lists.flat();
}
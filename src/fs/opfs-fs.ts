export async function pickOpfsDirectory(projectName = 'saddle-workspace'): Promise<FileSystemDirectoryHandle> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    throw new Error('OPFS navigator.storage.getDirectory() is unavailable in this environment.');
  }
  const customName =
    (globalThis as { __saddleTestProjectDir?: string }).__saddleTestProjectDir || projectName;
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(customName, { create: true });
}

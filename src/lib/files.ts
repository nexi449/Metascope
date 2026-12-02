export function parentPath(path: string): string {
  return path.replace(/[\\/][^\\/]+$/, '') || path
}

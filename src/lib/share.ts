export type ShareResult = 'shared' | 'cancelled' | 'downloaded';

/**
 * Opens the iOS share sheet (Mail, Messages, Save to Files…) with the file.
 * Call it straight from a tap handler with no awaits before it: Safari only allows
 * sharing during the tap. Falls back to a normal download where sharing files isn't supported.
 */
export async function shareFile(blob: Blob, filename: string, title: string): Promise<ShareResult> {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}

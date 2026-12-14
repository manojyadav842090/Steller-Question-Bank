import * as pdfjsLib from 'pdfjs-dist';

let activeWorkerSource: 'bundled' | 'cdn' = 'bundled';

export function getBundledPdfWorkerUrl(): string {
  return new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
}

export function getCdnPdfWorkerUrl(): string {
  const version = pdfjsLib.version || '5.4.149';
  return `https://unpkg.com/pdfjs-dist@${version}/build/pdf.worker.min.mjs`;
}

/**
 * Configures pdfjs-dist GlobalWorkerOptions.workerSrc using a Vite/Vercel-safe
 * module URL by default, with an explicit version-matched unpkg CDN fallback.
 */
export function configurePdfWorker(useCdnFallback = false): string {
  const url = useCdnFallback ? getCdnPdfWorkerUrl() : getBundledPdfWorkerUrl();
  pdfjsLib.GlobalWorkerOptions.workerSrc = url;
  activeWorkerSource = useCdnFallback ? 'cdn' : 'bundled';
  return url;
}

export function getActivePdfWorkerSource(): 'bundled' | 'cdn' {
  return activeWorkerSource;
}

// Configure default Vite-bundled worker immediately on module load
configurePdfWorker(false);

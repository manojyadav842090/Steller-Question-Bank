import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

export interface ExportA4PdfOptions {
  fileName: string;
  footerLabel?: string;
  watermarkSrc?: string;
}

const DEFAULT_WATERMARK_SRC =
  '/assets/aistudio/stellar_badge_light_c8db1538.png';

async function createFadedWatermarkDataUrl(
  src: string,
  alpha = 0.065
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 420;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, size, size);
        ctx.globalAlpha = alpha;
        ctx.drawImage(img, 0, 0, size, size);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Generates and downloads a crisp multi-page A4 PDF directly from the live A4 preview container.
 * Uses block-aware pagination (data-pdf-block="true") so individual questions, SVG charts,
 * and bordered solution tables do not split awkwardly across page boundaries.
 * Works reliably inside sandboxed iframes where window.print() is blocked.
 */
export async function downloadA4PdfFromElement(
  containerEl: HTMLElement,
  options: ExportA4PdfOptions
): Promise<{ pageCount: number; fileName: string }> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if fonts.ready rejects
    }
  }

  // Ensure all embedded logos/charts finish loading before html2canvas captures them
  const imgNodes = Array.from(containerEl.querySelectorAll<HTMLImageElement>('img'));
  if (imgNodes.length > 0) {
    await Promise.race([
      Promise.all(
        imgNodes.map((img) => {
          if (img.complete && img.naturalWidth > 0) {
            return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
          }
          return new Promise<void>((resolve) => {
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
          });
        })
      ),
      new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
    ]);
  }

  const blockNodes = Array.from(
    containerEl.querySelectorAll<HTMLElement>('[data-pdf-block="true"]')
  );
  const targets = blockNodes.length > 0 ? blockNodes : [containerEl];

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth(); // 210mm
  const pageH = pdf.internal.pageSize.getHeight(); // 297mm
  const marginX = 12;
  const marginTop = 12;
  const marginBottom = 14;
  const usableW = pageW - marginX * 2; // 186mm
  const usableH = pageH - marginTop - marginBottom; // 271mm
  const pageBottom = pageH - marginBottom;

  let cursorY = marginTop;

  for (let i = 0; i < targets.length; i++) {
    const block = targets[i];
    const canvas = await html2canvas(block, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      allowTaint: false,
      logging: false,
      scrollX: 0,
      scrollY: 0,
      windowWidth: Math.max(794, Math.ceil(containerEl.getBoundingClientRect().width || 794)),
    });

    if (canvas.width === 0 || canvas.height === 0) continue;

    const imgWidthMm = usableW;
    const imgHeightMm = (canvas.height * imgWidthMm) / canvas.width;

    if (imgHeightMm <= usableH) {
      // Start a fresh page if this block won't fit in remaining space
      if (cursorY > marginTop + 0.5 && cursorY + imgHeightMm > pageBottom) {
        pdf.addPage();
        cursorY = marginTop;
      }

      const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
      pdf.addImage(dataUrl, 'JPEG', marginX, cursorY, imgWidthMm, imgHeightMm, undefined, 'FAST');
      cursorY += imgHeightMm + 3.5;
    } else {
      // Very tall single block: slice cleanly into page-height strips
      if (cursorY > marginTop + 0.5) {
        pdf.addPage();
        cursorY = marginTop;
      }

      const pxPerMm = canvas.width / imgWidthMm;
      const sliceHeightPx = Math.floor(usableH * pxPerMm);
      let offsetY = 0;

      while (offsetY < canvas.height) {
        const currentSlicePx = Math.min(sliceHeightPx, canvas.height - offsetY);
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = currentSlicePx;
        const ctx = sliceCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          ctx.drawImage(
            canvas,
            0,
            offsetY,
            canvas.width,
            currentSlicePx,
            0,
            0,
            canvas.width,
            currentSlicePx
          );
          const sliceHeightMm = currentSlicePx / pxPerMm;
          const sliceDataUrl = sliceCanvas.toDataURL('image/jpeg', 0.94);
          pdf.addImage(
            sliceDataUrl,
            'JPEG',
            marginX,
            marginTop,
            imgWidthMm,
            sliceHeightMm,
            undefined,
            'FAST'
          );
          cursorY = marginTop + sliceHeightMm + 3.5;
        }
        offsetY += currentSlicePx;
        if (offsetY < canvas.height) {
          pdf.addPage();
          cursorY = marginTop;
        }
      }
    }
  }

  // Prepare subtle transparent Stellar Exam Prep badge watermark for every A4 page
  const watermarkDataUrl = await createFadedWatermarkDataUrl(
    options.watermarkSrc || DEFAULT_WATERMARK_SRC,
    0.065
  );

  // Add subtle classic footer, watermark & page numbers to every page (ASCII-safe for jsPDF Helvetica)
  const totalPages = pdf.getNumberOfPages();
  const rawFooter = (options.footerLabel || 'Stellar Exam Prep - Question Bank')
    .replace(/[—–]/g, '-')
    .replace(/·/g, '|')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const footerText = (rawFooter || 'Stellar Exam Prep - Question Bank').slice(0, 95);
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    if (watermarkDataUrl) {
      const wmSize = 90; // 90mm x 90mm centered emblem
      pdf.addImage(
        watermarkDataUrl,
        'PNG',
        (pageW - wmSize) / 2,
        (pageH - wmSize) / 2,
        wmSize,
        wmSize,
        undefined,
        'FAST'
      );
    }
    pdf.setDrawColor(226, 222, 214);
    pdf.setLineWidth(0.2);
    pdf.line(marginX, pageH - 10, pageW - marginX, pageH - 10);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(footerText, marginX, pageH - 6);
    pdf.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 6, {
      align: 'right',
    });
  }

  const safeFileName =
    options.fileName
      .replace(/[^A-Za-z0-9 _-]+/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'Stellar_Exam_Prep_Handout';
  const finalName = safeFileName.toLowerCase().endsWith('.pdf')
    ? safeFileName
    : `${safeFileName}.pdf`;

  // Use Blob + anchor download so it works reliably inside iframes without popup blockers
  const pdfBlob = pdf.output('blob');
  const blobUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = finalName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);

  return { pageCount: totalPages, fileName: finalName };
}

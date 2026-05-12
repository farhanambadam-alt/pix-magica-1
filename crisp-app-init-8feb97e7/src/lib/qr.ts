import QRCode from "qrcode";

/**
 * Generate a QR code data URL with a SOLID WHITE background so downloads
 * look correct on any surface (including dark mode previews and printers).
 */
export function generateQrDataUrl(
  text: string,
  opts: { width?: number; margin?: number } = {},
): Promise<string> {
  return QRCode.toDataURL(text, {
    width: opts.width ?? 480,
    margin: opts.margin ?? 2,
    color: { dark: "#1a1612", light: "#ffffff" },
  });
}

/** Trigger a browser download for a QR data URL. */
export async function downloadQrForUrl(text: string, filename: string): Promise<void> {
  const dataUrl = await generateQrDataUrl(text, { width: 720, margin: 2 });
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

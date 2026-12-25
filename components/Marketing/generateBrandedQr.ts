import QRCode from "qrcode";

/**
 * Generates a high-error-correction QR code PNG data URL with the FED KIIT
 * logo centered on a clean white rounded badge so scanners read it reliably.
 */
export async function generateBrandedQr(
  url: string,
  size = 512,
  logoSrc = "/fedkiit-logo.png",
): Promise<string> {
  const canvas = document.createElement("canvas");
  await QRCode.toCanvas(canvas, url, {
    width: size,
    margin: 2,
    errorCorrectionLevel: "H",
    color: {
      dark: "#111111",
      light: "#ffffff",
    },
  });

  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas.toDataURL("image/png");

  try {
    const img = await loadImage(logoSrc);
    const badgeSize = Math.round(size * 0.22);
    const pad = Math.round(badgeSize * 0.14);
    const x = Math.round((size - badgeSize) / 2);
    const y = Math.round((size - badgeSize) / 2);
    const radius = Math.round(badgeSize * 0.2);

    ctx.fillStyle = "#ffffff";
    drawRoundedRect(ctx, x, y, badgeSize, badgeSize, radius);
    ctx.fill();

    ctx.save();
    drawRoundedRect(
      ctx,
      x + pad,
      y + pad,
      badgeSize - pad * 2,
      badgeSize - pad * 2,
      Math.round(radius * 0.7),
    );
    ctx.clip();
    ctx.drawImage(
      img,
      x + pad,
      y + pad,
      badgeSize - pad * 2,
      badgeSize - pad * 2,
    );
    ctx.restore();
  } catch {
    // Graceful fallback: return clean plain QR if logo cannot be loaded.
  }

  return canvas.toDataURL("image/png");
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

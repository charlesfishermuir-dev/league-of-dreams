export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MOST = 5 * 1024 * 1024, LONGEST = 1600;

const toBlob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, q));

/**
 * Gets a picture ready to send. Photos are redrawn smaller, which also drops hidden details such as where they were taken.
 * GIFs are left as they are so they keep moving. Throws a plain sentence when the file can't be used.
 */
export async function prepare(file: File): Promise<{ blob: Blob; ext: string; w: number; h: number }> {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error("Pictures need to be JPG, PNG, WebP or GIF.");
  if (file.type === "image/gif" && file.size > MOST) throw new Error("That GIF is over 5 MB. Try a smaller one, or paste a Giphy or Tenor link.");
  if (file.size > 40 * 1024 * 1024) throw new Error("That picture is too big to open here.");
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url;
    await img.decode().catch(() => { throw new Error("That file couldn't be opened as a picture."); });
    const k = Math.min(1, LONGEST / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    if (file.type === "image/gif") return { blob: file, ext: "gif", w: Math.min(img.naturalWidth, 10_000), h: Math.min(img.naturalHeight, 10_000) };
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, w, h);
    let blob = await toBlob(c, "image/webp", 0.82);
    if (blob?.type !== "image/webp") { // Safari can't make WebP
      g.globalCompositeOperation = "destination-over";
      g.fillStyle = "#fff";
      g.fillRect(0, 0, w, h);
      blob = await toBlob(c, "image/jpeg", 0.82);
    }
    if (!blob || blob.size > MOST) throw new Error("That picture is too big, even made smaller.");
    return { blob, ext: blob.type === "image/webp" ? "webp" : "jpg", w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

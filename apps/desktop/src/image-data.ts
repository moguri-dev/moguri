export async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer()), parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32768) parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)));
  return btoa(parts.join(""));
}
/** The image as base64 PNG, with `paint` drawn over it at full resolution. */
export async function imagePng(source: string, paint?: (context: CanvasRenderingContext2D, size: { width: number; height: number }) => void): Promise<string> {
  const prefix = "data:image/png;base64,";
  if (!paint && source.startsWith(prefix)) return source.slice(prefix.length);
  const image = new Image(); image.src = source; await image.decode();
  const canvas = document.createElement("canvas"), size = { width: image.naturalWidth, height: image.naturalHeight };
  canvas.width = size.width; canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This image couldn't be drawn.");
  context.drawImage(image, 0, 0); paint?.(context, size);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This image couldn't be drawn.");
  return blobBase64(blob);
}

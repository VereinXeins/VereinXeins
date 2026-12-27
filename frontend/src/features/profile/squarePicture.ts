const SIZE = 256;

// Crops to the centre and shrinks, so a photo from a phone fits the size limit of the server.
// Drawing it again also drops the metadata of the photo, such as the place it was taken.
export async function squarePicture(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("canvas is not available");
  }
  const side = Math.min(image.width, image.height);
  context.imageSmoothingQuality = "high";
  // JPEG has no transparency; without a background it would turn black.
  context.fillStyle = "white";
  context.fillRect(0, 0, SIZE, SIZE);
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  image.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("canvas could not be exported"))), "image/jpeg", 0.88);
  });
}

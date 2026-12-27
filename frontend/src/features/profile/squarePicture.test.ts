import { squarePicture } from "./squarePicture";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  { photo: "landscape", width: 4000, height: 3000, crop: [500, 0, 3000, 3000] },
  { photo: "portrait", width: 3000, height: 4000, crop: [0, 500, 3000, 3000] },
])("crops a $photo photo to its centre and exports a small JPEG", async ({ width, height, crop }) => {
  const image = { width, height, close: vi.fn() };
  vi.stubGlobal("createImageBitmap", () => Promise.resolve(image));
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect: vi.fn(), drawImage } as unknown as RenderingContext);
  let exported = {};
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done, type) {
    exported = { width: this.width, height: this.height, type };
    done(new Blob());
  });

  await squarePicture(new File([], "foto.jpg"));

  expect(drawImage).toHaveBeenCalledWith(image, ...crop, 0, 0, 256, 256);
  expect(exported).toEqual({ width: 256, height: 256, type: "image/jpeg" });
});

/**
 * The images of a user's cloud projects as an `ImageAssetSource` (#332), for tools that place an existing image
 * (`create_image`). Reads only the file listing and the small details file next to each image (see
 * `src/cloud/cloudAssets.ts` for the layout `<owner>/<project>/<asset>` + `.meta.json`), never the image itself, and never
 * imports the browser database. A missing or broken details file means the image is listed without details.
 */
import type { ImageAssetEntry, ImageAssetSource } from '../src/canvasTools/index.ts';
import type { CloudFiles } from '../src/cloud/cloudAssets.ts';

const META_SUFFIX = '.meta.json';

export function createCloudAssetSource(files: CloudFiles, userId: string): ImageAssetSource {
  return async (projectId) => {
    const folder = `${userId}/${encodeURIComponent(projectId)}/`;
    const paths = (await files.list(folder)).filter((path) => !path.endsWith(META_SUFFIX));
    return Promise.all(
      paths.map(async (path): Promise<ImageAssetEntry> => {
        const id = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
        try {
          const meta = JSON.parse(await (await files.get(path + META_SUFFIX))!.text()) as { fileName?: string; width?: number; height?: number };
          return { id, fileName: meta.fileName, width: meta.width, height: meta.height };
        } catch {
          return { id };
        }
      }),
    );
  };
}

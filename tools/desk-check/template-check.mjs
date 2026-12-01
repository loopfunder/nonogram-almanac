// The local harness supplies this checkout's trusted item and picture paths.
import { join } from 'node:path';
import { checkFile } from './nonogram.mjs';

export function runTemplateCheck({ file, itemId, root, published = false }) {
  try {
    return checkFile({
      file, itemId, published, specs: join(root, 'desk/items'), existing: join(root, 'pictures'), skipPath: file,
    });
  } catch (error) {
    return {
      stage: 'nonogram', accepted: false, item_id: itemId,
      reason: error.code ? 'could not open the picture or base directory' : error.message,
    };
  }
}

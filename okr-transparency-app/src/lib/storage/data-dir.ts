import path from "node:path";
import { previewDir, previewEnabled } from "../engineering/preview";

// The local engineering demo uses the native storage code against its own copy.
export const dataDir = path.join(previewEnabled() ? previewDir : /* turbopackIgnore: true */ process.cwd(), "data");

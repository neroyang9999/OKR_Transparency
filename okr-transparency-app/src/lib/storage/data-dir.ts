import {localRuntime,previewDatabase} from "../local-runtime";
import path from "node:path";
import { previewDir, previewEnabled } from "../engineering/preview";

// The local engineering demo uses the native storage code against its own copy.
export const dataDir = localRuntime() ? path.join(process.cwd(),"db",previewDatabase()) : path.join(previewEnabled() ? previewDir : /* turbopackIgnore: true */ process.cwd(), "data");

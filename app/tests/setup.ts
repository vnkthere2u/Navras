// Every test can read entry codes: the code reader's program file is handed over from disk.
import { readFileSync } from 'fs';
import { setZxingBinary } from '../src/lib/ingest/codes';
setZxingBinary(readFileSync('node_modules/zxing-wasm/dist/full/zxing_full.wasm').buffer as ArrayBuffer);
import { setPdfLoader } from '../src/lib/ingest/pdf';
setPdfLoader(() => import('pdfjs-dist/legacy/build/pdf.mjs') as any);

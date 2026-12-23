import { prepareZXingModule } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

// The library fetches its WASM from a public CDN unless told otherwise. NIMAP
// serves its own copy, so reading codes works without internet access. Import
// this module dynamically: it is only needed once there is something to read.
prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) =>
      path.endsWith('.wasm') ? wasmUrl : prefix + path,
  },
})

export { readBarcodes } from 'zxing-wasm/reader'

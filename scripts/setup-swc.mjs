// Windows Application Control (Smart App Control) can block Next.js's native
// compiler (.node). Next ships an official WebAssembly build as a fallback, but
// its auto-download fails on Windows, so we place the installed package where
// Next looks for it. No-op wherever the native compiler loads.
import { cpSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);

try {
  require(`@next/swc-${process.platform}-${process.arch}-msvc`);
} catch {
  if (process.platform === "win32") {
    const nextDir = dirname(require.resolve("next/package.json"));
    const source = join(nextDir, "..", "@next", "swc-wasm-nodejs");
    const target = join(nextDir, "wasm", "@next", "swc-wasm-nodejs");
    if (existsSync(source)) {
      cpSync(source, target, { recursive: true });
      console.log("[dayflow] Native Next.js compiler unavailable; using the WebAssembly compiler.");
    }
  }
}

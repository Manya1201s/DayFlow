import { cpSync } from "node:fs";

cpSync("extension/static", "extension/dist", { recursive: true });
console.log("Extension built to extension/dist");

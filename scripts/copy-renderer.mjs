import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(root, "dist", "renderer");
mkdirSync(dest, { recursive: true });
cpSync(join(root, "src", "renderer"), dest, { recursive: true });
mkdirSync(join(dest, "mascot"), { recursive: true });
cpSync(join(root, "assets", "mascot"), join(dest, "mascot"), { recursive: true });
console.log("copied renderer to", dest);

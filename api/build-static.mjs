import { copyFile, mkdir } from "node:fs/promises";

const publishDir = new URL("../dist/", import.meta.url);
await mkdir(publishDir, { recursive: true });
for (const name of ["index.html", "_headers", "robots.txt"]) {
  await copyFile(new URL("../" + name, import.meta.url), new URL(name, publishDir));
}

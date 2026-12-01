import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export async function buildStatic(publishDir = new URL("../dist/", import.meta.url)) {
  const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const marker = "const realtimeAvailable = true;";
  if (page.split(marker).length !== 2) {
    throw new Error("Expected one Realtime availability marker in index.html.");
  }

  await mkdir(publishDir, { recursive: true });
  await writeFile(new URL("index.html", publishDir), page.replace(marker, "const realtimeAvailable = false;"));
  for (const name of ["_headers", "robots.txt"]) {
    await copyFile(new URL("../" + name, import.meta.url), new URL(name, publishDir));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildStatic();
}

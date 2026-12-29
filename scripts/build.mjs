// Bundles each Lambda handler into dist/<name>/index.js. The AWS SDK v3 ships with the Node.js runtime, so it is left out.
import { build } from "esbuild";
import { readdirSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
const handlers = readdirSync("src/handlers").filter((f) => f.endsWith(".ts")).map((f) => f.replace(/\.ts$/, ""));
await Promise.all(
  handlers.map((name) =>
    build({
      entryPoints: [`src/handlers/${name}.ts`],
      outfile: `dist/${name}/index.js`,
      bundle: true,
      minify: true,
      sourcemap: true,
      platform: "node",
      target: "node22",
      format: "cjs",
      external: ["@aws-sdk/*"],
    }),
  ),
);
console.log("built:", handlers.join(", "));

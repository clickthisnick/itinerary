// @ts-check
/**
 * Official actionlint release. The npm package named actionlint is a separate wasm build.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const version = "1.7.12";
const cacheDir = "node_modules/.cache";
const binary = join(cacheDir, `actionlint-${version}`);

const platform = process.platform === "darwin" ? "darwin" : "linux";
const arch = process.arch === "arm64" ? "arm64" : "amd64";

/** SHA-256 of the official v1.7.12 release tarballs. */
const checksums = {
  "darwin-amd64":
    "5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644",
  "darwin-arm64":
    "aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f",
  "linux-amd64":
    "8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8",
  "linux-arm64":
    "325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6",
};

async function ensureBinary() {
  if (existsSync(binary)) {
    return;
  }
  mkdirSync(cacheDir, { recursive: true });
  const name = `actionlint_${version}_${platform}_${arch}.tar.gz`;
  const expected = checksums[`${platform}-${arch}`];
  if (!expected) {
    throw new Error(`no actionlint checksum for ${platform}-${arch}`);
  }
  const url = `https://github.com/rhysd/actionlint/releases/download/v${version}/${name}`;
  const archive = join(tmpdir(), name);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `could not download actionlint ${version}: ${response.status}`,
    );
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== expected) {
    throw new Error(`actionlint checksum mismatch for ${name}`);
  }
  writeFileSync(archive, bytes);
  const extracted = spawnSync(
    "tar",
    ["-xzf", archive, "-C", cacheDir, "actionlint"],
    {
      stdio: "inherit",
    },
  );
  if (extracted.status !== 0) {
    process.exit(extracted.status ?? 1);
  }
  spawnSync("mv", [join(cacheDir, "actionlint"), binary], { stdio: "inherit" });
  chmodSync(binary, 0o755);
}

await ensureBinary();
const result = spawnSync(binary, [], { stdio: "inherit" });
process.exit(result.status ?? 1);

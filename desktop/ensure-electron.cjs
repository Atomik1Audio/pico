// Ensures Electron's binary is present. Official extract-zip can fail when the
// project path contains spaces; fall back to PowerShell Expand-Archive.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const electronRoot = path.join(__dirname, "..", "node_modules", "electron");
const dist = path.join(electronRoot, "dist");
const exe = path.join(dist, "electron.exe");
const { version } = require(path.join(electronRoot, "package.json"));

if (process.platform !== "win32") process.exit(0);
if (fs.existsSync(exe)) process.exit(0);

async function main() {
  console.log(`Downloading Electron ${version}…`);
  const { downloadArtifact } = require("@electron/get");
  const zipPath = await downloadArtifact({
    version,
    artifactName: "electron",
    platform: "win32",
    arch: process.arch,
    cacheRoot: process.env.electron_config_cache,
  });

  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist, { recursive: true });

  const ps = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${dist.replace(/'/g, "''")}' -Force`;
  execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], { stdio: "inherit" });

  if (!fs.existsSync(exe)) {
    console.error("Failed to extract electron.exe");
    process.exit(1);
  }

  fs.writeFileSync(path.join(electronRoot, "path.txt"), "electron.exe");
  fs.writeFileSync(path.join(dist, "version"), `v${version}`);
  console.log(`Electron ${version} ready`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

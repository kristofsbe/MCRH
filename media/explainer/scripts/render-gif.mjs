// Builds the README GIF from the rendered MP4 with a two-pass ffmpeg palette.
// Run `pnpm render:mp4` first.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const input = resolve("../../docs/media/mcrh-architecture.mp4");
const output = resolve("../../docs/media/mcrh-architecture.gif");
const fps = process.env.GIF_FPS ?? "12";
const width = process.env.GIF_WIDTH ?? "960";

if (!existsSync(input)) {
  console.error(`Missing ${input}. Run "pnpm render:mp4" first.`);
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), "mcrh-gif-"));
const palette = join(work, "palette.png");
const filters = `fps=${fps},scale=${width}:-1:flags=lanczos`;
try {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", input, "-vf", `${filters},palettegen=max_colors=128:stats_mode=diff`, palette], { stdio: "inherit" });
  execFileSync(
    "ffmpeg",
    ["-v", "error", "-y", "-i", input, "-i", palette, "-lavfi", `${filters}[x];[x][1:v]paletteuse=dither=none:diff_mode=rectangle`, output],
    { stdio: "inherit" },
  );
  console.log(`Wrote ${output}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
